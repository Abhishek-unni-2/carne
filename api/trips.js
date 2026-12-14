// /api/trips: planning and running delivery trips (one rider, ~5 orders on one route, one slot).
//   GET   owner: ?date=YYYY-MM-DD&slot=morning → { orders, trips, riders, slots }   (the dispatch board)
//         rider:                               → { trips: [{ ..., orders }] }       (my trips)
//   POST  owner: { date, slot, rider_id, order_ids: [...] } → create a trip; stop order = order_ids order
//   PATCH { id, action, ... }
//         dispatch                          owner or the trip's rider: planned → on_route, its orders → out_for_delivery
//         set_rider { rider_id }            owner
//         add { order_ids }                 owner, planned trips
//         remove { order_id }               owner, planned trips
//         move { order_id, dir: -1 | 1 }    owner, planned trips: reorder stops
//         delete                            owner, planned trips: releases its orders
import { route, fail, send, readJson, query, serviceArea } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { SLOTS, SLOT_IDS, capacities, bookedCounts, istDate, addDays, closesAt } from './_slots.js';

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

const ORDER_COLS = `o.id, o.status, o.customer_name, o.phone, o.house, o.street, o.landmark, o.pincode, o.lat, o.lng,
  o.loc_accuracy, o.delivery_note, o.items, o.amount, o.trip_id, o.stop_no, o.paid_at, o.out_at, o.delivered_at,
  to_char(o.slot_date, 'YYYY-MM-DD') as slot_date, o.slot`;
const TRIP_COLS = `t.id, to_char(t.slot_date, 'YYYY-MM-DD') as slot_date, t.slot, t.status, t.rider_id,
  r.name as rider_name, r.phone as rider_phone, t.created_at, t.dispatched_at, t.done_at`;

async function loadTrip(sql, id) {
  const [t] = await sql`select id, status, rider_id, to_char(slot_date, 'YYYY-MM-DD') as slot_date, slot from trips where id = ${Number(id)}`;
  if (!t) throw fail(404, 'Trip not found.');
  return t;
}

async function renumber(sql, tripId) {
  await sql`update orders o set stop_no = x.n
            from (select id, row_number() over (order by stop_no, id)::int as n from orders where trip_id = ${tripId}) x
            where o.id = x.id`;
}

const ids = (v) => {
  if (!Array.isArray(v) || !v.length || v.length > 30 || !v.every((x) => typeof x === 'string')) throw fail(400, 'Select some orders first.');
  return [...new Set(v)];
};

// Attach orders (in the given order) to a trip, after the stops it already has.
async function attach(sql, trip, orderIds) {
  const ok = await sql`select id from orders where id = any(${orderIds}::text[]) and slot_date = ${trip.slot_date}::date
                       and slot = ${trip.slot} and status = 'paid' and trip_id is null`;
  if (ok.length !== orderIds.length) throw fail(409, 'Some of those orders are already in a trip or no longer waiting. Refresh and try again.');
  await sql`update orders o set trip_id = ${trip.id}, rider_id = ${trip.rider_id},
              stop_no = coalesce((select max(stop_no) from orders where trip_id = ${trip.id}), 0) + x.n, updated_at = now()
            from unnest(${orderIds}::text[]) with ordinality as x(id, n) where o.id = x.id`;
}

