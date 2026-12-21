// Shared by the /api functions. Files starting with "_" are not routes on Vercel.

// Prices live on the server so the browser can't change what gets charged.
// Keep in sync with the prices shown in index.html (#range, the data-packs on each Buy button).
export const PRODUCTS = {
  'curry-cut':       { name: 'Curry Cut',       packs: { '450g': { label: '450 g', price: 199 }, '1kg': { label: '1 kg', price: 399 } } },
  'breast-boneless': { name: 'Breast Boneless', packs: { '400g': { label: '400 g', price: 299 } } },   // 1 kg returns once its boxes are printed
  'boneless-thighs': { name: 'Boneless Thighs', packs: { '300g': { label: '300 g', price: 229 } } },   // 300 g until the printed boxes run out, then 450 g
  'wings':           { name: 'Wings with Skin', packs: { '250g': { label: '250 g', price: 149 } } },
  // Combos: one fixed bundle at one price
  'family-weekend-combo': { name: 'Family Weekend Combo', packs: { combo: { label: 'Curry Cut 1 kg + Wings 250 g', price: 499 } } },
  'protein-lover-combo':  { name: 'Protein Lover Combo',  packs: { combo: { label: 'Breast Boneless 400 g + Boneless Thighs 300 g', price: 479 } } },
  'weekend-feast-combo':  { name: 'Weekend Feast Combo',  packs: { combo: { label: 'Curry Cut 1 kg + Breast Boneless 400 g + Wings 250 g', price: 699 } } },
}; // prices in rupees

// Offers. The server applies them; the browser only displays what the server quotes.
export const OFFERS = {
  firstOrders: { count: 5, discount: 30, minSubtotal: 299 }, // ₹30 off a customer's first 5 paid orders (by mobile), items ≥ ₹299
  // A free pack with a customer's very first paid order (by mobile), items ≥ ₹299. On top of the ₹30 off.
  // Short-term: the owner switches it on/off in /admin → Dispatch → Offers (settings key 'first_order_gift').
  firstOrderGift: { minSubtotal: 299, product: 'curry-cut', pack: '450g', name: 'Curry Cut', label: '450 g' },
  freeDeliveryFrom: 399,                                      // items total at or above this: free delivery
  deliveryFee: 0,                                             // below it (0 = delivery always free)
};
export const MAX_QTY = 10;

// Delivery area: a circle around the kitchen. Straight-line distance, not road distance.
// The kitchen's position can also come from KITCHEN_LAT / KITCHEN_LNG (e.g. in Vercel) without a code change.
// lat/lng null = no limit (testing only).
const envNum = (v) => (v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
export const SERVICE_AREA = {
  lat: envNum(process.env.KITCHEN_LAT) ?? null,
  lng: envNum(process.env.KITCHEN_LNG) ?? null,
  radiusKm: envNum(process.env.DELIVERY_RADIUS_KM) ?? 3,
};

export function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

// The owner sets the kitchen pin and radius in /admin → Dispatch → Delivery area (settings table).
// KITCHEN_LAT / KITCHEN_LNG are only the fallback. → { lat, lng, radius_km } or null (no limit).
export async function serviceArea(sql) {
  const [row] = await sql`select value from settings where key = 'service_area'`;
  if (row?.value?.lat != null) return row.value;
  return SERVICE_AREA.lat === null ? null : { lat: SERVICE_AREA.lat, lng: SERVICE_AREA.lng, radius_km: SERVICE_AREA.radiusKm };
}
export const inArea = (area, lat, lng) => !area || distanceKm(area.lat, area.lng, lat, lng) <= area.radius_km;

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
export async function readJson(req, max = 1e5) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw;
  try {
    raw = typeof req.body === 'string' ? req.body : await readRaw(req, max);
    return JSON.parse(raw || '{}');
  } catch (err) {
    if (err.public) throw err;
    throw fail(400, 'Invalid request body.');
  }
}

export async function readRaw(req, max = 1e5) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) throw fail(413, 'Request too large.');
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
