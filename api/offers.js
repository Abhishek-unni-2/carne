// /api/offers
//   GET (public)    → { first_order_gift: { active, min_subtotal, name, pack } }   for the welcome pop-up and checkout
//   PATCH (owner)   { first_order_gift: boolean }                                   → switch the gift on or off
import { route, send, readJson, fail, OFFERS } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { giftActive } from './_orders.js';

const gift = (active) => {
  const g = OFFERS.firstOrderGift;
  return { active, min_subtotal: g.minSubtotal, name: g.name, pack: g.label };
};

export default route({
  async GET(req, res) {
    const sql = await db();
    send(res, 200, { first_order_gift: gift(await giftActive(sql)) });
  },

  async PATCH(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req);
    if (typeof b.first_order_gift !== 'boolean') throw fail(400, 'Say whether the first-order gift is on or off.');
    await sql`insert into settings (key, value) values ('first_order_gift', ${JSON.stringify({ active: b.first_order_gift })}::jsonb)
              on conflict (key) do update set value = excluded.value`;
    send(res, 200, { first_order_gift: gift(b.first_order_gift) });
  },
});
