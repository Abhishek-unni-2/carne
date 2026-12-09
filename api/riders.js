// /api/riders, owner only.
//   GET   → { riders } with today's numbers
//   POST  { name, phone, password } → { rider }
//   PATCH { id, name?, active?, password? } → { rider }
import { route, fail, send, readJson, cleanPhone, text } from './_lib.js';
import { db } from './_db.js';
import { requireSession, hashPassword } from './_auth.js';

const IST = `'Asia/Kolkata'`;
const TODAY = `(date_trunc('day', now() at time zone ${IST}) at time zone ${IST})`;
const LIST = `select r.id, r.name, r.phone, r.active, r.created_at,
    count(o.id) filter (where o.status in ('paid','out_for_delivery'))::int        as open_orders,
    count(o.id) filter (where o.delivered_at >= ${TODAY})::int                     as delivered_today,
    count(o.id) filter (where o.status = 'delivered')::int                         as delivered_total
  from riders r left join orders o on o.rider_id = r.id`;

function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 6) throw fail(400, 'Password must be at least 6 characters.');
  return pw;
}

export default route({
  async GET(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const riders = await sql.query(`${LIST} group by r.id order by r.active desc, r.name`);
    send(res, 200, { riders });
  },

  async POST(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req);
    const name = text(b.name, 60);
    if (name.length < 2) throw fail(400, 'Enter the rider’s name.');
    const phone = cleanPhone(b.phone);
    if (!phone) throw fail(400, 'Enter a valid 10-digit mobile number.');
    const hash = await hashPassword(checkPassword(b.password));
    const [dupe] = await sql`select id from riders where phone = ${phone}`;
    if (dupe) throw fail(409, 'A rider with this mobile number already exists.');
    const [{ id }] = await sql`insert into riders (name, phone, pass_hash) values (${name}, ${phone}, ${hash}) returning id`;
    const [rider] = await sql.query(`${LIST} where r.id = $1 group by r.id`, [id]);
    send(res, 201, { rider });
  },

  async PATCH(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req);
    const id = Number(b.id);
    const [r] = await sql`select id from riders where id = ${id}`;
    if (!r) throw fail(404, 'Rider not found.');
    if (b.name !== undefined) {
      const name = text(b.name, 60);
      if (name.length < 2) throw fail(400, 'Enter the rider’s name.');
      await sql`update riders set name = ${name} where id = ${id}`;
    }
    if (b.active !== undefined) await sql`update riders set active = ${Boolean(b.active)} where id = ${id}`;
    if (b.password !== undefined) {
      const hash = await hashPassword(checkPassword(b.password));
      await sql`update riders set pass_hash = ${hash} where id = ${id}`;
    }
    const [rider] = await sql.query(`${LIST} where r.id = $1 group by r.id`, [id]);
    send(res, 200, { rider });
  },
});
