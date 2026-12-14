// /api/orders for the staff panel (owner and riders).
//   GET   owner: ?view=active|unpaid|delivered|cancelled|all &from=YYYY-MM-DD &to=YYYY-MM-DD &q=search
//               → { orders, stats, daily, riders }
//         rider: → { orders } (their open orders + what they delivered today)
//   PATCH { id, status? , rider_id? , action?: "recheck" } → { order }
import { route, fail, send, readJson, query, text } from './_lib.js';
import { db } from './_db.js';
import { requireSession } from './_auth.js';
import { syncPayment, refreshTrip } from './_orders.js';

const IST = `'Asia/Kolkata'`;
const TODAY = `(date_trunc('day', now() at time zone ${IST}) at time zone ${IST})`;
const MONTH = `(date_trunc('month', now() at time zone ${IST}) at time zone ${IST})`;

const COLUMNS = `o.id, o.created_at, o.updated_at, o.status, o.customer_name, o.phone, o.house, o.street, o.landmark,
  o.pincode, o.lat, o.lng, o.loc_accuracy, o.delivery_note, o.items, o.amount, o.payment_method, o.paid_at,
  o.out_at, o.delivered_at, o.cancelled_at, o.rider_id, r.name as rider_name, r.phone as rider_phone,
  to_char(o.slot_date, 'YYYY-MM-DD') as slot_date, o.slot, o.trip_id, o.stop_no, o.track_token,
  o.subtotal, o.discount, o.delivery_fee`;

const VIEWS = {
  active: `o.status in ('paid','out_for_delivery')`,
  unpaid: `o.status = 'pending'`,
  delivered: `o.status = 'delivered'`,
  cancelled: `o.status = 'cancelled'`,
  all: `true`,
};

// Which status changes each role may make.
const MOVES = {
  owner: {
    pending: ['cancelled'],
    paid: ['out_for_delivery', 'cancelled'],
    out_for_delivery: ['delivered', 'paid', 'cancelled'],
    delivered: ['out_for_delivery'],
    cancelled: ['paid'],
  },
  // Riders start a whole trip at once (api/trips.js "dispatch"), then deliver stop by stop.
  rider: {
    out_for_delivery: ['delivered'],
  },
};

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

export default route({
  async GET(req, res) {
    const sql = await db();
    const s = await requireSession(req, sql, ['owner', 'rider']);

    if (s.role === 'rider') {
      const orders = await sql.query(
        `select ${COLUMNS} from orders o left join riders r on r.id = o.rider_id
         where o.rider_id = $1 and (o.status in ('paid','out_for_delivery') or (o.status = 'delivered' and o.delivered_at >= ${TODAY}))
         order by (o.status = 'delivered'), o.paid_at`, [s.id]);
      return send(res, 200, { orders });
    }

    const p = query(req);
    const where = [VIEWS[p.get('view')] || VIEWS.active];
    const params = [];
    if (isDate(p.get('from'))) { params.push(p.get('from')); where.push(`o.created_at >= ($${params.length}::date::timestamp at time zone ${IST})`); }
    if (isDate(p.get('to'))) { params.push(p.get('to')); where.push(`o.created_at < (($${params.length}::date + 1)::timestamp at time zone ${IST})`); }
    const q = text(p.get('q'), 60);
    if (q) {
      params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
      const n = params.length;
      where.push(`(o.id ilike $${n} or o.customer_name ilike $${n} or o.phone ilike $${n} or o.street ilike $${n} or o.pincode ilike $${n})`);
    }

    const [orders, [stats], daily, riders] = await Promise.all([
      sql.query(`select ${COLUMNS} from orders o left join riders r on r.id = o.rider_id
                 where ${where.join(' and ')} order by o.created_at desc limit 300`, params),
      sql.query(`select
          count(*) filter (where paid_at >= ${TODAY})::int                                   as orders_today,
          coalesce(sum(amount) filter (where paid_at >= ${TODAY}), 0)::int                    as revenue_today,
          count(*) filter (where status = 'paid')::int                                        as to_dispatch,
          count(*) filter (where status = 'out_for_delivery')::int                            as out_now,
          count(*) filter (where paid_at >= ${MONTH})::int                                    as orders_month,
          coalesce(sum(amount) filter (where paid_at >= ${MONTH}), 0)::int                    as revenue_month,
          count(distinct phone) filter (where paid_at >= ${MONTH})::int                       as customers_month
        from orders where status <> 'pending' and status <> 'cancelled'`),
      sql.query(`select to_char(d, 'YYYY-MM-DD') as day, count(o.id)::int as orders, coalesce(sum(o.amount), 0)::int as revenue
        from generate_series((now() at time zone ${IST})::date - 13, (now() at time zone ${IST})::date, interval '1 day') d
        left join orders o on o.status in ('paid','out_for_delivery','delivered')
                          and (o.paid_at at time zone ${IST})::date = d::date
        group by d order by d`),
      sql`select id, name, phone from riders where active order by name`,
    ]);
    send(res, 200, { orders, stats, daily, riders });
  },

  async PATCH(req, res) {
    const sql = await db();
    const s = await requireSession(req, sql, ['owner', 'rider']);
    const b = await readJson(req);
    if (typeof b.id !== 'string' || !b.id) throw fail(400, 'Missing order id.');

    const [o] = await sql`select id, status, rider_id, paid_at, trip_id from orders where id = ${b.id}`;
    if (!o || (s.role === 'rider' && o.rider_id !== s.id)) throw fail(404, 'Order not found.');

    if (b.action === 'recheck') {
      if (s.role !== 'owner') throw fail(403, 'Not allowed.');
      await syncPayment(sql, o.id);
    }

    if (b.rider_id !== undefined) {
      if (s.role !== 'owner') throw fail(403, 'Not allowed.');
      const riderId = b.rider_id === null || b.rider_id === '' ? null : Number(b.rider_id);
      if (riderId !== null) {
        const [r] = await sql`select id from riders where id = ${riderId} and active`;
        if (!r) throw fail(400, 'That delivery rider is not active.');
      }
      await sql`update orders set rider_id = ${riderId}, updated_at = now() where id = ${o.id}`;
    }

    if (b.status !== undefined && b.status !== o.status) {
      const allowed = MOVES[s.role][o.status] || [];
      if (!allowed.includes(b.status)) throw fail(400, `Can't change an order from ${o.status.replace(/_/g, ' ')} to ${String(b.status).replace(/_/g, ' ')}.`);
      if (b.status === 'paid' && !o.paid_at) throw fail(400, 'This order was never paid.');
      await sql`update orders set status = ${b.status}, updated_at = now(),
                  out_at       = case when ${b.status}::text = 'out_for_delivery' then coalesce(out_at, now()) when ${b.status}::text = 'paid' then null else out_at end,
                  delivered_at = case when ${b.status}::text = 'delivered' then now() else null end,
                  cancelled_at = case when ${b.status}::text = 'cancelled' then now() else null end
                where id = ${o.id} and status = ${o.status}`;
      await refreshTrip(sql, o.trip_id);
    }

    const [order] = await sql.query(`select ${COLUMNS} from orders o left join riders r on r.id = o.rider_id where o.id = $1`, [o.id]);
    send(res, 200, { order });
  },
});
