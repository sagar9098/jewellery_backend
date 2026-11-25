# Database migrations

The migration runner lives in `backend/src/migrations/`. It uses the configured `MONGODB_URI`; it never contacts Cloudinary, payment, email, SMS or shipping providers. The command-line runner disables Mongoose automatic index/collection creation, so planning and status do not create application indexes behind your back.

## Commands

From the project root:

```powershell
npm run migrate:status
npm run migrate:plan
npm run migrate -- --dry-run
npm run migrate
npm run migrate:verify
```

From a standalone backend checkout:

```powershell
npm run migrate:status
npm run migrate:plan
npm run migrate -- --dry-run
npm run migrate
npm run migrate:verify
```

`migrate` applies pending migrations in order. `plan` and `--dry-run` only read the database. `status` checks immutable file checksums and reports pending/running/failed/completed steps. `verify` checks history, data backfills and required indexes and returns a nonzero exit status if incomplete. To stop after a particular version:

```powershell
npm run migrate -- --to 002-settings
```

`node src/shared/seeds/migrate.js` remains a compatibility entry point in the backend, but now invokes this versioned runner. `--help` prints usage without connecting to a database. Unsupported commands and unknown target IDs are rejected. There is no automatic production migration on API startup.

## Versions

| Version | Changes | Preserved |
|---|---|---|
| `001-catalog` | Fills missing product defaults and variant SKUs; derives categories/subcategories per audience and attributes | Existing SKUs, stock, prices, images, category visibility, custom attributes and names |
| `002-settings` | Adds missing website, commerce, SEO, community and content fields using pinned defaults; reuses existing Cloudinary URL mappings | Merchant copy, explicit `false`, zero values, empty arrays, branding and existing content; no new brand/admin is invented |
| `003-accounts-orders` | Fills missing account flags and session defaults, legacy request IDs, billing snapshots and unambiguous historical SKU references; initializes consistent refund counters and flags | Password hashes, roles, permissions, disabled/verified flags, session versions, purchase-time item names/prices/images, totals and payment statuses |
| `004-indexes` | Adds the 19 missing schema indexes after uniqueness/conflict checks | Existing indexes, including custom merchant indexes; indexes are never dropped or renamed automatically |

Historical seller information cannot be reconstructed from today's store settings. Legacy orders without seller snapshots remain marked by the absence of that snapshot; no current address/GST identity is silently written into old invoices. Legacy items with ambiguous size/color mappings keep their original snapshots and are counted in the migration result for review.

Migration defaults and index specifications are pinned under `src/migrations/defaults`. Applied/recorded migration files and their declared dependencies must remain unchanged. Future changes belong in a new numbered migration.

## History, lock and recovery

- `_migration_history` records version, SHA-256 checksum, state, timestamps, attempt count and results.
- `_migration_locks` holds a single database-wide lease with an owner token and heartbeat. A second writer is rejected. An expired process lease can be reclaimed; one process cannot release another process's lock.
- All pending steps are preflighted before application data is changed. Transactions require a replica set or sharded MongoDB cluster; a standalone server is rejected before applying data.
- Additive updates are idempotent. A failed step is recorded and can resume on the next run. Completed steps are skipped.
- SKU changes use compare-and-set checks so concurrent product edits cause a retryable migration failure instead of overwriting stock. Historical order/refund bookkeeping is updated transactionally per order.
- Unique SKU/key collisions, malformed settings, incompatible index options, unknown future migration versions and inconsistent refund totals are reported for review. Financial inconsistencies are never repaired by guessing.
- A legacy unique `refunds.order` index blocks item-level refunds and is explicitly reported. Removing such an index requires a separate reviewed change; this runner does not drop it.
- The authentication token TTL index expires temporary verification/reset tokens according to the existing security policy. Customer/product/order history is not deleted.

If a command fails, read its report, check `migrate:status`, resolve the reported issue and rerun the same source version. Do not clear history or alter checksums to force success. Database backups and a forward corrective migration are the recovery path; a destructive `down` command is intentionally absent because reversing a backfill after merchant edits could delete real data.

## Release sequence

1. Use a staging replica set with a copy of the existing data and a verified database backup/snapshot.
2. Set backend configuration for that database and run `migrate:plan`; review blockers, warnings and planned counts.
3. Run `migrate`, followed by `migrate:verify`; verify merchant content, inventory, account flags and sample orders.
4. Run the API/frontend checks and provider sandbox checks with the actual configured accounts. Migrations themselves do not exercise providers.
5. After production deployment is authorized, use the same reviewed code/configuration and backup process for production. Stop application writers or use a maintenance window; the migration lease excludes other migration runners, not normal application traffic.
6. Start the API with `npm start`. Migration application can be a separate pre-deploy command. `npm run migrate && npm start` is also supported when the hosting workflow explicitly authorizes migration execution on each deployment; completed versions are skipped.

For a fresh database, run migrations to create indexes, then run the explicit seed command with administrator and Cloudinary configuration. The seed initializes new-installation data; the migration runner does not replace the seed. For an existing database, do not use `--reset-catalog` as part of migration.

Production defaults now leave automatic Mongoose index creation disabled. Run and verify migrations before deploying code that relies on new unique constraints. No production URI is hardcoded, and no production migration has been run during this task.

## Verification

Integration coverage includes read-only dry runs/status, data preservation, idempotent reruns, malformed data and duplicate-key blockers, unknown/checksum history protection, index preservation, process locking/lease recovery, failure resumption, topology checks and a full command-line plan/apply/status/verify rehearsal against isolated MongoDB. Tests guard the `noore_test` database and clean up their disposable database directory.
