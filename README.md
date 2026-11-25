# Lehengas backend — Nooré Studio

Standalone Node.js / Express / MongoDB backend for a lehenga storefront and admin panel. React frontend code is maintained separately.

**Companion frontend:** [sagar9098/lehengas_frontend](https://github.com/sagar9098/lehengas_frontend)

## Separate frontend hosting

Deploy the frontend with `API_URL=https://lehengas-backend.onrender.com`. On this backend, configure `CLIENT_URL` as the exact deployed frontend origin and `NODE_ENV=production`. Production cookies default to `SameSite=None; Secure; HttpOnly`; logout clears the same cookie attributes. Optional `SESSION_SAME_SITE` accepts `none`, `lax` or `strict`. The production Express app trusts one reverse-proxy hop for Render forwarding.

Redeploy the backend after changing environment variables or pulling the session-support update. The frontend API URL is a build-time variable, so rebuild the frontend as well. Do not use wildcard CORS with credentialed sessions. Browsers that block third-party cookies can still block login between unrelated domains; use same-site custom domains or a same-origin proxy for those browsers.

## Architecture

```mermaid
flowchart LR
  Browser[React / TypeScript storefront and admin] --> API[Express API]
  API --> DB[(MongoDB replica set)]
  API --> Media[Cloudinary images and transparent layers]
  API --> Payments[Razorpay or Stripe]
  Payments --> Webhooks[Signed webhook endpoints]
  Webhooks --> API
```

The API owns authentication, role checks, prices, stock, rental availability, discounts, order snapshots and payment confirmation. Browser state is never trusted as the authoritative price or inventory source. Images and application data are separate: production media is stored in Cloudinary, while MongoDB stores URLs, layer transforms and commerce records.

## Run

Requires Node.js 22.12+ (tested with Node 24).

```sh
npm ci
cp .env.example .env
npm run dev
```

On PowerShell, use `Copy-Item .env.example .env` to copy the configuration.

The API runs at `http://127.0.0.1:4000`. Check `GET /api/health`.
Set `CLIENT_URL` to the frontend origin; the default is `http://127.0.0.1:5174`.

With no `MONGODB_URI`, development starts a real MongoDB replica set automatically. Its first run downloads MongoDB; data and a local development JWT secret persist in ignored `.local/` files. The local database port is fixed at `55443`. Stop another development instance before starting this standalone copy, or supply a separate MongoDB URI.

## Production

Set `NODE_ENV=production`, `MONGODB_URI` to a MongoDB replica-set/Atlas URI, a long random `JWT_SECRET`, a stable `INTEGRATION_ENCRYPTION_KEY`, and `CLIENT_URL` to the HTTPS frontend origin. Set new `ADMIN_EMAIL` / `ADMIN_PASSWORD`, run `npm run seed`, then `npm start`.

Production does not auto-start embedded MongoDB or create demo customer accounts. HTTPS is needed for secure session cookies. Keep secrets in the host environment or `.env`; do not commit credentials, uploads or database files.

## Features

- HttpOnly JWT sessions, password hashing, customer/admin roles and request validation.
- Searchable catalog, variants, stock, wishlist and customer bags.
- Products available for sale, rent or both; daily rental rates, refundable deposits and date limits.
- Transactional inventory and overlapping rental availability checks; idempotent checkout.
- Canonical prices, coupon validation, delivery quotes, order history, tracking and rental return status.
- Admin-selectable Razorpay / Stripe and optional COD, with encrypted credentials and signed webhooks.
- Dynamic delivery services, including Delhivery, Speed Post and Blue Dart seed records.
- Cloudinary production uploads and migration; PNG transparency is retained.
- Editable brand name, SVG logo, theme, homepage content, informational pages and image-layer compositions.
- Enquiries, newsletter subscribers and admin analytics.

## API groups

```text
/api/auth/*               Sign in, registration, session, sign out
/api/products            Catalog and product detail
/api/site                Public brand/content/payment availability
/api/account/*           Profile, password, wishlist, persisted bag
/api/checkout/quote      Server-calculated sale/rental quote
/api/carriers            Available delivery services
/api/orders/*            Checkout, order history, verification, cancellation
/api/webhooks/razorpay   Signed captured-payment notifications
/api/webhooks/stripe     Signed Checkout notifications
/api/admin/*             Protected catalog, orders, settings, media and management
```

The frontend uses cookie credentials. Mutating browser requests must have the configured `CLIENT_URL` origin.

## Seeds and tests

```sh
npm run seed
npm run seed -- --reset-catalog
npm test
```

Normal seeding preserves existing merchant edits. `--reset-catalog` intentionally resets example catalog/content values. Included seed assets support local API previews without a frontend checkout.

Development-only accounts:

- Admin: `admin@noore.local` / `NooreStudio!2026`
- Customer: `sagar@example.com` / `Sagar@1234`

Do not use demo credentials in production. Tests use an isolated database and include pricing, stock, rental booking races, permissions, dynamic content, encrypted credential redaction, webhook signatures/replay, mocked Razorpay verification and mocked Cloudinary signed uploads.

## Payments and delivery

Save merchant credentials through the protected admin integrations API/UI or backend environment. Select `razorpay`, `stripe` or `cod` in site settings. Configure public HTTPS webhook URLs using the paths above. Razorpay requires automatic capture in the provider dashboard; Stripe events include `checkout.session.completed` and `checkout.session.async_payment_succeeded`.

Real merchant transactions and live Cloudinary uploads require your credentials and have not been performed. Provider HTTP calls are mocked in integration tests. Refunds are initiated in the provider dashboard; rental returns flag deposits for review. Carrier services configure checkout rates/serviceability and tracking links; courier booking/label purchase is handled through the carrier account.

## Cloudinary

Configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, or save encrypted credentials through admin. Production requires Cloudinary for uploads; development can use ignored `uploads/`.

```sh
npm run media:migrate               # Dry run
npm run media:migrate -- --apply     # Upload referenced seed assets and update DB URLs
```

Local source images are preserved. Prepared layer assets are image swaps/manual overlays, not automatic virtual try-on or pose generation. AI-reconstructed photo detail may differ from the small source references.

## Structure

```text
src/config/         Environment, database, CORS, logging
src/modules/        Auth, users, products, orders, payments, shipping, media, admin
src/middlewares/    Authentication, validation, errors, rate limits
src/shared/         Seed data, schemas, helpers, constants
src/routes/         API route composition
src/app.js          Express application
src/server.js       Database connection and HTTP lifecycle
tests/integration/  Commerce integration coverage
assets/images/      Seed photography and separable PNG layers
```

## Environment reference

Copy `.env.example` to `.env` for local configuration. Host environment variables take precedence over file values.

| Variable | Purpose / default |
| --- | --- |
| `NODE_ENV` | `development`; set `production` on the live host |
| `PORT` | API port, default `4000` |
| `HOST` | Optional bind address; default loopback in development, `0.0.0.0` in production |
| `CLIENT_URL` | Exact allowed frontend origin, default `http://127.0.0.1:5174` |
| `SESSION_SAME_SITE` | Optional `none`, `lax`, or `strict`; defaults to `none` in production and `lax` in development |
| `MONGODB_URI` | MongoDB replica-set/Atlas URI; required in production |
| `MONGODB_DEV_PORT` | Port for a new embedded development database, default `55443` |
| `JWT_SECRET` | At least 32 characters in production; development can generate a persisted local secret |
| `INTEGRATION_ENCRYPTION_KEY` | Stable server secret for encrypted integration credentials; keep it backed up |
| `ADMIN_EMAIL` | Administrator created by the seed command |
| `ADMIN_PASSWORD` | New administrator password; required for production seeding |
| `RAZORPAY_KEY_ID` | Razorpay account key ID |
| `RAZORPAY_KEY_SECRET` | Razorpay account secret, server-side only |
| `RAZORPAY_WEBHOOK_SECRET` | Secret matching the Razorpay webhook configuration |
| `STRIPE_SECRET_KEY` | Stripe secret API key, server-side only |
| `STRIPE_WEBHOOK_SECRET` | Stripe endpoint signing secret |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary product environment name |
| `CLOUDINARY_API_KEY` | Cloudinary upload API key |
| `CLOUDINARY_API_SECRET` | Cloudinary signing secret, server-side only |

Integration values can also be configured through **Frontend Admin → Payments & Storage**. Saved database credentials are encrypted and take precedence over environment fallbacks. Empty admin credential inputs preserve saved values. The settings API returns configured flags, not decrypted secrets.

Do not change `MONGODB_DEV_PORT` for a previously initialized local replica set without reconfiguring it. For separate checkouts running simultaneously, use separate database URIs. The embedded development database is not a production database service.

## Endpoint reference

| Method / path | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | Database/API readiness |
| `GET /api/site` | Public | Brand, CMS, hero and available payment configuration |
| `GET /api/products` | Public | Filtered, sorted, paginated catalog |
| `GET /api/products/:slug` | Public | Active product details |
| `POST /api/auth/register` | Public, rate limited | Create customer account; submitted roles are ignored |
| `POST /api/auth/login` | Public, rate limited | Sign in and set HttpOnly session cookie |
| `POST /api/auth/logout` | Public | Clear session cookie |
| `GET /api/auth/me` | Signed in | Current account, without password hash |
| `PUT /api/account` | Signed in | Profile and saved addresses |
| `PUT /api/account/password` | Signed in | Validate current password and update it |
| `PUT /api/account/bag` | Signed in | Persist bag and wishlist |
| `GET /api/account/wishlist` | Signed in | Available saved products |
| `GET /api/carriers?pincode=400053` | Public | Enabled services matching PIN-code rules |
| `POST /api/checkout/quote` | Public | Canonical prices, rental duration, coupon, deposit and delivery quote |
| `POST /api/orders` | Signed in | Reserve inventory and create COD/provider order |
| `GET /api/orders` | Signed in | Own order history |
| `GET /api/orders/:id` | Owner or admin | Order details; `refresh=true` checks pending Stripe payment |
| `POST /api/orders/:id/verify` | Owner | Razorpay signature and captured-payment verification |
| `POST /api/orders/:id/cancel` | Owner | Eligible unpaid cancellation and stock release |
| `POST /api/newsletter` | Public | Persist newsletter subscriber |
| `POST /api/contact` | Public | Save studio enquiry |
| `/api/admin/*` | Administrator | Management APIs |

Admin groups include `/dashboard`, `/products`, `/orders`, `/customers`, `/coupons`, `/carriers`, `/settings`, `/integrations`, `/media`, `/messages` and `/subscribers`. Products can be archived instead of deleting order history. Media uploads use multipart field `image`, with optional `name`, `alt` and `kind`.

### Catalog query example

```text
GET /api/products?mode=rent&category=Bridal&color=Red&sort=price-asc&page=1&limit=24
```

Supported filters include `q`, `category`, `color`, `fabric`, `featured`, `mode`, `min`, `max` and `ids`. Comma-separated category/color/fabric filters are accepted. Rental price sorting/ranges use daily rental rates. Sort values include `popular`, `newest`, `price-asc` and `price-desc`.

### Rental quote example

Use real product/carrier IDs from the catalog and choose valid future dates:

```json
{
  "items": [
    {
      "product": "<product-id>",
      "size": "M",
      "quantity": 1,
      "mode": "rent",
      "startDate": "<YYYY-MM-DD>",
      "endDate": "<YYYY-MM-DD>"
    }
  ],
  "coupon": "WELCOME10",
  "carrierId": "<carrier-id>",
  "pincode": "400053"
}
```

To create an order, add a validated delivery `address`, `paymentMethod` (`cod`, `razorpay` or `stripe`), a UUID `requestId`, and the quote's `expectedTotal`. The backend recomputes the total and rejects a changed expected amount. Reuse the same request UUID when retrying an uncertain response; do not generate a new key merely because the network disconnected.

## Commerce lifecycle

### Sales

Product size stock is decremented within the same MongoDB transaction that records the order. An eligible unpaid cancellation restores it exactly once. Order lines retain names, price, image, quantity and size snapshots so later product edits do not rewrite historical orders.

### Rentals

Products declare `sale`, `rent` or `both` availability. Rental policies contain daily price, refundable deposit and minimum/maximum duration. The requested interval is treated as start-inclusive and end-exclusive.

Rental orders reserve stock capacity over overlapping dates rather than permanently subtracting the physical inventory. Transactions serialize competing reservations and prevent booking more units than are available. Active future rentals also protect reserved capacity from being sold. This sale protection is conservative across future bookings, which prioritizes avoiding overselling.

Admin status progression is `Processing → Shipped → Delivered`, with `Delivered → Returned` for rentals. Unpaid processing orders can be cancelled. A returned rental releases its reservation and flags a deposit as `refund_pending`; it does not falsely claim that a payment-provider refund was sent.

### Payments

Payment amounts are integer INR values converted to paise for provider requests. Stripe confirmation requires a paid Checkout Session with matching currency and amount. Razorpay confirmation requires the stored provider order ID, valid HMAC signature and a captured provider payment. Signed webhooks can finish confirmation even when the customer closes the browser.

Duplicate successful webhook delivery does not append duplicate payment events. Unpaid online reservations expire after approximately 30 minutes while the server is running. Late payments against cancelled reservations require studio/provider review. Verify your provider capture and webhook settings before live operation.

## Seed contents

The idempotent seed supplies eight catalog products, five size variants each, sale/rental policies, photo URLs, independent image-layer URLs, dynamic brand/hero/category settings, `WELCOME10`, three delivery services, and development account/order examples. Existing merchant edits are preserved during normal development startup.

The included `assets/images/hq/` and `assets/images/layers/` directories let a standalone checkout display its seed media. Production seeding uploads these assets to Cloudinary automatically. No frontend build, personal uploads, database files or actual `.env` is committed.

## Production frontend routing

Use the [frontend deployment guide](https://github.com/sagar9098/lehengas_frontend#production-deployment) for a same-origin reverse proxy. Forward `/api/`, `/assets/images/` and any development/local `/uploads/` requests to Express. Serve the frontend's built JavaScript/CSS under its own `/assets/` directory.

**Do not route all `/assets/` traffic to this backend when the frontend is hosted separately**: Vite's build files also use that prefix. Cloudinary image URLs are absolute and no longer need the local image path after migration.

If both projects are installed together, the backend can alternatively serve a sibling `frontend/dist/` build with SPA fallback. The standalone backend has no dependency on that directory.

## Operations and verification

- Back up MongoDB and the stable credential-encryption key. Rotating that key requires re-entering encrypted integration values.
- Keep `.local/`, `uploads/`, `.env`, logs and dependencies out of Git. Use persistent storage if local uploads are enabled during development.
- Run `npm ci` from the committed lockfile and `npm test` before a release.
- The standalone install and all 52 integration tests were verified. Provider HTTP calls in tests are mocked; they are not evidence of a live merchant charge or a live Cloudinary upload.
- Use the frontend to verify your own gateway test keys, webhook delivery, courier rate setup, Cloudinary account and production HTTPS origin.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| MongoDB transaction errors | Use a replica set/Atlas URI, not a standalone production MongoDB |
| Embedded database won't restart | Another instance may own port 55443, or its persisted replica-set port was changed |
| Frontend writes return 403 | `CLIENT_URL` must match the exact frontend origin |
| Secure-cookie login fails in production | Use HTTPS and the intended same-origin proxy setup |
| Online provider is unavailable | Configure credentials, select the provider and verify account/test-mode readiness |
| Webhook signature fails | Match the endpoint signing secret and preserve the raw request body |
| Images fail after a separate deployment | Check `/assets/images/` routing or Cloudinary migration URLs |
| Cloudinary upload fails | Check cloud name/key/secret and account limits on the server |
| Missing production administrator | Set administrator credentials and run `npm run seed` explicitly |

For customer/admin screens and frontend setup, see [lehengas_frontend](https://github.com/sagar9098/lehengas_frontend).

### Production seed images on Cloudinary

Set `NODE_ENV=production`, `MONGODB_URI`, a long `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and all three Cloudinary variables on the backend host:

```dotenv
CLOUDINARY_CLOUD_NAME=your-cloud-name
CLOUDINARY_API_KEY=your-api-key
CLOUDINARY_API_SECRET=your-api-secret
```

Then run `npm run seed` in the backend directory using those production environment variables (for example, in a Render shell or a pre-deploy command). Production startup does not seed automatically. Keep credentials server-side; never put Cloudinary secrets in frontend environment variables.

The production seed uploads all 21 included PNGs: catalog photos, banners, campaigns, transparent models, garment cutout and palace background. Original PNG data and transparency are retained. Products, studio layers, media library, site content and existing order image snapshots receive HTTPS Cloudinary URLs. `/api/site` supplies the public asset URL mapping for frontend campaign images too. Normal seeding preserves merchant prices, stock and custom content; do not use `--reset-catalog` unless intentionally resetting products.

Uploads use content-based public IDs and a database checkpoint after each successful upload. Reruns reuse unchanged assets and resume after upload failures. Missing credentials or failed uploads fail the seed instead of creating local production image paths. Keep the included asset directories in the backend deployment for seeding. Development seeds continue using local assets.

Automated integration tests mock Cloudinary; actual production upload requires your account credentials and running the seed against your production database.

### Community content and SEO

Admin website settings validate and persist `navigation`, `socialProof` and `seo`. Navigation accepts internal paths only. Community settings include the editable 400,000 audience count, heading/subtitle and up to 30 customer testimonials; the public site endpoint omits unpublished testimonials. No fictional customer reviews are seeded. Normal seeding supplies missing defaults without overwriting existing merchant content.

Products accept an optional `seo` object (`title`, `description`, `image`, `noIndex`). Website SEO uses the same fields. These fields are consumed by the frontend's Vercel HTML renderer, client metadata updates and live sitemap. Cloudinary seed migration also updates product SEO image references. Only administrators can modify these settings.

Deploy the frontend changes as well: its `vercel.json` and HTML renderer fix direct `/admin` and `/login` requests returning Vercel 404s. `API_URL` must be configured on Vercel; backend `CLIENT_URL` remains the exact frontend origin. Administrator authentication is still enforced.

### Versioned database migrations

`npm run migrate` now applies numbered forward-only migrations with checksums, a database-wide lock, preflight checks and persistent history. Use `npm run migrate:plan` (or `npm run migrate -- --dry-run`) before applying, and `npm run migrate:verify` afterward. `npm run migrate:status` shows the current versions. The legacy migration entry point remains compatible. Production automatic Mongoose index creation is disabled; migration 004 adds the required indexes explicitly and never drops an existing index. Run these commands against staging first. See the [migration guide](docs/MIGRATIONS.md) for the complete release/recovery procedure. Provider sandbox checks and production migration/deployment remain separate authorized operations.
