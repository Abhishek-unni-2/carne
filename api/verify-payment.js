// POST /api/verify-payment  { order_id } → { paid, status }
// Asks Cashfree directly: the browser's word that a payment succeeded is never trusted.
import { route, fail, send, readJson } from './_lib.js';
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
});
