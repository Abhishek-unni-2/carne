// POST /api/cashfree-webhook: Cashfree calls this after a payment, even if the customer closed the tab.
// The payload is only used as a hint: syncPayment re-reads the order from Cashfree before marking it paid,
// so a forged call can't mark anything paid. The signature check is defence in depth.
import { createHmac } from 'node:crypto';
import { route, send, readRaw, cashfreeKeys } from './_lib.js';
import { safeEqual } from './_auth.js';
import { db } from './_db.js';
import { syncPayment } from './_orders.js';

export const config = { api: { bodyParser: false } };

export default route({
  async POST(req, res) {
    // The signature covers the exact bytes Cashfree sent, so read the raw stream *before* touching
    // req.body: on Vercel, reading req.body parses (and consumes) the stream.
    let raw = await readRaw(req).catch(() => '');
    if (!raw && req.body) raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    const ts = req.headers['x-webhook-timestamp'];
    const sig = req.headers['x-webhook-signature'];
    const expected = createHmac('sha256', cashfreeKeys().secret).update(`${ts}${raw}`).digest('base64');
    if (!ts || !sig || !safeEqual(sig, expected)) return send(res, 401, { error: 'Bad signature' });

    let orderId;
    try { orderId = JSON.parse(raw)?.data?.order?.order_id; } catch { /* ignore */ }
    if (typeof orderId === 'string' && orderId.startsWith('CG-')) await syncPayment(await db(), orderId);
    send(res, 200, { ok: true });
  },
});
