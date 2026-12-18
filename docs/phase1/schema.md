# Phase 1 data model — proposal for review

**Status:** draft. Nothing has been migrated. The SQL is in [`002_phase1.draft.sql`](./002_phase1.draft.sql).
It was checked against Postgres 16 on top of today's `supabase/schema.sql`. It applies cleanly, can be re-run safely,
and the guardrail constraints below were tested to reject bad rows.

Every existing table and column stays as it is. This draft only adds tables and columns, so the live site and portal keep working.

---

## How the pieces fit

```
users ─┬─ profiles (1:1)  ── handle → barberpulse.co/{handle}
       │     ├─ front_photo_id → photos (existing shoot photos)
       │     └─ profile_badges → badges
       ├─ cards (frozen snapshot of the card, per order)
       ├─ affiliates (1:1, opt-in, free) ── referred_by → affiliates (one level up only)
       │     ├─ referral_clicks  (barberpulse.co/r/{code})
       │     └─ payouts → payout_batches
       ├─ orders ── order_items → card_packs, cards
       │     └─ commissions (ledger, level 1 or 2) → commission_rules (versioned rates)
       └─ analytics_events (profile_view, qr_scan, book_click, social_click)

shops.owner_id → users (shop_owner)      audit_log    stripe_events    auth_tokens
```

## Table by table

| Table | Purpose | Notes |
|---|---|---|
| `users` *(existing, extended)* | Accounts | Roles: `barber`, `braider`, `shop_owner`, `client`, `admin`. Adds `email_verified_at`, `last_login_at` and `disabled_at`. |
| `auth_tokens` | Email verification and password-reset links | Only a hash of each token is stored, and every token has an expiry. A token can be used once. |
| `shops` *(existing, extended)* | Shops | Adds `owner_id`, so a shop owner can earn the override for barbers in their shop, and `city`. |
| `profiles` | Public profile and card back | One row per barber or braider. Holds the handle, `kind` (barber or braider, which sets the theme), display name, IG handle, shop, city, `started_year` (years cutting is worked out from it), specialties, bio (180 characters for now, tuned to the card layout), booking link, up to 3 socials, fun stats, front photo and crop. Status is draft / published / hidden. Admin approves before a profile goes public. |
| `handle_redirects` | Old handles | The handle can be changed once. The old handle keeps redirecting forever, so QR codes that are already printed never break, and nobody else can take it. |
| `reserved_handles` | Blocked handles | Starts with the site's routes (`admin`, `cards`, `r`, …) and brand words. Admin can add more. |
| `badges`, `profile_badges` | Pulse badges | Starts with Featured, Cover Story, Barber of the Block winner, Braider of the Block winner, and Block Top 5. Awards carry a `period` (e.g. `2026-11`) and a note (e.g. "1st place"). |
| `cards` | The exact card that was printed | A snapshot of the card-back fields, the photo and the crop at order time. Later profile edits never change a card that's already printed or in the queue. `edition` is `standard`, `botb` or `brotb`, so Block cards are a variant, not a separate product. |
| `card_packs` | Pack sizes and prices | Set in admin: quantity, price, **print cost** and shipping, per currency. |
| `affiliates` | Affiliate program membership | Free and opt-in, with no purchase required. Holds the code (also used in `/r/{code}`), `referred_by` (one level), `override_until` (fixed when they join) and the Stripe Connect Express account. **No tax IDs are stored.** Stripe collects them. |
| `referral_clicks` | Clicks on `/r/{code}` | The 30-day cookie stores the click id, so we know which click won the attribution. |
| `commission_rules` | Every configurable number, versioned | Direct 30%, override 5%, override length 12 months, referred-buyer discount 15%, cookie 30 days, hold 30 days. A rate change adds a new row and never edits an old one, so old commissions can still be checked. |
| `orders`, `order_items` | Card pack orders now, bookings in Phase 3 | Stores subtotal, discount, shipping, tax, total, **print cost**, **commissionable amount** and amount refunded, all frozen when payment is made. A database check enforces `total = subtotal − discount + shipping + tax`. Attribution (affiliate, `promo_code` or `cookie`, click id, and the reason it was blocked, if any) is recorded on the order. |
| `commissions` | Append-only commission ledger | Each row records its order, its level (1 or 2, enforced by the database), who earned it, who made the sale, why a level-2 row exists (`referrer` or `shop_owner`), the rule and rate used, the base, the amount, its status and when it becomes payable. Refunds and manual adjustments add correcting rows (`reverses_id`). Nothing is overwritten. |
| `payout_batches`, `payouts` | Stripe Connect payouts | Admin approves a batch. Each payout stores its Stripe transfer id. |
| `stripe_events` | Webhook deduplication | The Stripe event id is the primary key. A repeated delivery is a no-op. |
| `analytics_events` | Profile views, QR scans (`?src=card`), Book clicks, social clicks | Uses a first-party random visitor id for unique counts, with bot filtering. The weekly dashboard groups these by week. |
| `audit_log` | Admin actions | Commission adjustments and voids, rate changes, badge awards, approvals. Records before and after values and a reason. |

