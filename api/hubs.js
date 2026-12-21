// /api/hubs (owner only): delivery hubs and their zone polygons.
//   GET                                                     → { hubs: [{ id, name, city, city_id, state, kml_id, zone, bbox, active, updated_at }] }
//   POST   { name, city, state?, zone: <GeoJSON or KML text> } → { hub }
//   PATCH  { id, name?, city?, state?, active?, zone? }       → { hub }
//   DELETE ?id=<id>                                         → { ok }
import { route, send, readJson, query, fail, text } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { parseZone, citySlug } from './_zones.js';

const COLS = 'id, name, city, city_id, state, kml_id, zone, bbox, active, updated_at';
const MAX_BODY = 3e6; // zone files can be large

async function owner(req) {
  const sql = await db();
  await requireSession(req, sql, ['owner']);
  return sql;
}

const name = (v) => {
  const n = text(v, 60);
  if (n.length < 2) throw fail(400, 'Give the hub a name, e.g. “HSR kitchen”.');
  return n;
};
const city = (v) => {
  const c = text(v, 60);
  if (c.length < 2) throw fail(400, 'Enter the city this hub serves.');
  return c;
};

export default route({
  async GET(req, res) {
    const sql = await owner(req);
    send(res, 200, { hubs: await sql.query(`select ${COLS} from hubs order by id`) });
  },

  async POST(req, res) {
    const sql = await owner(req);
    const b = await readJson(req, MAX_BODY);
    const z = parseZone(b.zone);
    const c = city(b.city);
    const [hub] = await sql.query(
      `insert into hubs (name, city, city_id, state, kml_id, zone, bbox) values ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb) returning ${COLS}`,
      [name(b.name), c, citySlug(c), text(b.state, 60), z.kml_id, JSON.stringify(z.zone), JSON.stringify(z.bbox)],
    );
    send(res, 200, { hub });
  },

  async PATCH(req, res) {
    const sql = await owner(req);
    const b = await readJson(req, MAX_BODY);
    const id = Number(b.id);
    const [cur] = await sql`select id, name, city, state, active from hubs where id = ${id}`;
    if (!cur) throw fail(404, 'That hub no longer exists.');
    const z = b.zone !== undefined ? parseZone(b.zone) : null;
    const c = b.city !== undefined ? city(b.city) : cur.city;
    const [hub] = await sql.query(
      `update hubs set name = $2, city = $3, city_id = $4, state = $5, active = $6,
         kml_id = coalesce($7, kml_id), zone = coalesce($8::jsonb, zone), bbox = coalesce($9::jsonb, bbox), updated_at = now()
       where id = $1 returning ${COLS}`,
      [id, b.name !== undefined ? name(b.name) : cur.name, c, citySlug(c), b.state !== undefined ? text(b.state, 60) : cur.state,
        b.active !== undefined ? Boolean(b.active) : cur.active, z?.kml_id ?? null, z ? JSON.stringify(z.zone) : null, z ? JSON.stringify(z.bbox) : null],
    );
    send(res, 200, { hub });
  },

  async DELETE(req, res) {
    const sql = await owner(req);
    const id = Number(query(req).get('id'));
    await sql`delete from hubs where id = ${id}`;
    send(res, 200, { ok: true });
  },
});