export default route({
  async GET(req, res) {
    const sql = await db();
    const s = await requireSession(req, sql, ['owner', 'rider']);

    if (s.role === 'rider') {
      const today = istDate();
      const trips = await sql.query(
        `select ${TRIP_COLS} from trips t left join riders r on r.id = t.rider_id
         where t.rider_id = $1 and t.slot_date between $2::date - 1 and $2::date + 2
           and (t.status <> 'done' or t.done_at >= now() - interval '12 hours')
         order by (t.status = 'done'), t.slot_date, array_position($3::text[], t.slot), t.id`, [s.id, today, SLOT_IDS]);
      const orders = trips.length
        ? await sql.query(`select ${ORDER_COLS} from orders o where o.trip_id = any($1::int[]) order by o.stop_no`, [trips.map((t) => t.id)])
        : [];
      return send(res, 200, { trips: trips.map((t) => ({ ...t, orders: orders.filter((o) => o.trip_id === t.id) })) });
    }

    const p = query(req);
    const date = isDate(p.get('date')) ? p.get('date') : istDate();
    const slot = SLOT_IDS.includes(p.get('slot')) ? p.get('slot') : SLOT_IDS[0];
    const [orders, trips, riders, { caps, overridden }, counts, area] = await Promise.all([
      sql.query(`select ${ORDER_COLS} from orders o where o.slot_date = $1::date and o.slot = $2
                 and o.status in ('paid','out_for_delivery','delivered') order by o.pincode, o.street`, [date, slot]),
      sql.query(`select ${TRIP_COLS} from trips t left join riders r on r.id = t.rider_id
                 where t.slot_date = $1::date and t.slot = $2 order by t.id`, [date, slot]),
      sql`select id, name, phone from riders where active order by name`,
      capacities(sql, [date]),
      bookedCounts(sql, [date]),
      serviceArea(sql),
    ]);
    const slots = SLOTS.map((x) => {
      const k = `${date}|${x.id}`;
      const c = counts[k] || { paid: 0, held: 0 };
      return { id: x.id, label: x.label, capacity: caps[k], custom: overridden.has(k), booked: c.paid, held: c.held, closes_at: closesAt(date, x.id) };
    });
    send(res, 200, { date, slot, orders, trips, riders, slots, area, today: istDate(), max_date: addDays(istDate(), 2) });
  },

  async POST(req, res) {
    const sql = await db();
    await requireSession(req, sql, ['owner']);
    const b = await readJson(req);
    if (!isDate(b.date) || !SLOT_IDS.includes(b.slot)) throw fail(400, 'Pick a day and slot.');
    const orderIds = ids(b.order_ids);
    const [r] = await sql`select id from riders where id = ${Number(b.rider_id)} and active`;
    if (!r) throw fail(400, 'Choose a delivery rider for this trip.');
    const [t] = await sql`insert into trips (slot_date, slot, rider_id) values (${b.date}::date, ${b.slot}, ${r.id}) returning id`;
    try {
      await attach(sql, { id: t.id, rider_id: r.id, slot_date: b.date, slot: b.slot }, orderIds);
    } catch (err) {
      await sql`delete from trips where id = ${t.id}`;
      throw err;
    }
    send(res, 201, { id: t.id });
  },

  async PATCH(req, res) {
    const sql = await db();
    const s = await requireSession(req, sql, ['owner', 'rider']);
    const b = await readJson(req);
    const trip = await loadTrip(sql, b.id);
    const owner = s.role === 'owner';
    if (!owner && (trip.rider_id !== s.id || b.action !== 'dispatch')) throw fail(403, 'Not allowed.');
    const planned = () => { if (trip.status !== 'planned') throw fail(409, 'This trip has already left. Changes are only possible before dispatch.'); };

    switch (b.action) {
      case 'dispatch': {
        planned();
        const [{ n }] = await sql`select count(*)::int as n from orders where trip_id = ${trip.id} and status = 'paid'`;
        if (!n) throw fail(409, 'This trip has no orders to deliver.');
        await sql.transaction([
          sql`update trips set status = 'on_route', dispatched_at = now() where id = ${trip.id} and status = 'planned'`,
          sql`update orders set status = 'out_for_delivery', out_at = now(), updated_at = now() where trip_id = ${trip.id} and status = 'paid'`,
        ]);
        break;
      }
      case 'set_rider': {
        if (trip.status === 'done') throw fail(409, 'This trip is finished.');
        const [r] = await sql`select id from riders where id = ${Number(b.rider_id)} and active`;
        if (!r) throw fail(400, 'That delivery rider is not active.');
        await sql.transaction([
          sql`update trips set rider_id = ${r.id} where id = ${trip.id}`,
          sql`update orders set rider_id = ${r.id}, updated_at = now() where trip_id = ${trip.id}`,
        ]);
        break;
      }
      case 'add':
        planned();
        await attach(sql, trip, ids(b.order_ids));
        break;
      case 'remove':
        planned();
        await sql`update orders set trip_id = null, stop_no = null, rider_id = null, updated_at = now()
                  where id = ${String(b.order_id)} and trip_id = ${trip.id}`;
        await renumber(sql, trip.id);
        break;
      case 'move': {
        planned();
        const [o] = await sql`select stop_no from orders where id = ${String(b.order_id)} and trip_id = ${trip.id}`;
        if (!o) throw fail(404, 'Order not in this trip.');
        const to = o.stop_no + (Number(b.dir) < 0 ? -1 : 1);
        await sql.transaction([
          sql`update orders set stop_no = ${o.stop_no} where trip_id = ${trip.id} and stop_no = ${to}`,
          sql`update orders set stop_no = ${to} where id = ${String(b.order_id)} and trip_id = ${trip.id} and ${to} >= 1
                and ${to} <= (select count(*) from orders where trip_id = ${trip.id})`,
        ]);
        await renumber(sql, trip.id);
        break;
      }
      case 'delete':
        planned();
        await sql.transaction([
          sql`update orders set trip_id = null, stop_no = null, rider_id = null, updated_at = now() where trip_id = ${trip.id}`,
          sql`delete from trips where id = ${trip.id}`,
        ]);
        break;
      default:
        throw fail(400, 'Unknown action.');
    }
    send(res, 200, { ok: true });
  },
});
