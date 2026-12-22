// Pre-order delivery slots. All times are IST.
export const SLOTS = [
  { id: 'morning', label: '7 – 10 AM', start: 7 },
  { id: 'midday',  label: '12 – 4 PM', start: 12 },
  { id: 'evening', label: '5 – 8 PM',  start: 17 },
];
export const SLOT_IDS = SLOTS.map((s) => s.id);
export const slotLabel = (id) => SLOTS.find((s) => s.id === id)?.label || id;

export const DAYS_AHEAD = 3;      // today + 2 more days
export const CUTOFF_HOURS = 1;    // a slot stops taking orders this long before it starts (kitchen prep time)
export const HOLD_MINUTES = 20;   // an unpaid checkout holds its place this long (= Cashfree order expiry)
export const DEFAULT_CAPACITY = 30;

const istFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
export const istDate = (d = new Date()) => istFmt.format(d); // YYYY-MM-DD

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export const bookableDates = () => Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(istDate(), i));

export function slotStart(date, slot) {
  const s = SLOTS.find((x) => x.id === slot);
  return new Date(`${date}T${String(s.start).padStart(2, '0')}:00:00+05:30`);
}
export const closesAt = (date, slot) => new Date(slotStart(date, slot).getTime() - CUTOFF_HOURS * 3600e3);

const key = (date, slot) => `${date}|${slot}`;

// { 'YYYY-MM-DD|morning': 30, ... }: per-day override, else the owner's default, else 30. 0 = closed.
export async function capacities(sql, dates) {
  const [row] = await sql`select value from settings where key = 'slot_capacity'`;
  const defaults = { ...Object.fromEntries(SLOT_IDS.map((id) => [id, DEFAULT_CAPACITY])), ...(row?.value || {}) };
  const overrides = await sql`select to_char(slot_date, 'YYYY-MM-DD') as d, slot, capacity from slot_caps where slot_date = any(${dates}::date[])`;
  const out = {};
  for (const d of dates) for (const id of SLOT_IDS) out[key(d, id)] = defaults[id];
  for (const o of overrides) out[key(o.d, o.slot)] = o.capacity;
  return { caps: out, defaults, overridden: new Set(overrides.map((o) => key(o.d, o.slot))) };
}

// Places taken: paid orders plus checkouts still inside their payment window.
export async function bookedCounts(sql, dates) {
  const rows = await sql`select to_char(slot_date, 'YYYY-MM-DD') as d, slot,
      count(*) filter (where status in ('paid','out_for_delivery','delivered'))::int as paid,
      count(*) filter (where status = 'pending' and created_at > now() - make_interval(mins => ${HOLD_MINUTES}))::int as held
    from orders where slot_date = any(${dates}::date[]) group by 1, 2`;
  return Object.fromEntries(rows.map((r) => [key(r.d, r.slot), r]));
}

// What the customer sees in checkout.
export async function availability(sql) {
  const dates = bookableDates();
  const [{ caps }, counts] = await Promise.all([capacities(sql, dates), bookedCounts(sql, dates)]);
  const now = Date.now();
  return dates.map((date) => ({
    date,
    slots: SLOTS.map((s) => {
      const cap = caps[key(date, s.id)];
      const c = counts[key(date, s.id)] || { paid: 0, held: 0 };
      const used = c.paid + c.held;
      const state = cap <= 0 ? 'closed' : now >= closesAt(date, s.id).getTime() ? 'past' : used >= cap ? 'full' : 'open';
      return { id: s.id, label: s.label, state, left: state === 'open' ? cap - used : 0, closes_at: closesAt(date, s.id).toISOString() };
    }),
  }));
}
