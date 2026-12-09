// Payment confirmation shared by verify-payment, the Cashfree webhook and the admin "recheck".
import { cashfree } from './_lib.js';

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
