// Neon Postgres over HTTP: no connection pool to manage in serverless functions.
import { neon } from '@neondatabase/serverless';
import { fail } from './_lib.js';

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

// Order lifecycle: pending (awaiting payment) → paid → out_for_delivery → delivered, or cancelled.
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
    sql`create table if not exists login_attempts (
      key       text primary key,
      fails     integer not null default 0,
      first_at  timestamptz not null default now()
    )`,
  ]);
}