## Guardrails enforced by the database itself, not only by app code

| Rule | Constraint |
|---|---|
| Never more than two levels | `commissions.level in (1,2)`, and `affiliates` has a single `referred_by` |
| No self-referral | `affiliates_no_self_referral` and `orders_no_self_referral` (the buyer can't be the attributed affiliate) |
| An override never goes to the person who made the sale | `commissions_l2_not_seller` |
| Each order pays each level at most once | Unique `(order_id, level)` where `kind = 'earned'` |
| Order totals add up | `orders_math` |
| Every commission cites its order and rule | `order_id` and `rule_id` are `NOT NULL` foreign keys |
| No payment for sign-ups | Structural: commissions need an `order_id`, so there's nothing to attach a sign-up bonus to |
| Money in integer cents | Every money column is `integer`, with no floats |

## The commission math (to confirm)

Worked example: a 250-card pack sold through Maya's code. Maya was referred by Jordan 4 months ago.

| | cents |
|---|---|
| Subtotal (pack price) | 12 000 |
| Referred-buyer discount, 15% | −1 800 |
| Shipping | 1 500 |
| Tax (13% HST on 10 200 + 1 500) | 1 521 |
| **Total charged** | **13 221** |
| Print cost | 4 000 |
| **Commissionable** = subtotal − discount − print cost | **6 200** |
| Maya, level 1, 30% | **1 860** |
| Jordan, level 2, 5% (within 12 months of Maya joining) | **310** |

> ⚠️ **Interpretation to confirm:** the brief says "order total − printing cost − shipping − tax − discounts".
> Our *total* already has the discount taken off. Subtracting the discount again would count it twice.
> So I've used **subtotal − discounts − print cost**, which is the same as total − shipping − tax − print cost.

## Other decisions I made (change any of them)

1. **Referrer vs shop owner for the override:** if an affiliate has both a referrer and a shop owner, the **referrer** gets the 5% override. Otherwise it goes to the shop owner. Only one person ever gets it, so it stays at two levels.
2. **Promo codes:** an affiliate's code gives the 15% first-order discount *and* the attribution. A house promo code (e.g. a holiday sale) gives its discount but doesn't attribute, so the referral cookie can still win. Only one discount applies per order.
3. **Refunds:**
   - A refund during the 30-day hold reverses the pending commission.
   - A refund after the commission was paid adds a negative clawback row, taken off the next payout.
   - A partial refund reverses a matching share of the commission.
4. **Currency:** every money row carries `cad` or `usd`. The launch default is CAD. Payouts are batched per currency.
5. **The card is frozen at order time** (the `cards` table). Reprinting an old order always produces the same PDF.
6. **Changing a handle** keeps the old one as a redirect. Otherwise a barber who changes handles would break every card they've handed out.
7. **Migrations:** numbered SQL files recorded in `schema_migrations`, replacing "re-run `schema.sql` on every cold start". Today's `schema.sql` becomes `001`.

## How Phase 2 and 3 fit without reshaping anything

- **Clients:** the `client` role is already allowed. Phase 2 adds `follows(client_id, profile_user_id)`, `votes(client_id, contest, period, profile_user_id)` with a unique vote per contest and period, and `binder_cards(client_id, card_id)` that points at the same `cards` table. Limited editions are a new `edition` value plus a `limited_run` column.
- **Native booking:** `orders.product_type = 'booking'`, plus new `services`, `availability` and `bookings` tables that hang off `orders`. Booking commissions use the same `commissions` table and a `commission_rules` row for `product_type = 'booking'`. The 1.5–2% platform fee becomes a column on that rule. The Connect accounts already exist in `affiliates.stripe_account_id`, and barbers who take bookings get their own row.
- **Rebooking reminders:** these come from `bookings`. Nothing in Phase 1 blocks them.

## Still open from the audit (these change defaults, not the structure)

- Which design is the "original" for the 2× frame (Finish Line?)
- CAD only, or CAD + USD at launch
- Stripe Tax, or tax rates entered by hand
- Default pack sizes, prices and print costs (placeholders until then)
- Whether barbers can put locked (unpaid) shoot photos on their card
- Email provider (Resend recommended)
- Keep or replace the existing card enquiry form
