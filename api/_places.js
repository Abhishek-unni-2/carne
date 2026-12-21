// Place search behind our own API, so no key ever reaches the browser.
// GOOGLE_MAPS_API_KEY set → Google Places API (New) + Geocoding API.
// Not set → OpenStreetMap: Photon for search-as-you-type, Nominatim for one-off lookups (its policy forbids autocomplete).
import { fail } from './_lib.js';

const UA = { 'User-Agent': 'hyperlocal-delivery-check/1.0', 'Accept-Language': 'en' };
const key = () => process.env.GOOGLE_MAPS_API_KEY || '';
export const provider = () => (key() ? 'google' : 'osm');

async function getJson(url, init) {
  const ctrl = AbortSignal.timeout(6000);
  let res;
  try { res = await fetch(url, { ...init, signal: ctrl }); }
  catch { throw fail(502, 'Location search is not responding. Try again, or use your current location.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[places]', res.status, data?.error?.message || data?.error_message || '');
    throw fail(502, 'Location search is unavailable right now. Try again, or use your current location.');
  }
  return data;
}

/* ───────── autocomplete → [{ placeId, title, subtitle }] ───────── */
// bias: { lat, lng } to rank nearby places first
export async function autocomplete(q, { session, bias } = {}) {
  if (provider() === 'google') {
    const data = await getJson('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key() },
      body: JSON.stringify({
        input: q,
        includedRegionCodes: ['in'],
        ...(session && { sessionToken: session }),
        ...(bias && { locationBias: { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 30000 } } }),
      }),
    });
    return (data.suggestions || []).filter((s) => s.placePrediction).slice(0, 6).map(({ placePrediction: p }) => ({
      placeId: p.placeId,
      title: p.structuredFormat?.mainText?.text || p.text?.text || '',
      subtitle: p.structuredFormat?.secondaryText?.text || '',
    }));
  }
  const u = new URL('https://photon.komoot.io/api/');
  u.search = new URLSearchParams({ q, limit: '10', lang: 'en', ...(bias && { lat: bias.lat, lon: bias.lng }) });
  const data = await getJson(u, { headers: UA });
  const seen = new Set();
  return (data.features || [])
    .filter((f) => f.properties?.countrycode === 'IN' && f.properties.osm_id)
    .map(({ properties: p }) => ({
      placeId: `osm:${p.osm_type}${p.osm_id}`,
      title: p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.locality || p.district || p.city || '',
      subtitle: [p.street !== p.name && p.street, p.locality, p.district, p.city, p.state].filter((v, i, a) => v && v !== p.name && a.indexOf(v) === i).join(', '),
    }))
    .filter((r) => r.title && !seen.has(`${r.title}|${r.subtitle}`) && seen.add(`${r.title}|${r.subtitle}`))
    .slice(0, 6);
}

/* ───────── details / reverse → { placeId, lat, lng, locality, city, state, address } ───────── */
export async function details(placeId, { session } = {}) {
  if (placeId.startsWith('osm:')) {
    const m = /^osm:([NWR])(\d{1,15})$/.exec(placeId);
    if (!m) throw fail(400, 'Unknown place.');
    const u = new URL('https://nominatim.openstreetmap.org/lookup');
    u.search = new URLSearchParams({ osm_ids: `${m[1]}${m[2]}`, format: 'jsonv2', addressdetails: '1' });
    const [r] = await getJson(u, { headers: UA });
    if (!r) throw fail(404, 'That place could not be found. Try another search.');
    return { placeId, lat: Number(r.lat), lng: Number(r.lon), ...osmAddress(r.address), address: r.display_name };
  }
  if (provider() !== 'google' || !/^[\w-]{10,300}$/.test(placeId)) throw fail(400, 'Unknown place.');
  const u = new URL(`https://places.googleapis.com/v1/places/${placeId}`);
  if (session) u.searchParams.set('sessionToken', session);
  const p = await getJson(u, {
    headers: { 'X-Goog-Api-Key': key(), 'X-Goog-FieldMask': 'id,location,addressComponents,formattedAddress,displayName' },
  });
  const addr = googleAddress((p.addressComponents || []).map((c) => ({ name: c.longText, types: c.types || [] })));
  if (!addr.locality) addr.locality = p.displayName?.text || '';
  return { placeId, lat: p.location?.latitude, lng: p.location?.longitude, ...addr, address: p.formattedAddress || '' };
}

export async function reverse(lat, lng) {
  if (provider() === 'google') {
    const u = new URL('https://maps.googleapis.com/maps/api/geocode/json');
    u.search = new URLSearchParams({ latlng: `${lat},${lng}`, key: key(), language: 'en' });
    const data = await getJson(u);
    const best = data.results?.[0];
    if (!best) return { placeId: '', locality: '', city: '', state: '', address: '' };
    const parts = best.address_components.map((c) => ({ name: c.long_name, types: c.types }));
    return { placeId: best.place_id, ...googleAddress(parts), address: best.formatted_address };
  }
  const u = new URL('https://nominatim.openstreetmap.org/reverse');
  u.search = new URLSearchParams({ lat, lon: lng, format: 'jsonv2', zoom: '16', addressdetails: '1' });
  const r = await getJson(u, { headers: UA });
  return { placeId: r.osm_id ? `osm:${String(r.osm_type || '')[0]?.toUpperCase()}${r.osm_id}` : '', ...osmAddress(r.address), address: r.display_name || '' };
}

function osmAddress(a = {}) {
  return {
    locality: a.suburb || a.neighbourhood || a.quarter || a.city_district || a.town || a.village || a.road || '',
    city: a.city || a.town || a.state_district || a.county || '',
    state: a.state || '',
  };
}

function googleAddress(parts) {
  const of = (...types) => types.map((t) => parts.find((p) => p.types.includes(t))?.name).find(Boolean) || '';
  return {
    locality: of('sublocality_level_1', 'sublocality', 'neighborhood', 'sublocality_level_2', 'route'),
    city: of('locality', 'administrative_area_level_3', 'administrative_area_level_2'),
    state: of('administrative_area_level_1'),
  };
}
