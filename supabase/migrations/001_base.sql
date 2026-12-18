-- 001 — the original Barber Pulse schema (formerly supabase/schema.sql).
-- Applied by lib/migrate.js; every statement is idempotent, so databases that
-- already ran the old schema.sql just record it as applied.
--
-- All access goes through the Vercel server using the database connection string,
-- so Row Level Security is switched ON with no policies: the public anon key and
-- the auto-generated REST API can read nothing.

create table if not exists shops (
  id          bigserial primary key,
  name        text not null,
  address     text,
  lat         double precision,
  lng         double precision,
  place_id    text,
  source      text not null default 'manual',
  created_at  timestamptz not null default now()
);
create unique index if not exists shops_place_id_key on shops (place_id) where place_id is not null;

create table if not exists users (
  id             bigserial primary key,
  role           text not null default 'barber' check (role in ('barber','admin')),
  name           text not null,
  email          text not null,
  phone          text,
  instagram      text,
  password_hash  text not null,
  shop_id        bigint references shops(id) on delete set null,
  onboarded      boolean not null default false,
  created_at     timestamptz not null default now()
);
create unique index if not exists users_email_key on users (lower(email));

create table if not exists shoots (
  id             bigserial primary key,
  barber_id      bigint not null references users(id) on delete cascade,
  shop_id        bigint references shops(id) on delete set null,
  package_key    text not null,
  package_name   text not null,
  addons         jsonb not null default '[]',
  price_cents    integer not null default 0 check (price_cents >= 0),
  status         text not null default 'requested'
                 check (status in ('requested','scheduled','completed','delivered','cancelled')),
  scheduled_at   timestamptz,
  completed_at   timestamptz,
  notes          text,
  admin_notes    text,
  drive_link     text,
  preview_count  integer not null default 3 check (preview_count >= 0),
  created_by     text not null default 'barber',
  created_at     timestamptz not null default now()
);
create index if not exists shoots_barber_idx on shoots (barber_id);
create index if not exists shoots_sched_idx on shoots (scheduled_at);

create table if not exists payments (
  id            bigserial primary key,
  shoot_id      bigint not null references shoots(id) on delete cascade,
  amount_cents  integer not null,
  method        text not null default 'cash',
  reference     text unique,          -- Stripe checkout session id, prevents double-recording
  note          text,
  paid_at       timestamptz not null default now()
);
create index if not exists payments_paid_idx on payments (paid_at);
create index if not exists payments_shoot_idx on payments (shoot_id);

create table if not exists photos (
  id             bigserial primary key,
  shoot_id       bigint not null references shoots(id) on delete cascade,
  storage_path   text not null,
  original_name  text,
  is_preview     boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists photos_shoot_idx on photos (shoot_id);

alter table shops    enable row level security;
alter table users    enable row level security;
alter table shoots   enable row level security;
alter table payments enable row level security;
alter table photos   enable row level security;

-- ---------- Business Card Index ----------
create table if not exists card_designs (
  id           bigserial primary key,
  name         text not null,
  style        text,                          -- e.g. Minimal, Bold, Luxury (used for filters)
  description  text,
  price_cents  integer check (price_cents is null or price_cents >= 0),  -- optional "from" price
  front_path   text,
  back_path    text,
  active       boolean not null default true,
  sort         integer not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists promo_codes (
  id          bigserial primary key,
  code        text not null,
  kind        text not null default 'percent' check (kind in ('percent','amount')),
  value       integer not null check (value > 0),     -- percent (1-100) or cents off
  applies_to  text not null default 'all' check (applies_to in ('all','cards','shoots')),
  active      boolean not null default true,
  max_uses    integer check (max_uses is null or max_uses > 0),
  uses        integer not null default 0,
  expires_at  timestamptz,
  note        text,
  created_at  timestamptz not null default now()
);
create unique index if not exists promo_codes_code_key on promo_codes (upper(code));

create table if not exists card_orders (
  id             bigserial primary key,
  design_id      bigint references card_designs(id) on delete set null,
  design_name    text,
  user_id        bigint references users(id) on delete set null,
  name           text not null,
  email          text not null,
  phone          text,
  business_name  text,
  quantity       integer not null default 250,
  details        text,
  promo_code     text,
  promo_label    text,
  status         text not null default 'new' check (status in ('new','in_progress','done','cancelled')),
  created_at     timestamptz not null default now()
);
create index if not exists card_orders_created_idx on card_orders (created_at desc);

-- promo codes on shoot bookings
alter table shoots add column if not exists promo_code text;
alter table shoots add column if not exists discount_cents integer not null default 0;

alter table card_designs enable row level security;
alter table promo_codes  enable row level security;
alter table card_orders  enable row level security;

-- Card Studio: orders made in the live card builder carry their preview + photo
alter table card_orders add column if not exists studio jsonb;
alter table card_orders add column if not exists preview_path text;
alter table card_orders add column if not exists photo_path text;
