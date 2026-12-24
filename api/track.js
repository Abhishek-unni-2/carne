// GET  /api/track?t=<token> → the customer's own order status. The token is unguessable and only
// given to the customer at checkout, so no login is needed.
// POST /api/track { order_id } → { paid, status }: back from a payment, ask Cashfree directly (the browser's word
// that it paid is never trusted). /api/verify-payment is rewritten here in vercel.json for pages still cached.
import { route, fail, send, query, readJson } from './_lib.js';
import { db } from './_db.js';
import { syncPayment } from './_orders.js';

export default route({
  async POST(req, res) {
    const { order_id: id } = await readJson(req);
    if (typeof id !== 'string' || !/^CG-[A-Z0-9]{4,12}$/.test(id)) throw fail(400, 'Missing order id.');
    const status = await syncPayment(await db(), id);
    if (!status) throw fail(404, 'Order not found.');
    send(res, 200, { paid: status !== 'pending' && status !== 'cancelled', status });
  },

  async GET(req, res) {
    const t = query(req).get('t') || '';
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(t)) throw fail(404, 'Order not found.');
    const sql = await db();
    let [o] = await sql`select id, status from orders where track_token = ${t}`;
    if (!o) throw fail(404, 'Order not found.');
    if (o.status === 'pending') await syncPayment(sql, o.id); // they may be checking right after paying

    [o] = await sql`
      select o.id, o.status, o.items, o.amount, o.discount, o.delivery_fee, to_char(o.slot_date, 'YYYY-MM-DD') as slot_date, o.slot,
             o.customer_name, o.street, o.pincode, o.created_at, o.paid_at, o.out_at, o.delivered_at, o.cancelled_at,
             o.stop_no, split_part(r.name, ' ', 1) as rider_first_name,
             (select count(*)::int from orders x
               where x.trip_id = o.trip_id and x.stop_no < o.stop_no and x.status = 'out_for_delivery') as stops_before
      from orders o left join riders r on r.id = o.rider_id
      where o.track_token = ${t}`;
    send(res, 200, { order: o });
  },
});
