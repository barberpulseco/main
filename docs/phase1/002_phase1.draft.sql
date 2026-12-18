-- =====================================================================
-- Barber Pulse — Phase 1 schema (DRAFT, NOT APPLIED)
--
-- Proposal for review. It is not run by the app or by `npm run db:migrate`.
-- Once approved it becomes supabase/migrations/002_phase1.sql, applied after
-- 001 (today's supabase/schema.sql), by a migration runner that records each
-- file in schema_migrations so nothing is re-run on cold start.
--
-- Conventions
--   * money: integer cents + a currency column ('cad' | 'usd'); never floats
--   * rates: basis points (bps): 3000 = 30.00 %, 500 = 5.00 %
--   * timestamps: timestamptz; ids: bigserial (matches existing tables)
--   * RLS on, no policies: only the server (connection string) reads data
-- =====================================================================

create table if not exists schema_migrations (
  version     text primary key,
  applied_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 1. Users, roles, email verification, password reset
-- ---------------------------------------------------------------------
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('barber','braider','shop_owner','client','admin'));
alter table users add column if not exists email_verified_at timestamptz;
alter table users add column if not exists last_login_at     timestamptz;
alter table users add column if not exists disabled_at       timestamptz;

-- One-time tokens. Only a SHA-256 of the token is stored; the raw token is
-- only ever in the email link.
create table if not exists auth_tokens (
  id          bigserial primary key,
  user_id     bigint not null references users(id) on delete cascade,
  kind        text not null check (kind in ('verify_email','reset_password')),
  token_hash  text not null unique,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists auth_tokens_user_idx on auth_tokens (user_id, kind);

-- Shops get an owner (role shop_owner) so the override can fall back to them.
alter table shops add column if not exists owner_id bigint references users(id) on delete set null;
alter table shops add column if not exists city     text;

-- ---------------------------------------------------------------------
-- 2. Public profile + card-back fields (one row per barber/braider)
-- ---------------------------------------------------------------------
create table if not exists profiles (
  user_id            bigint primary key references users(id) on delete cascade,
  handle             text not null,                -- barberpulse.co/{handle}, stored lower-case
  handle_locked_at   timestamptz,                  -- set on the one allowed change; null = may still change once
  kind               text not null default 'barber' check (kind in ('barber','braider')),  -- picks orange vs berry theme
  display_name       text not null,
  instagram          text,                         -- without the @
  shop_id            bigint references shops(id) on delete set null,
  shop_name          text,                         -- free text fallback / override for the card
  city               text,
  started_year       smallint check (started_year between 1950 and 2100),  -- years cutting = current year − this
  specialties        text[] not null default '{}', -- e.g. {fades,tapers,beard work}; max 6 enforced in app
  bio                text check (char_length(bio) <= 180),  -- sized to fit the card back; final limit set by the layout
  booking_url        text,                         -- theCut / Square / Booksy / other; opened by the Book button
  booking_provider   text,                         -- detected from the URL, for display + analytics
  social_links       jsonb not null default '[]',  -- [{type:'tiktok', url:'…'}], max 3
  fun_stats          jsonb not null default '{}',  -- {signature_cut, cuts_per_week, hometown, …}
  front_photo_id     bigint references photos(id) on delete set null,
  photo_crop         jsonb,                        -- {x,y,w,h} as 0..1 fractions of the photo, source:'face'|'manual'
  status             text not null default 'draft' check (status in ('draft','published','hidden')),
  approved_at        timestamptz,                  -- admin approval before the profile is public
  featured_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint profiles_handle_format check (handle ~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'),
  constraint profiles_social_max3 check (jsonb_typeof(social_links) = 'array' and jsonb_array_length(social_links) <= 3)
);
create unique index if not exists profiles_handle_key on profiles (handle);

-- Old handles keep redirecting, so a QR code printed before the one allowed
-- change never breaks. A handle in here can't be taken by someone else.
create table if not exists handle_redirects (
  handle      text primary key,
  user_id     bigint not null references users(id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- Blocked handles (routes, brand words). Seeded with app routes; admin can add.
create table if not exists reserved_handles (
  handle  text primary key,
  reason  text
);
insert into reserved_handles (handle, reason) values
  ('api','route'),('admin','route'),('portal','route'),('login','route'),('logout','route'),('signup','route'),
  ('cards','route'),('studio','route'),('dashboard','route'),('r','route'),('c','route'),('img','route'),
  ('css','route'),('js','route'),('settings','route'),('verify','route'),('reset','route'),('orders','route'),
  ('checkout','route'),('help','route'),('about','route'),('terms','route'),('privacy','route'),('404','route'),
  ('barberpulse','brand'),('thebarberpulse','brand'),('barberoftheblock','brand'),('braideroftheblock','brand'),
  ('pulse','brand'),('support','brand'),('official','brand')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 3. Pulse badges (Featured, Barber of the Block winner, …)
-- ---------------------------------------------------------------------
create table if not exists badges (
  id          bigserial primary key,
  key         text not null unique,       -- 'featured', 'botb_winner', 'brotb_winner', 'cover_story'
  name        text not null,
  description text,
  icon_path   text,
  sort        integer not null default 0
);

create table if not exists profile_badges (
  id          bigserial primary key,
  user_id     bigint not null references users(id) on delete cascade,
  badge_id    bigint not null references badges(id) on delete cascade,
  period      text not null default '',   -- e.g. '2026-11' for a monthly Block winner
  note        text,                       -- e.g. '1st place'
  awarded_by  bigint references users(id) on delete set null,
  awarded_at  timestamptz not null default now(),
  unique (user_id, badge_id, period)
);

-- ---------------------------------------------------------------------
-- 4. Cards: a frozen snapshot of the card at order time
--    The profile keeps changing; the card printed for an order must not.
-- ---------------------------------------------------------------------
create table if not exists cards (
  id              bigserial primary key,
  user_id         bigint not null references users(id) on delete cascade,
  edition         text not null default 'standard' check (edition in ('standard','botb','brotb')),  -- Block cards = an edition, same system
  theme           text not null check (theme in ('barber','braider')),  -- orange #E8571E | berry #A3245E on blush #F5E8E8
  edition_label   text,                 -- e.g. 'Barber of the Block · Nov 2026'
  snapshot        jsonb not null,       -- every card-back field + profile URL as printed
  photo_path      text,                 -- storage path of the chosen shoot photo (copied, not referenced)
  photo_crop      jsonb,                -- crop used for this card
  print_file_path text,                 -- generated PDF (front + back), set by the generator
  print_file_sha256 text,
  created_at      timestamptz not null default now()
);
create index if not exists cards_user_idx on cards (user_id);

-- ---------------------------------------------------------------------
-- 5. Card packs (admin-configurable sizes, prices and costs)
-- ---------------------------------------------------------------------
create table if not exists card_packs (
  id                bigserial primary key,
  name              text not null,                 -- '250 cards'
  quantity          integer not null check (quantity > 0),
  currency          text not null default 'cad' check (currency in ('cad','usd')),
  price_cents       integer not null check (price_cents >= 0),
  print_cost_cents  integer not null default 0 check (print_cost_cents >= 0),   -- our cost; drives commissionable amount
  shipping_cents    integer not null default 0 check (shipping_cents >= 0),     -- charged to the buyer
  active            boolean not null default true,
  sort              integer not null default 0,
  created_at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 6. Affiliates (every barber / braider / shop owner may opt in, free)
-- ---------------------------------------------------------------------
create table if not exists affiliates (
  user_id               bigint primary key references users(id) on delete cascade,
  code                  text not null,              -- promo code AND barberpulse.co/r/{code}
  referred_by_user_id   bigint references affiliates(user_id) on delete set null,  -- who recruited them (for override only)
  joined_at             timestamptz not null default now(),
  override_until        timestamptz not null,       -- joined_at + override_months, fixed at join time
  status                text not null default 'active' check (status in ('active','suspended')),
  stripe_account_id     text unique,                -- Stripe Connect Express account
  payouts_enabled       boolean not null default false,  -- mirrors account.updated webhook
  created_at            timestamptz not null default now(),
  constraint affiliates_no_self_referral check (referred_by_user_id is null or referred_by_user_id <> user_id)
);
create unique index if not exists affiliates_code_key on affiliates (upper(code));

-- Clicks on barberpulse.co/r/{code}. The cookie holds the click id.
create table if not exists referral_clicks (
  id                  bigserial primary key,
  affiliate_user_id   bigint not null references affiliates(user_id) on delete cascade,
  visitor_id          text not null,               -- random id from a first-party cookie, not personal data
  landing_path        text,
  referrer            text,
  created_at          timestamptz not null default now()
);
create index if not exists referral_clicks_aff_idx on referral_clicks (affiliate_user_id, created_at);

-- House promo codes (existing table) can be tied to an affiliate too.
alter table promo_codes add column if not exists affiliate_user_id bigint references affiliates(user_id) on delete set null;

-- ---------------------------------------------------------------------
-- 7. Commission rules — versioned so every commission row can cite the
--    exact numbers it was calculated with. "Current" = newest effective row.
-- ---------------------------------------------------------------------
create table if not exists commission_rules (
  id                       bigserial primary key,
  product_type             text not null default 'card_pack' check (product_type in ('card_pack','booking')),
  direct_rate_bps          integer not null default 3000 check (direct_rate_bps between 0 and 10000),
  override_rate_bps        integer not null default 500  check (override_rate_bps between 0 and 10000),
  override_months          integer not null default 12   check (override_months >= 0),
  referred_discount_bps    integer not null default 1500 check (referred_discount_bps between 0 and 10000),
  cookie_days              integer not null default 30   check (cookie_days >= 0),
  hold_days                integer not null default 30   check (hold_days >= 0),
  effective_from           timestamptz not null default now(),
  created_by               bigint references users(id) on delete set null,
  note                     text,
  created_at               timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 8. Orders (card packs now; bookings in Phase 3 use the same table)
-- ---------------------------------------------------------------------
create table if not exists orders (
  id                        bigserial primary key,
  product_type              text not null default 'card_pack' check (product_type in ('card_pack','booking')),
  buyer_user_id             bigint references users(id) on delete set null,
  buyer_email               text not null,
  status                    text not null default 'pending'
                            check (status in ('pending','paid','printing','shipped','cancelled','refunded')),
  currency                  text not null default 'cad' check (currency in ('cad','usd')),

  -- the money, all in cents, frozen at payment time (auditable)
  subtotal_cents            integer not null default 0 check (subtotal_cents >= 0),  -- items before discounts
  discount_cents            integer not null default 0 check (discount_cents >= 0),  -- promo + referred-buyer discount
  shipping_cents            integer not null default 0 check (shipping_cents >= 0),
  tax_cents                 integer not null default 0 check (tax_cents >= 0),
  total_cents               integer not null default 0 check (total_cents >= 0),     -- what Stripe charged
  print_cost_cents          integer not null default 0 check (print_cost_cents >= 0),
  commissionable_cents      integer not null default 0 check (commissionable_cents >= 0),
  refunded_cents            integer not null default 0 check (refunded_cents >= 0),

  promo_code_id             bigint references promo_codes(id) on delete set null,
  promo_code_text           text,

  -- attribution (decided once, at checkout creation; last touch wins)
  attributed_affiliate_id   bigint references affiliates(user_id) on delete set null,
  attribution_source        text check (attribution_source in ('promo_code','cookie')),
  referral_click_id         bigint references referral_clicks(id) on delete set null,
  attribution_blocked       text,                     -- e.g. 'self_referral' — kept for the audit trail

  stripe_checkout_session_id text unique,
  stripe_payment_intent_id   text unique,
  shipping_address          jsonb,                    -- from Stripe Checkout
  tracking_number           text,
  tracking_url              text,

  paid_at                   timestamptz,
  printing_at               timestamptz,
  shipped_at                timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  constraint orders_math check (total_cents = subtotal_cents - discount_cents + shipping_cents + tax_cents),
  constraint orders_no_self_referral check (attributed_affiliate_id is null or buyer_user_id is null or attributed_affiliate_id <> buyer_user_id)
);
create index if not exists orders_buyer_idx    on orders (buyer_user_id);
create index if not exists orders_aff_idx      on orders (attributed_affiliate_id);
create index if not exists orders_status_idx   on orders (status, created_at desc);

create table if not exists order_items (
  id                bigserial primary key,
  order_id          bigint not null references orders(id) on delete cascade,
  card_pack_id      bigint references card_packs(id) on delete set null,
  card_id           bigint references cards(id) on delete set null,   -- the frozen card design to print
  description       text not null,
  quantity          integer not null default 1 check (quantity > 0),
  unit_price_cents  integer not null check (unit_price_cents >= 0),
  print_cost_cents  integer not null default 0 check (print_cost_cents >= 0)
);
create index if not exists order_items_order_idx on order_items (order_id);

-- ---------------------------------------------------------------------
-- 9. Commissions — an append-only ledger
--    level 1 = direct (selling affiliate), level 2 = override. Never deeper.
--    Refunds: pending rows → 'reversed'; already-paid rows get a negative
--    'clawback' row that is netted against the next payout.
-- ---------------------------------------------------------------------
create table if not exists payout_batches (
  id            bigserial primary key,
  status        text not null default 'draft' check (status in ('draft','approved','processing','completed','failed')),
  currency      text not null default 'cad' check (currency in ('cad','usd')),
  total_cents   integer not null default 0,
  created_by    bigint references users(id) on delete set null,
  approved_by   bigint references users(id) on delete set null,
  approved_at   timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists payouts (
  id                  bigserial primary key,
  batch_id            bigint not null references payout_batches(id) on delete restrict,
  affiliate_user_id   bigint not null references affiliates(user_id) on delete restrict,
  currency            text not null default 'cad' check (currency in ('cad','usd')),
  amount_cents        integer not null check (amount_cents > 0),
  status              text not null default 'pending' check (status in ('pending','paid','failed')),
  stripe_transfer_id  text unique,
  failure_reason      text,
  paid_at             timestamptz,
  created_at          timestamptz not null default now(),
  unique (batch_id, affiliate_user_id)
);

create table if not exists commissions (
  id                    bigserial primary key,
  order_id              bigint not null references orders(id) on delete restrict,
  kind                  text not null default 'earned' check (kind in ('earned','clawback','adjustment')),
  level                 smallint not null check (level in (1,2)),     -- hard two-level cap
  beneficiary_user_id   bigint not null references affiliates(user_id) on delete restrict,
  selling_affiliate_id  bigint not null references affiliates(user_id) on delete restrict,  -- level-1 earner on this order
  override_basis        text check (override_basis in ('referrer','shop_owner')),  -- level 2 only: why they earn
  product_type          text not null default 'card_pack' check (product_type in ('card_pack','booking')),
  rule_id               bigint not null references commission_rules(id),
  rate_bps              integer not null check (rate_bps between 0 and 10000),
  base_cents            integer not null,       -- commissionable amount used (negative for clawbacks)
  amount_cents          integer not null,       -- = round(base_cents * rate_bps / 10000); negative for clawbacks
  currency              text not null default 'cad' check (currency in ('cad','usd')),
  status                text not null default 'pending'
                        check (status in ('pending','payable','paid','reversed','void')),
  payable_at            timestamptz,            -- paid_at + hold_days
  payout_id             bigint references payouts(id) on delete set null,
  reverses_id           bigint references commissions(id) on delete restrict,  -- clawback/adjustment → the row it corrects
  reason                text,                   -- human-readable 'why', shown in admin
  created_by            bigint references users(id) on delete set null,      -- set for manual adjustments
  created_at            timestamptz not null default now(),
  constraint commissions_level2_basis check ((level = 1) = (override_basis is null)),
  constraint commissions_level1_is_seller check (level = 2 or beneficiary_user_id = selling_affiliate_id),
  constraint commissions_l2_not_seller check (level = 1 or beneficiary_user_id <> selling_affiliate_id)
);
-- at most one earned row per order per level
create unique index if not exists commissions_earned_once on commissions (order_id, level) where kind = 'earned';
create index if not exists commissions_benef_idx on commissions (beneficiary_user_id, status);
create index if not exists commissions_payable_idx on commissions (status, payable_at);

-- ---------------------------------------------------------------------
-- 10. Stripe webhook idempotency
-- ---------------------------------------------------------------------
create table if not exists stripe_events (
  id            text primary key,          -- Stripe event id (evt_…); insert-or-skip makes handlers idempotent
  type          text not null,
  received_at   timestamptz not null default now(),
  processed_at  timestamptz,
  error         text
);

-- ---------------------------------------------------------------------
-- 11. Analytics (profile views, QR scans, Book clicks)
-- ---------------------------------------------------------------------
create table if not exists analytics_events (
  id               bigserial primary key,
  profile_user_id  bigint not null references users(id) on delete cascade,
  type             text not null check (type in ('profile_view','qr_scan','book_click','social_click')),
  src              text,              -- 'card' for ?src=card, else 'direct' / 'instagram' / …
  visitor_id       text,              -- first-party random cookie, for unique counts
  referrer_host    text,
  is_bot           boolean not null default false,
  created_at       timestamptz not null default now()
);
create index if not exists analytics_profile_time_idx on analytics_events (profile_user_id, created_at);
-- weekly dashboard = group by date_trunc('week', created_at), type. A rollup
-- table can be added later if volume demands it.

-- ---------------------------------------------------------------------
-- 12. Admin audit log (manual adjust / void, badge awards, approvals, rate changes)
-- ---------------------------------------------------------------------
create table if not exists audit_log (
  id            bigserial primary key,
  actor_user_id bigint references users(id) on delete set null,
  action        text not null,         -- 'commission.void', 'commission.adjust', 'rules.update', 'badge.award', …
  entity_type   text not null,
  entity_id     text,
  before        jsonb,
  after         jsonb,
  reason        text,
  created_at    timestamptz not null default now()
);
create index if not exists audit_log_entity_idx on audit_log (entity_type, entity_id);

-- ---------------------------------------------------------------------
-- Row Level Security: on, no policies (same model as today)
-- ---------------------------------------------------------------------
alter table schema_migrations  enable row level security;
alter table auth_tokens        enable row level security;
alter table profiles           enable row level security;
alter table handle_redirects   enable row level security;
alter table reserved_handles   enable row level security;
alter table badges             enable row level security;
alter table profile_badges     enable row level security;
alter table cards              enable row level security;
alter table card_packs         enable row level security;
alter table affiliates         enable row level security;
alter table referral_clicks    enable row level security;
alter table commission_rules   enable row level security;
alter table orders             enable row level security;
alter table order_items        enable row level security;
alter table payout_batches     enable row level security;
alter table payouts            enable row level security;
alter table commissions        enable row level security;
alter table stripe_events      enable row level security;
alter table analytics_events   enable row level security;
alter table audit_log          enable row level security;

-- ---------------------------------------------------------------------
-- Starter data (placeholders until you confirm real numbers)
-- ---------------------------------------------------------------------
insert into commission_rules (product_type, note)
  select 'card_pack', 'Launch defaults: 30% direct, 5% override for 12 months, 15% off first order, 30-day cookie, 30-day hold'
  where not exists (select 1 from commission_rules);

insert into badges (key, name, description, sort) values
  ('featured',     'Featured',                'Featured by Barber Pulse',          10),
  ('cover_story',  'Cover Story',             'Barber Pulse cover story',          20),
  ('botb_winner',  'Barber of the Block',     'Barber of the Block winner',        30),
  ('brotb_winner', 'Braider of the Block',    'Braider of the Block winner',       40),
  ('botb_top5',    'Block Top 5',             'Barber/Braider of the Block top 5', 50)
on conflict (key) do nothing;
