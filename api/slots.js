// /api/slots
//   GET              → { area: { lat, lng, radius_km } | null, days: [{ date, slots: [{ id, label, state: open|full|closed|past, left }] }] }  (public, for checkout)
//   PATCH (owner)    { defaults: { morning, midday, evening } }       → default limit per slot
//                    { date, slot, capacity: number | null }          → limit for one day (0 = closed, null = back to default)
import { route, fail, send, readJson, publicArea } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { SLOT_IDS, availability } from './_slots.js';

const limit = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 500) throw fail(400, 'A slot limit must be a whole number from 0 to 500.');
  return n;
};

export default route({
  async GET(req, res) {
    send(res, 200, { area: publicArea(), days: await availability(await db()) });
  },

  async PATCH(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req);
    if (b.defaults) {
      const value = Object.fromEntries(SLOT_IDS.map((id) => [id, limit(b.defaults[id])]));
      await sql`insert into settings (key, value) values ('slot_capacity', ${JSON.stringify(value)}::jsonb)
                on conflict (key) do update set value = excluded.value`;
      return send(res, 200, { ok: true });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date || '') || !SLOT_IDS.includes(b.slot)) throw fail(400, 'Pick a day and slot.');
    if (b.capacity === null) await sql`delete from slot_caps where slot_date = ${b.date}::date and slot = ${b.slot}`;
    else {
      await sql`insert into slot_caps (slot_date, slot, capacity) values (${b.date}::date, ${b.slot}, ${limit(b.capacity)})
                on conflict (slot_date, slot) do update set capacity = excluded.capacity`;
    }
    send(res, 200, { ok: true });
  },
});
