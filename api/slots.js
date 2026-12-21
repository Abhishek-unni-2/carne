// /api/slots
//   GET              → { area: { lat, lng, radius_km } | null, zones: [{ id, name, zone }], days: [{ date, slots: [{ id, label, state: open|full|closed|past, left }] }] }  (public, for checkout)
//   PATCH (owner)    { defaults: { morning, midday, evening } }       → default limit per slot
//                    { date, slot, capacity: number | null }          → limit for one day (0 = closed, null = back to default)
//                    { area: { lat, lng, radius_km } | null }          → delivery circle around the kitchen (null = no limit)
import { route, fail, send, readJson, serviceArea } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { activeHubs } from './_zones.js';
import { SLOT_IDS, availability } from './_slots.js';

const limit = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 500) throw fail(400, 'A slot limit must be a whole number from 0 to 500.');
  return n;
};

export default route({
  async GET(req, res) {
    const sql = await db();
    // Active hub zones replace the kitchen circle; checkout draws whichever applies.
    const [area, days, hubs] = await Promise.all([serviceArea(sql), availability(sql), activeHubs(sql)]);
    const zones = hubs.map((h) => ({ id: h.id, name: h.name, zone: h.zone }));
    send(res, 200, { area: zones.length ? null : area, zones, days });
  },

  async PATCH(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req);
    if (b.area !== undefined) {
      if (b.area === null) {
        await sql`delete from settings where key = 'service_area'`;
        return send(res, 200, { ok: true });
      }
      const lat = Number(b.area.lat);
      const lng = Number(b.area.lng);
      const r = Number(b.area.radius_km);
      if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) throw fail(400, 'Set the kitchen location on the map.');
      if (!(r >= 0.5 && r <= 30)) throw fail(400, 'Radius must be between 0.5 and 30 km.');
      const value = { lat: +lat.toFixed(6), lng: +lng.toFixed(6), radius_km: Math.round(r * 10) / 10 };
      await sql`insert into settings (key, value) values ('service_area', ${JSON.stringify(value)}::jsonb)
                on conflict (key) do update set value = excluded.value`;
      return send(res, 200, { ok: true, area: value });
    }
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
