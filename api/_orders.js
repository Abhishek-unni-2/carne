// Pricing (offers from /admin → Products) and payment confirmation, shared by checkout, /api/track, the webhook and the admin "recheck".
import { cashfree, OFFERS } from './_lib.js';
import { getOffers } from './_catalog.js';


// What a customer pays for an items total. phone (optional) decides the first-orders discount and gift.
export async function quote(sql, subtotal, phone, offers) {
  const o = offers || await getOffers(sql);
  const f = { ...o.first_orders, minSubtotal: o.first_orders.min_subtotal };
  const g = { name: o.gift.name, label: o.gift.label, minSubtotal: o.gift.min_subtotal, product: o.gift.product, pack: o.gift.pack };
  let paidBefore = null;
  if (phone) {
    const [r] = await sql`select count(*)::int as n from orders where phone = ${phone} and status in ('paid','out_for_delivery','delivered')`;
    paidBefore = r.n;
  }
  const eligible = f.active && paidBefore !== null && paidBefore < f.count;
  const discount = eligible && subtotal >= f.minSubtotal ? f.discount : 0;
  const deliveryFee = subtotal >= OFFERS.freeDeliveryFrom ? 0 : OFFERS.deliveryFee;
  const giftOn = o.gift.active;
  const firstOrder = paidBefore === 0;
  return {
    subtotal,
    discount,
    // { name, pack } when this order gets the free pack
    gift: giftOn && firstOrder && subtotal >= g.minSubtotal ? { name: g.name, pack: g.label, product: g.product, pack_id: g.pack } : null,
    gift_offer: giftOn ? { first_order: paidBefore === null ? null : firstOrder, min_subtotal: g.minSubtotal, name: g.name, pack: g.label } : null,
    delivery_fee: deliveryFee,
    total: subtotal - discount + deliveryFee,
    // for the checkout's hints
    offer: paidBefore === null || !f.active ? null // no mobile number yet, or the offer is off
      : { eligible, orders_left: eligible ? f.count - paidBefore : 0, min_subtotal: f.minSubtotal, amount: f.discount },
    free_delivery_from: OFFERS.freeDeliveryFrom,
  };
}

// Asks Cashfree for the truth and moves a pending order to paid. Safe to call any number of times.
export async function syncPayment(sql, orderId) {
  const [row] = await sql`select status, amount from orders where id = ${orderId}`;
  if (!row) return null;
  if (row.status !== 'pending') return row.status;

  let cf;
  try {
    cf = await cashfree(`/orders/${encodeURIComponent(orderId)}`);
  } catch (err) {
    if (err.cfStatus === 404) return 'pending'; // Cashfree order was never created
    throw err;
  }
  if (cf.order_status !== 'PAID') return 'pending';
  if (Math.round(Number(cf.order_amount) * 100) !== row.amount * 100) {
    console.error('[syncPayment] amount mismatch', orderId, cf.order_amount, row.amount);
    return 'pending';
  }

  let payment = {};
  try {
    const payments = await cashfree(`/orders/${encodeURIComponent(orderId)}/payments`);
    payment = payments.find?.((p) => p.payment_status === 'SUCCESS') || {};
  } catch { /* the order is paid either way; payment details are nice-to-have */ }

  await sql`update orders set status = 'paid', paid_at = now(), updated_at = now(),
              cf_payment_id = ${payment.cf_payment_id ? String(payment.cf_payment_id) : null},
              payment_method = ${payment.payment_group || null}
            where id = ${orderId} and status = 'pending'`;
  console.log('[order] paid', orderId, row.amount);
  return 'paid';
}

// Keep a trip's status in step with its orders: on_route → done when no stop is left, and back
// to on_route if the owner un-delivers a stop.
export async function refreshTrip(sql, tripId) {
  if (!tripId) return;
  await sql`update trips t set status = 'done', done_at = now()
            where t.id = ${tripId} and t.status = 'on_route'
              and not exists (select 1 from orders o where o.trip_id = t.id and o.status in ('paid','out_for_delivery'))`;
  await sql`update trips t set status = 'on_route', done_at = null
            where t.id = ${tripId} and t.status = 'done'
              and exists (select 1 from orders o where o.trip_id = t.id and o.status in ('paid','out_for_delivery'))`;
}
