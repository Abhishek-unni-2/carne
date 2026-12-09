// Shared by the /api functions. Files starting with "_" are not routes on Vercel.

// Prices live on the server so the browser can't change what gets charged.
// Keep in sync with the prices shown in index.html (#range).
export const PRODUCTS = {
  'curry-cut':       { name: 'Curry Cut',       pack: '450 g', price: 279 }, // rupees
  'breast-boneless': { name: 'Breast Boneless', pack: '400 g', price: 349 },
  'boneless-thighs': { name: 'Boneless Thighs', pack: '300 g', price: 299 },
  'wings':           { name: 'Wings with Skin', pack: '250 g', price: 169 },
};
export const MAX_QTY = 10;

// Orders are only accepted with a pin inside this box. null = deliver anywhere (testing).
// Before launch, switch back to greater Bengaluru:
//   export const SERVICE_AREA = { minLat: 12.75, maxLat: 13.25, minLng: 77.35, maxLng: 77.9 };
export const SERVICE_AREA = null;

/* ───────── errors & responses ───────── */
// fail(400, 'message') → an error whose message is safe to show the customer.
export const fail = (status, message) => Object.assign(new Error(message), { status, public: message });

// route({ GET, POST, ... }) → a handler with method check and one error path.
export function route(handlers) {
  return async (req, res) => {
    const handler = handlers[req.method];
    if (!handler) {
      res.setHeader('Allow', Object.keys(handlers).join(', '));
      return send(res, 405, { error: 'Method not allowed' });
    }
    try {
      await handler(req, res);
    } catch (err) {
      const status = err.public ? err.status : 500;
      if (status >= 500) console.error(`[${req.method} ${req.url.split('?')[0]}]`, err.cfStatus ?? '', err.message);
      send(res, status, { error: err.public || 'Something went wrong. Please try again.' });
    }
  };
}

export function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

export const query = (req) => new URL(req.url, 'http://x').searchParams;

// Vercel parses JSON into req.body; the local dev server hands over the raw stream.
export async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try {
    if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
    return JSON.parse((await readRaw(req)) || '{}');
  } catch {
    throw fail(400, 'Invalid request body.');
  }
}

export async function readRaw(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e5) throw fail(413, 'Request too large.');
  }
  return raw;
}

export function origin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

/* ───────── validation ───────── */
// Indian mobile: accepts "98765 43210", "+91 98765-43210", "098765..." → "9876543210"
export function cleanPhone(v) {
  const digits = String(v ?? '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

export const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/* ───────── Cashfree ───────── */
// CASHFREE_ENV=production switches to live keys and the live API; anything else is the test sandbox.
export function cashfreeKeys() {
  const { CASHFREE_APP_ID: id, CASHFREE_SECRET_KEY: secret, CASHFREE_ENV } = process.env;
  if (!id || !secret) throw fail(500, 'Payments are not configured on the server.');
  const mode = String(CASHFREE_ENV || '').trim().toLowerCase() === 'production' ? 'production' : 'sandbox';
  return { id, secret, mode, base: mode === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg' };
}

// Thin wrapper over the Cashfree PG REST API (no SDK needed).
export async function cashfree(path, { method = 'GET', body } = {}) {
  const creds = cashfreeKeys();
  const res = await fetch(`${creds.base}${path}`, {
    method,
    headers: {
      'x-client-id': creds.id,
      'x-client-secret': creds.secret,
      'x-api-version': '2025-01-01',
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Never pass Cashfree's own status through: a 401 here means *our* keys are wrong, not the user's session.
    throw Object.assign(new Error(data.message || `Cashfree ${res.status}`), { cfStatus: res.status, cfCode: data.code });
  }
  return data;
}
