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
