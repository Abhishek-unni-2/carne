// POST /api/create-order → { order_id, payment_session_id, mode }
// Body: { product, pack?, quantity, slot_date, slot, name, phone, house, street, landmark?, pincode, lat, lng, accuracy?, note? }
// → { order_id, payment_session_id, mode, track_token }
// With { preview: true } it only prices the order (product, pack, quantity, phone?) → the quote from _orders.js.
// The order row is saved (status "pending") before the customer pays, so nothing is lost if they
// close the tab mid-payment: the webhook or the admin's "recheck" can still mark it paid.
import { randomBytes } from 'node:crypto';
import { PRODUCTS, OFFERS, MAX_QTY, route, fail, send, readJson, cleanPhone, text, origin, cashfree, cashfreeKeys } from './_lib.js';
import { db } from './_db.js';
import { quote } from './_orders.js';
import { locate } from './_zones.js';
import { SLOT_IDS, HOLD_MINUTES, bookableDates, closesAt, capacities, slotLabel } from './_slots.js';

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L: easy to read out on a phone call
const newOrderId = () => `CG-${[...randomBytes(7)].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;

export default route({
  async POST(req, res) {
    const { mode } = cashfreeKeys();
    const b = await readJson(req);

    const product = PRODUCTS[b.product];
    if (!product) throw fail(400, 'Unknown product.');
    const packId = b.pack === undefined ? Object.keys(product.packs)[0] : String(b.pack);
    const pack = product.packs[packId];
    if (!pack) throw fail(400, 'Please choose a pack size.');
    const item = { name: product.name, pack: pack.label, price: pack.price };
    const qty = b.quantity === undefined ? 1 : Number(b.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw fail(400, `Quantity must be between 1 and ${MAX_QTY}.`);

    if (b.preview) {
      const sql = await db();
      return send(res, 200, await quote(sql, item.price * qty, cleanPhone(b.phone)));
    }

    const name = text(b.name, 80);
    if (name.length < 2) throw fail(400, 'Please enter your name.');
    const phone = cleanPhone(b.phone);
    if (!phone) throw fail(400, 'Please enter a valid 10-digit mobile number.');
    const house = text(b.house, 120);
    const street = text(b.street, 160);
    if (!house) throw fail(400, 'Please enter your flat / house number.');
    if (street.length < 3) throw fail(400, 'Please enter your street or area.');
    const landmark = text(b.landmark, 120);
    const pincode = String(b.pincode ?? '').replace(/\s/g, '');
    if (!/^[1-9][0-9]{5}$/.test(pincode)) throw fail(400, 'Please enter a valid 6-digit pincode.');
    const note = text(b.note, 300);

    const lat = Number(b.lat);
    const lng = Number(b.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw fail(400, 'Please set your delivery location on the map.');
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) throw fail(400, 'Please set your delivery location on the map.');
    // The server decides the hub from the pin; the browser's own idea of its hub is never trusted.
    const where = await locate(await db(), lat, lng);
    if (!where.serviceable) {
      throw fail(400, where.mode === 'circle'
        ? `Sorry, we don't deliver to this location. We deliver within ${where.area.radius_km} km of our Haralur unit.`
        : where.mode === 'zones' ? "Sorry, we don't deliver to this location. Move the pin inside the shaded delivery zone."
          : "Sorry, we don't deliver to this location.");
    }
    const accuracy = Number.isFinite(Number(b.accuracy)) && b.accuracy !== null ? Math.min(Number(b.accuracy), 1e5) : null;

    const slotDate = String(b.slot_date || '');
    const slot = String(b.slot || '');
    if (!bookableDates().includes(slotDate) || !SLOT_IDS.includes(slot)) throw fail(400, 'Please choose a delivery slot.');
    if (Date.now() >= closesAt(slotDate, slot).getTime()) throw fail(409, 'That slot has just closed. Please pick another.');

    const items = [{ product: b.product, pack_id: packId, name: item.name, pack: item.pack, price: item.price, qty }];
    const subtotal = item.price * qty;
    const id = newOrderId();

    const track = randomBytes(18).toString('base64url');

    const sql = await db();
    const price = await quote(sql, subtotal, phone);
    const amount = price.total;
    if (price.gift) {
      const g = OFFERS.firstOrderGift;
      items.push({ product: g.product, pack_id: g.pack, name: `${g.name} (free first-order gift)`, pack: g.label, price: 0, qty: 1, free: true });
    }
    const cap = (await capacities(sql, [slotDate])).caps[`${slotDate}|${slot}`];
    if (!(cap > 0)) throw fail(409, 'That slot is closed. Please pick another.');
    // Count and insert in one statement, so two customers can't both take the last place.
    const inserted = await sql`
      insert into orders (id, customer_name, phone, house, street, landmark, pincode, lat, lng, loc_accuracy,
                          delivery_note, items, amount, slot_date, slot, track_token, subtotal, discount, delivery_fee, hub_id)
      select ${id}, ${name}, ${phone}, ${house}, ${street}, ${landmark}, ${pincode}, ${lat}::float8, ${lng}::float8,
             ${accuracy}::real, ${note}, ${JSON.stringify(items)}::jsonb, ${amount}::int, ${slotDate}::date, ${slot}, ${track},
             ${subtotal}::int, ${price.discount}::int, ${price.delivery_fee}::int, ${where.hub?.id ?? null}::int
      where (select count(*) from orders
             where slot_date = ${slotDate}::date and slot = ${slot}
               and (status in ('paid','out_for_delivery','delivered')
                    or (status = 'pending' and created_at > now() - make_interval(mins => ${HOLD_MINUTES})))) < ${cap}::int
      returning id`;
    if (!inserted.length) throw fail(409, 'Sorry, that slot just filled up. Please pick another.');

    let cf;
    try {
      cf = await cashfree('/orders', {
        method: 'POST',
        body: {
          order_id: id,
          order_amount: amount,
          order_currency: 'INR',
          customer_details: { customer_id: `c_${phone}`, customer_phone: phone, customer_name: name },
          order_meta: {
            // Used when a payment method has to leave the page (some UPI apps, bank 3-D Secure).
            return_url: `${origin(req)}/?cf_order={order_id}#shop`,
            notify_url: `${origin(req)}/api/cashfree-webhook`,
          },
          order_note: `${item.name} · ${item.pack}${qty > 1 ? ` × ${qty}` : ''}${price.gift ? ` + free ${price.gift.name} ${price.gift.pack}` : ''} · ${slotDate} ${slotLabel(slot)}`,
          // The slot place is held only this long, so the payment link expires with it.
          order_expiry_time: new Date(Date.now() + HOLD_MINUTES * 60e3).toISOString(),
        },
      });
    } catch (err) {
      await sql`delete from orders where id = ${id} and status = 'pending'`.catch(() => {});
      throw err;
    }
    send(res, 200, { order_id: id, payment_session_id: cf.payment_session_id, mode, track_token: track, amount, discount: price.discount });
  },
});
