// /api/places (public): the location picker's search, proxied so the API key stays on the server.
//   GET ?q=<text>&session=<uuid>        → { provider, results: [{ placeId, title, subtitle }] }
//   GET ?placeId=<id>&session=<uuid>    → { placeId, lat, lng, locality, city, state, address }
import { route, send, query, fail, serviceArea } from './_lib.js';
import { db } from './_db.js';
import { activeHubs } from './_zones.js';
import { autocomplete, details, provider } from './_places.js';

const BLR = { lat: 12.905, lng: 77.665 };
let biasCache = { at: 0, value: null };

// Rank results near where we deliver: the first hub's centre, else the kitchen, else Bengaluru.
async function bias() {
  if (Date.now() - biasCache.at < 10 * 60e3 && biasCache.value) return biasCache.value;
  let value = BLR;
  try {
    const sql = await db();
    const [hub] = await activeHubs(sql);
    const area = hub ? null : await serviceArea(sql);
    if (hub?.bbox) value = { lat: (hub.bbox[1] + hub.bbox[3]) / 2, lng: (hub.bbox[0] + hub.bbox[2]) / 2 };
    else if (area) value = { lat: area.lat, lng: area.lng };
  } catch { /* search still works without a bias */ }
  biasCache = { at: Date.now(), value };
  return value;
}

const sessionOf = (p) => (/^[\w-]{8,64}$/.test(p.get('session') || '') ? p.get('session') : undefined);

export default route({
  async GET(req, res) {
    const p = query(req);
    const placeId = p.get('placeId');
    if (placeId) {
      if (placeId.length > 300) throw fail(400, 'Unknown place.');
      return send(res, 200, await details(placeId, { session: sessionOf(p) }));
    }
    const q = String(p.get('q') || '').replace(/\s+/g, ' ').trim();
    if (q.length < 3) return send(res, 200, { provider: provider(), results: [] });
    if (q.length > 120) throw fail(400, 'Search text is too long.');
    send(res, 200, { provider: provider(), results: await autocomplete(q, { session: sessionOf(p), bias: await bias() }) });
  },
});
