// POST /api/serviceability (public): does any active hub deliver to this point?
// Body: { lat, lng, placeId?, locality?, city?, state? }  (place fields come from /api/places; if locality is
// missing, e.g. after "Use current location", the server looks the point up.)
// → { stage: 'success' | 'not_serviceable', latitude, longitude, locality, placeId, state, city, cityId,
//     hubId, hubName, kmlId, isLocationServiceable, reason: null | 'outside_area' | 'not_set_up', message }
import { route, send, readJson, fail, text } from './_lib.js';
import { db } from './_db.js';
import { locate, citySlug } from './_zones.js';
import { reverse } from './_places.js';

const AREAS = 'HSR Layout, Haralur, Kasavanhalli, Eastwood Township and Ambalipura';

export default route({
  async POST(req, res) {
    const b = await readJson(req);
    const lat = Number(b.lat);
    const lng = Number(b.lng);
    if (!(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
      throw fail(400, 'That location could not be read. Try searching for your area instead.');
    }
    let place = { placeId: text(b.placeId, 300), locality: text(b.locality, 120), city: text(b.city, 80), state: text(b.state, 80) };
    if (!place.locality) {
      try { place = { ...(await reverse(lat, lng)), ...Object.fromEntries(Object.entries(place).filter(([, v]) => v)) }; }
      catch { /* the check matters more than the name */ }
    }

    const sql = await db();
    const { serviceable, hub, area, mode } = await locate(sql, lat, lng);
    const city = hub?.city || place.city || '';
    const where = place.locality || city || 'this location';
    send(res, 200, {
      stage: serviceable ? 'success' : 'not_serviceable',
      latitude: +lat.toFixed(6),
      longitude: +lng.toFixed(6),
      locality: place.locality || '',
      placeId: place.placeId || '',
      state: hub?.state || place.state || '',
      city,
      cityId: hub?.city_id || citySlug(city),
      hubId: hub?.id ?? null,
      hubName: hub?.name ?? null,
      kmlId: hub?.kml_id ?? null,
      isLocationServiceable: serviceable,
      reason: serviceable ? null : mode === 'unset' ? 'not_set_up' : 'outside_area',
      message: serviceable
        ? `Great news, we deliver to ${where}.`
        : mode === 'unset'
        ? 'Online orders open soon. We are setting up our delivery area, so please check back shortly.'
        : `Sorry, we don't deliver to ${where}. We deliver within ${area?.radius_km ?? 3} km of our Haralur unit: ${AREAS}.`,
    });
  },
});
