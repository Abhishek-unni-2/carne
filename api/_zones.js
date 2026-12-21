// Delivery zones: each hub (kitchen / dark store) covers one or more polygons, uploaded by the owner as
// GeoJSON or KML in /admin → Dispatch → Delivery zones. A point is serviceable if an active hub's polygon
// contains it. While no hub is active, the kitchen circle (settings.service_area) is used. With neither set,
// nobody is serviceable: an unset area must never mean "we deliver everywhere".
import { createHash } from 'node:crypto';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { serviceArea, inArea, fail } from './_lib.js';

const MAX_POINTS = 20000;

export const citySlug = (city) => String(city || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Active hubs, oldest first: if zones overlap, the first hub created wins.
export async function activeHubs(sql) {
  return sql`select id, name, city, city_id, state, kml_id, zone, bbox from hubs where active order by id`;
}

// → { serviceable, hub: { id, name, city, city_id, state, kml_id } | null, mode: 'zones' | 'circle' | 'unset', area }
export async function locate(sql, lat, lng, hubs) {
  hubs ??= await activeHubs(sql);
  if (hubs.length) {
    const point = { type: 'Point', coordinates: [lng, lat] };
    const hub = hubs.find((h) => inBbox(h.bbox, lat, lng) && booleanPointInPolygon(point, h.zone));
    if (!hub) return { serviceable: false, hub: null, mode: 'zones' };
    const { zone, bbox, ...info } = hub;
    return { serviceable: true, hub: info, mode: 'zones' };
  }
  const area = await serviceArea(sql);
  if (!area) return { serviceable: false, hub: null, mode: 'unset', area: null };
  return { serviceable: inArea(area, lat, lng), hub: null, mode: 'circle', area };
}

const inBbox = (b, lat, lng) => !b || (lng >= b[0] && lat >= b[1] && lng <= b[2] && lat <= b[3]);

/* ───────── parsing uploads ───────── */

// GeoJSON (FeatureCollection, Feature or bare geometry) or KML text → { zone: MultiPolygon, bbox, kml_id }
export function parseZone(input) {
  const raw = typeof input === 'string' ? input.trim() : input;
  if (!raw) throw fail(400, 'Choose a GeoJSON or KML file with the zone polygon.');
  const polygons = typeof raw === 'string' && raw.startsWith('<') ? fromKml(raw) : fromGeoJson(typeof raw === 'string' ? parseJson(raw) : raw);
  if (!polygons.length) throw fail(400, 'No polygon found in that file. Draw the zone as a polygon (not a line or pin) and export it again.');

  let points = 0;
  const clean = polygons.map((rings) => rings.map((ring, i) => {
    const pts = ring.map(([lng, lat]) => {
      if (!(Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
        throw fail(400, 'The zone has coordinates that are not valid longitude/latitude pairs.');
      }
      return [+lng.toFixed(6), +lat.toFixed(6)];
    });
    const [a, z] = [pts[0], pts[pts.length - 1]];
    if (a && (a[0] !== z[0] || a[1] !== z[1])) pts.push([...a]); // close the ring
    if (pts.length < 4) throw fail(400, `A polygon ${i ? 'hole' : 'outline'} needs at least 3 corners.`);
    points += pts.length;
    return pts;
  }));
  if (points > MAX_POINTS) throw fail(400, `That zone has ${points} points. Simplify it to under ${MAX_POINTS}.`);

  const zone = { type: 'MultiPolygon', coordinates: clean };
  const all = clean.flatMap((p) => p[0]);
  const bbox = [
    Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])),
    Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1])),
  ];
  // Changes whenever the shape changes, so a client can tell its cached zone is out of date.
  const kml_id = `zone_${createHash('sha1').update(JSON.stringify(clean)).digest('hex').slice(0, 12)}`;
  return { zone, bbox, kml_id };
}

function parseJson(text) {
  try { return JSON.parse(text); } catch { throw fail(400, 'That file is not valid GeoJSON or KML.'); }
}

// → [[outerRing, ...holes], ...] with rings as [[lng, lat], ...]
function fromGeoJson(g) {
  if (!g || typeof g !== 'object') return [];
  switch (g.type) {
    case 'FeatureCollection': return (g.features || []).flatMap(fromGeoJson);
    case 'Feature': return fromGeoJson(g.geometry);
    case 'GeometryCollection': return (g.geometries || []).flatMap(fromGeoJson);
    case 'Polygon': return [ringsOf(g.coordinates)];
    case 'MultiPolygon': return (g.coordinates || []).map(ringsOf);
    default: return [];
  }
}
const ringsOf = (rings) => (Array.isArray(rings) ? rings : []).map((r) => (Array.isArray(r) ? r : []).map((p) => [Number(p?.[0]), Number(p?.[1])]));

// KML: every <Polygon> → outerBoundaryIs + innerBoundaryIs rings. Coordinates are "lng,lat[,alt]" separated by whitespace.
function fromKml(xml) {
  const coords = (block) => [...block.matchAll(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/gi)]
    .map((m) => m[1].trim().split(/\s+/).filter(Boolean).map((t) => t.split(',').slice(0, 2).map(Number)));
  return [...xml.matchAll(/<Polygon[^>]*>([\s\S]*?)<\/Polygon>/gi)].map(([, body]) => {
    const outer = /<outerBoundaryIs[^>]*>([\s\S]*?)<\/outerBoundaryIs>/i.exec(body);
    const inner = [...body.matchAll(/<innerBoundaryIs[^>]*>([\s\S]*?)<\/innerBoundaryIs>/gi)];
    return [...coords(outer ? outer[1] : body).slice(0, 1), ...inner.flatMap((m) => coords(m[1]))];
  }).filter((rings) => rings.length);
}
