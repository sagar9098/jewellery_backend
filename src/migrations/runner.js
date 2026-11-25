import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { migrations as registry } from './registry.js';
import { problem, safeMessage } from './helpers.js';
export const HISTORY = '_migration_history',
  LOCKS = '_migration_locks';
const ROOT = new URL('./', import.meta.url);
export const canonicalMigrationText = value => String(value).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
export async function checksum(migration) {
  const hash = crypto.createHash('sha256').update(migration.id + ':' + migration.title);
  for (const file of [migration.file, ...(migration.dependencies || [])]) hash.update(file).update(canonicalMigrationText(await readFile(new URL(file, ROOT), 'utf8')));
  return hash.digest('hex');
}
export async function status(connection, {
  migrations = registry
} = {}) {
  const records = await connection.db.collection(HISTORY).find({}).toArray(),
    known = new Set(migrations.map(m => m.id));
  const unknown = records.filter(r => !known.has(r._id));
  if (unknown.length) throw problem('The database contains migrations unknown to this checkout.', unknown.map(r => r._id));
  const result = [];
  for (const migration of migrations) {
    const hash = await checksum(migration),
      record = records.find(r => r._id === migration.id);
    if (record?.checksum && record.checksum !== hash) throw problem('Migration checksum mismatch. Applied migration files must not be edited.', [migration.id]);
    result.push({
      id: migration.id,
      title: migration.title,
      checksum: hash,
      state: record?.state || 'pending',
      attempts: record?.attempts || 0,
      finishedAt: record?.finishedAt || null
    });
  }
  return result;
}
function readonlyContext(connection) {
  return {
    db: connection.db,
    update() {
      throw new Error('Planning cannot mutate documents.');
    },
    transaction() {
      throw new Error('Planning cannot start write transactions.');
    }
  };
}
export async function plan(connection, {
  migrations = registry,
  to
} = {}) {
  const hello = await connection.db.admin().command({
    hello: 1
  });
  const topologyIssues = hello.setName || hello.msg === 'isdbgrid' ? [] : [{
    migration: 'preflight',
    message: 'MongoDB must be a replica set or sharded cluster before transactional migrations can run.'
  }];
  const states = await status(connection, {
    migrations
  });
  if (to && !migrations.some(m => m.id === to)) throw new Error('Unknown target migration: ' + to);
  const limit = to ? migrations.findIndex(m => m.id === to) : migrations.length - 1,
    reports = [];
  for (const [index, migration] of migrations.entries()) {
    if (index > limit) break;
    const state = states.find(s => s.id === migration.id);
    if (state.state === 'completed') {
      reports.push({
        ...state,
        skipped: true
      });
      continue;
    }
    const report = await migration.plan(readonlyContext(connection));
    reports.push({
      ...state,
      ...report
    });
  }
  return {
    mode: 'plan',
    migrations: reports,
    issues: [...topologyIssues, ...reports.flatMap(r => (r.issues || []).map(message => ({
      migration: r.id,
      message
    })))],
    warnings: reports.flatMap(r => (r.warnings || []).map(message => ({
      migration: r.id,
      message
    })))
  };
}
export async function acquireLock(connection, {
  leaseMs = 300000,
  owner = crypto.randomUUID()
} = {}) {
  const collection = connection.db.collection(LOCKS),
    now = new Date();
  let lock;
  try {
    lock = await collection.findOneAndUpdate({
      _id: 'global',
      $or: [{
        owner
      }, {
        expiresAt: {
          $lte: now
        }
      }, {
        owner: {
          $exists: false
        }
      }]
    }, {
      $set: {
        owner,
        expiresAt: new Date(+now + leaseMs),
        updatedAt: now
      }
    }, {
      upsert: true,
      returnDocument: 'after'
    });
  } catch (error) {
    if (error.code === 11000) throw new Error('Another migration process holds the database lock.');
    throw error;
  }
  if (!lock || lock.owner !== owner) throw new Error('Another migration process holds the database lock.');
  let lost = false,
    active = true;
  const heartbeat = setInterval(() => {
    if (!active) return;
    collection.updateOne({
      _id: 'global',
      owner,
      expiresAt: {
        $gt: new Date()
      }
    }, {
      $set: {
        expiresAt: new Date(Date.now() + leaseMs),
        updatedAt: new Date()
      }
    }).then(r => {
      if (!r.matchedCount) lost = true;
    }).catch(() => {
      lost = true;
    });
  }, Math.max(50, Math.floor(leaseMs / 3)));
  heartbeat.unref();
  const assertLease = async session => {
    if (lost || !active) throw new Error('Migration lock was lost. Stop and rerun after checking its status.');
    const filter = {
      _id: 'global',
      owner,
      expiresAt: {
        $gt: new Date()
      }
    };
    if (session) {
      const result = await collection.updateOne(filter, {
        $set: {
          expiresAt: new Date(Date.now() + leaseMs),
          updatedAt: new Date()
        }
      }, {
        session
      });
      if (!result.matchedCount) throw new Error('Migration lock was lost.');
    } else if (!(await collection.findOne(filter))) throw new Error('Migration lock was lost.');
  };
  return {
    owner,
    assertLease,
    async release() {
      active = false;
      clearInterval(heartbeat);
      await collection.deleteOne({
        _id: 'global',
        owner
      });
    }
  };
}
export async function run(connection, {
  dryRun = false,
  to,
  migrations = registry,
  leaseMs = 300000
} = {}) {
  if (dryRun) return plan(connection, {
    migrations,
    to
  });
  const lease = await acquireLock(connection, {
      leaseMs
    }),
    history = connection.db.collection(HISTORY),
    applied = [];
  const ctx = {
    db: connection.db,
    assertLease: lease.assertLease,
    async update(collection, filter, update, options = {}) {
      await lease.assertLease(options.session);
      return connection.db.collection(collection).updateOne(filter, update, options);
    },
    async transaction(work) {
      const session = connection.getClient().startSession();
      try {
        return await session.withTransaction(async () => {
          await lease.assertLease(session);
          return work(session);
        });
      } finally {
        await session.endSession();
      }
    }
  };
  try {
    const report = await plan(connection, {
      migrations,
      to
    });
    if (report.issues.length) throw problem('Migration preflight failed. Resolve these records before applying changes.', report.issues);
    for (const migration of migrations) {
      const state = report.migrations.find(m => m.id === migration.id);
      if (!state) break;
      if (state.state === 'completed') continue;
      await lease.assertLease();
      const startedAt = new Date();
      await history.updateOne({
        _id: migration.id
      }, {
        $set: {
          title: migration.title,
          checksum: state.checksum,
          state: 'running',
          startedAt,
          owner: lease.owner
        },
        $inc: {
          attempts: 1
        },
        $unset: {
          error: '',
          finishedAt: ''
        }
      }, {
        upsert: true
      });
      try {
        const result = await migration.up(ctx);
        await lease.assertLease();
        await history.updateOne({
          _id: migration.id,
          owner: lease.owner
        }, {
          $set: {
            state: 'completed',
            finishedAt: new Date(),
            result
          }
        });
        applied.push({
          id: migration.id,
          result
        });
      } catch (error) {
        await history.updateOne({
          _id: migration.id,
          owner: lease.owner
        }, {
          $set: {
            state: 'failed',
            finishedAt: new Date(),
            error: safeMessage(error)
          }
        });
        throw error;
      }
    }
    return {
      mode: 'apply',
      applied,
      warnings: report.warnings
    };
  } finally {
    await lease.release();
  }
}
export async function verify(connection, {
  migrations = registry
} = {}) {
  const states = await status(connection, {
      migrations
    }),
    issues = [],
    reports = [];
  for (const migration of migrations) {
    const state = states.find(s => s.id === migration.id);
    if (state.state !== 'completed') issues.push({
      migration: migration.id,
      message: 'Migration is not completed.'
    });
    const result = await (migration.verify || migration.plan)(readonlyContext(connection));
    for (const message of result.issues || []) issues.push({
      migration: migration.id,
      message
    });
    reports.push({
      id: migration.id,
      ...result
    });
  }
  return {
    mode: 'verify',
    ok: issues.length === 0,
    issues,
    migrations: reports
  };
}
