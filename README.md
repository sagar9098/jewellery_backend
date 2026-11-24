# Lehengas backend — Nooré Studio

Standalone Node.js / Express / MongoDB backend for a lehenga storefront and admin panel. React frontend code is maintained separately.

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
