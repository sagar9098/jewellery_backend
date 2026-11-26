# Aura Jewels Backend

Express and MongoDB API for the Aura Jewels storefront and admin workspace. It covers the jewellery catalog, sale and rental checkout, customer accounts, order fulfillment, returns, refunds, media, and storefront SEO.

## Local setup

Requires Node.js 22.12 or newer and MongoDB. Use an Atlas development database or a local replica set for transactional checkout.

```sh
npm ci
```

Copy `.env.example` to `.env`, then configure:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string with the intended database name. In development, leaving it blank starts embedded MongoDB. |
| `CLIENT_URL` | Frontend origin. Defaults to `http://127.0.0.1:5174`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Credentials for the admin account created during first-time seeding. |
| `JWT_SECRET` | Session signing secret. Set a strong secret in production. |
| `INTEGRATION_ENCRYPTION_KEY` | Stable key for credentials saved through Admin Integrations. |
| `SEO_PUBLIC_ORIGIN` | Canonical public HTTPS origin for the compiled storefront. Leave blank locally. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Server-side Cloudinary credentials. |

```sh
npm run migrate:plan
npm run migrate
npm run migrate:verify
npm run dev
```

The API listens at [http://127.0.0.1:4000](http://127.0.0.1:4000). Check `GET /api/health` for database connectivity. Development startup seeds delivery defaults and the configured administrator. Set `SEED_DEMO_ACCOUNTS=false` to skip the upstream sample customer and sample orders. Changing `ADMIN_PASSWORD` after signup does not reset an existing administrator's password.

## Migration history

| Versions | Changes |
| --- | --- |
| 001–004 | Upstream catalog, store settings, accounts and orders, and database indexes. |
| 005–006 | Fifteen Aura Jewels products, inventory variants, and image references. |
| 007 | Aura Jewels storefront SEO metadata. |
| 008 | Registers Aura product photos in admin, hides legacy sample media from the Aura view, and snapshots old seeded storefront settings. |
| 009 | Supplies Aura storefront defaults while preserving existing merchant settings. |

Migration history is checksummed. Add a new migration for future changes. The plan is read-only, and rerunning completed migrations skips them.

## Production

1. Set `NODE_ENV=production`, the production database URI, `JWT_SECRET`, and a stable integration encryption key.
2. Set the public `CLIENT_URL` and `SEO_PUBLIC_ORIGIN` to the storefront HTTPS origin for same-origin hosting.
3. Configure Cloudinary before running the production seed. Online payment, email, and SMS are optional and require provider configuration. COD is available when enabled.
4. Run `npm run migrate`, then `npm run seed`, then `npm run migrate:verify`.
5. Run `npm start`. For server-generated SEO, build the sibling [frontend repository](https://github.com/sagar9098/jewellery_frontend) and keep `frontend/dist` available next to the backend directory.

Production seeding uploads catalog photos to Cloudinary, including transparent Aura product imagery. Re-runs reuse successfully uploaded files. Express serves canonical URLs, social metadata, product structured data, and the sitemap when a valid public origin is set.

## API testing

Import [the Postman collection](docs/Aura-Jewels.postman_collection.json). Set its `baseUrl` and test credentials. Keep Postman's cookie jar enabled for authenticated routes. Use a development database to test writes and checkout.

`npm test` runs the MongoDB-backed integration suite and may download a MongoDB binary for its isolated test replica set. `npm run migrate:verify` checks the configured database directly.

See [the migration guide](docs/MIGRATIONS.md) for runner details.
