// Neon Postgres over HTTP: no connection pool to manage in serverless functions.
import { neon } from '@neondatabase/serverless';
import { fail } from './_lib.js';
import { seedStatements } from './_catalog.js';

let sql;
let ready;

// Returns the sql tag once the schema exists. Tables are created on first use, so a fresh
// database needs no manual setup step.
export function db() {
  if (!process.env.DATABASE_URL) throw fail(500, 'The orders database is not configured.');
  sql ??= neon(process.env.DATABASE_URL);
  ready ??= migrate(sql).catch((err) => { ready = null; throw err; });
  return ready.then(() => sql);
}

// Order lifecycle: pending (awaiting payment) → paid ("confirmed") → out_for_delivery ("on route") → delivered,
// or cancelled. Trips: planned → on_route (dispatched) → done (every stop delivered).
export const STATUSES = ['pending', 'paid', 'out_for_delivery', 'delivered', 'cancelled'];

async function migrate(sql) {
  await sql.transaction([
    sql`create table if not exists riders (
      id          serial primary key,
      name        text not null,
      phone       text not null unique,
      pass_hash   text not null,
      active      boolean not null default true,
      created_at  timestamptz not null default now()
    )`,
    sql`create table if not exists orders (
      id             text primary key,
      created_at     timestamptz not null default now(),
      updated_at     timestamptz not null default now(),
      status         text not null default 'pending',
      customer_name  text not null,
      phone          text not null,
      house          text not null,
      street         text not null,
      landmark       text not null default '',
      pincode        text not null,
      lat            double precision not null,
      lng            double precision not null,
      loc_accuracy   real,
      delivery_note  text not null default '',
      items          jsonb not null,
      amount         integer not null,
      cf_payment_id  text,
      payment_method text,
      paid_at        timestamptz,
      rider_id       integer references riders(id) on delete set null,
      out_at         timestamptz,
      delivered_at   timestamptz,
      cancelled_at   timestamptz
    )`,
    sql`create index if not exists orders_created_idx on orders (created_at desc)`,
    sql`create index if not exists orders_status_idx on orders (status)`,
    sql`create index if not exists orders_rider_idx on orders (rider_id) where rider_id is not null`,
    sql`create table if not exists trips (
      id            serial primary key,
      slot_date     date not null,
      slot          text not null,
      rider_id      integer references riders(id) on delete set null,
      status        text not null default 'planned',
      created_at    timestamptz not null default now(),
      dispatched_at timestamptz,
      done_at       timestamptz
    )`,
    sql`create index if not exists trips_slot_idx on trips (slot_date, slot)`,
    sql`alter table orders add column if not exists slot_date date`,
    sql`alter table orders add column if not exists slot text`,
    sql`alter table orders add column if not exists trip_id integer references trips(id) on delete set null`,
    sql`alter table orders add column if not exists stop_no integer`,
    sql`alter table orders add column if not exists track_token text`,
    sql`create index if not exists orders_slot_idx on orders (slot_date, slot)`,
    sql`alter table orders add column if not exists subtotal integer`,
    sql`alter table orders add column if not exists discount integer not null default 0`,
    sql`alter table orders add column if not exists delivery_fee integer not null default 0`,
    sql`create index if not exists orders_phone_idx on orders (phone)`,
    sql`create unique index if not exists orders_track_idx on orders (track_token)`,
    sql`create table if not exists settings (key text primary key, value jsonb not null)`,
    sql`create table if not exists slot_caps (
      slot_date date not null,
      slot      text not null,
      capacity  integer not null,
      primary key (slot_date, slot)
    )`,
    // Delivery hubs: zone is a GeoJSON MultiPolygon ([lng, lat] order), bbox [minLng, minLat, maxLng, maxLat].
    sql`create table if not exists hubs (
      id          serial primary key,
      name        text not null,
      city        text not null default '',
      city_id     text not null default '',
      state       text not null default '',
      kml_id      text not null,
      zone        jsonb not null,
      bbox        jsonb,
      active      boolean not null default true,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    )`,
    sql`alter table orders add column if not exists hub_id integer references hubs(id) on delete set null`,
    sql`create table if not exists login_attempts (
      key       text primary key,
      fails     integer not null default 0,
      first_at  timestamptz not null default now()
    )`,
    // Catalogue, edited in /admin → Products. packs: [{ id, label, price }] (a combo has one, id 'combo');
    // items (combos only): [{ product, pack }]. Deleting only sets `deleted`, so old orders still make sense.
    sql`create table if not exists products (
      id          text primary key,
      kind        text not null default 'cut',
      name        text not null,
      description text not null default '',
      badge       text not null default '',
      packs       jsonb not null,
      items       jsonb not null default '[]',
      image       text not null default '',
      image_alt   text not null default '',
      sort        integer not null default 0,
      active      boolean not null default true,
      sold_out    boolean not null default false,
      deleted     boolean not null default false,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    )`,
    // Photos uploaded in the admin (base64, already resized in the browser), served by /api/catalog?img=<id>
    sql`create table if not exists product_images (
      id          serial primary key,
      mime        text not null,
      data        text not null,
      created_at  timestamptz not null default now()
    )`,
    ...seedStatements(sql),
  ]);
}
