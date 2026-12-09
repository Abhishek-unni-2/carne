// /api/auth  POST { username, password } log in · GET who am I · DELETE log out
// Owner: username "admin" + ADMIN_PASSWORD. Delivery riders: their mobile number + the password the owner set.
import { createHash } from 'node:crypto';
import { route, fail, send, readJson, cleanPhone } from './_lib.js';
import { db } from './_db.js';
import { readSession, setSession, clearSession, checkPassword, passStamp, safeEqual, requireSession } from './_auth.js';

const MAX_FAILS = 8;          // per username
const WINDOW = '15 minutes';  // lockout window

const digest = (s) => createHash('sha256').update(String(s)).digest('hex');

export default route({
  async GET(req, res) {
    if (!readSession(req)) throw fail(401, 'Please log in.');
    const s = await requireSession(req, await db(), ['owner', 'rider']);
    send(res, 200, { role: s.role, name: s.name });
  },

  async DELETE(req, res) {
    clearSession(res);
    send(res, 200, { ok: true });
  },

  async POST(req, res) {
    const { username, password } = await readJson(req);
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      throw fail(400, 'Enter your username and password.');
    }
    const isOwner = username.trim().toLowerCase() === 'admin';
    const phone = isOwner ? null : cleanPhone(username);
    const key = isOwner ? 'admin' : phone || username.trim().toLowerCase().slice(0, 40);

    const sql = await db();
    const [lock] = await sql`select fails from login_attempts where key = ${key} and first_at > now() - ${WINDOW}::interval`;
    if (lock && lock.fails >= MAX_FAILS) throw fail(429, 'Too many wrong attempts. Try again in 15 minutes.');

    let session = null;
    if (isOwner) {
      const adminPw = process.env.ADMIN_PASSWORD;
      if (!adminPw || adminPw.length < 8) throw fail(500, 'ADMIN_PASSWORD is missing or shorter than 8 characters.');
      if (safeEqual(digest(password), digest(adminPw))) session = { role: 'owner', name: 'Owner' };
    } else if (phone) {
      const [r] = await sql`select id, name, pass_hash, active from riders where phone = ${phone}`;
      if (r && r.active && (await checkPassword(password, r.pass_hash))) {
        session = { role: 'rider', id: r.id, name: r.name, stamp: passStamp(r.pass_hash) };
      }
    }

    if (!session) {
      await sql`insert into login_attempts (key, fails, first_at) values (${key}, 1, now())
                on conflict (key) do update set
                  fails    = case when login_attempts.first_at > now() - ${WINDOW}::interval then login_attempts.fails + 1 else 1 end,
                  first_at = case when login_attempts.first_at > now() - ${WINDOW}::interval then login_attempts.first_at else now() end`;
      throw fail(401, 'Wrong username or password.');
    }
    await sql`delete from login_attempts where key = ${key}`;
    setSession(req, res, session);
    send(res, 200, { role: session.role, name: session.name });
  },
});
