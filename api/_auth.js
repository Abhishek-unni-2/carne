// Sessions are a signed cookie (no session table): base64url(payload).hmac
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fail } from './_lib.js';

const scrypt = promisify(scryptCb);
const COOKIE = 'cg_session';
const TTL = 7 * 24 * 3600; // seconds

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw fail(500, 'SESSION_SECRET is missing or shorter than 32 characters.');
  return s;
}

const mac = (data) => createHmac('sha256', secret()).update(data).digest('base64url');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function setSession(req, res, payload) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + TTL })).toString('base64url');
  const secure = String(req.headers['x-forwarded-proto'] || '').startsWith('https') ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${body}.${mac(body)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${TTL}${secure}`);
}

export function clearSession(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

export function readSession(req) {
  const raw = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [body, sig] = raw.split('.');
  if (!body || !sig || !safeEqual(sig, mac(body))) return null;
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString());
    return s.exp > Date.now() / 1000 ? s : null;
  } catch { return null; }
}

// A rider's session carries a fingerprint of their password hash, so resetting the password
// or deactivating the rider logs them out everywhere.
export const passStamp = (hash) => createHmac('sha256', 'stamp').update(hash).digest('base64url').slice(0, 12);

// requireSession(req, sql, ['owner']) → session, or throws 401/403.
export async function requireSession(req, sql, roles) {
  const s = readSession(req);
  if (!s) throw fail(401, 'Please log in.');
  if (s.role === 'rider') {
    const [r] = await sql`select name, pass_hash, active from riders where id = ${s.id}`;
    if (!r || !r.active || passStamp(r.pass_hash) !== s.stamp) throw fail(401, 'Please log in again.');
    s.name = r.name;
  }
  if (!roles.includes(s.role)) throw fail(403, 'Not allowed.');
  return s;
}

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function checkPassword(pw, stored) {
  const [, salt, key] = String(stored).split('$');
  if (!salt || !key) return false;
  const got = await scrypt(pw, Buffer.from(salt, 'base64url'), 32);
  return safeEqual(got.toString('base64url'), key);
}
