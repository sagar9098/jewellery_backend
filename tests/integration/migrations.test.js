import { before, after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDatabase, closeDatabase } from '../../src/config/database.js';
import { run, plan, status, verify, acquireLock, HISTORY, LOCKS } from '../../src/migrations/runner.js';
import { migrations } from '../../src/migrations/registry.js';
const {
  ObjectId
} = mongoose.Types;
let connection, db;
const ids = {
  product: new ObjectId(),
  second: new ObjectId(),
  user: new ObjectId(),
  order: new ObjectId(),
  refund: new ObjectId(),
  request: new ObjectId()
};
const originalPasswordHash = 'existing-password-hash-preserved';
before(async () => {
  connection = await connectDatabase({
    test: true,
    autoIndex: false
  });
  db = connection.db;
  assert.equal(db.databaseName, 'noore_test');
}, {
  timeout: 120000
});
after(closeDatabase);
beforeEach(async () => {
  assert.equal(db.databaseName, 'noore_test');
  await db.dropDatabase();
});
async function fixture() {
  await db.collection('products').insertMany([{
    _id: ids.product,
    __v: 3,
    slug: 'a-legacy-product',
    name: 'Merchant product',
    category: 'Bridal',
    color: 'Pink',
    colorHex: '#eeaabb',
    price: 13777,
    compareAt: 17000,
    active: true,
    variants: [{
      size: 'M',
      stock: 9,
      price: 9981
    }, {
      size: 'L',
      stock: 7,
      sku: 'MERCHANT-L',
      color: 'Pink'
    }],
    images: ['https://cdn.example/edited.png'],
    updatedAt: new Date('2024-01-01')
  }, {
    _id: ids.second,
    slug: 'kids-product',
    name: 'Kids product',
    category: 'Bridal',
    subcategory: 'Occasion',
    audience: 'Kids',
    color: 'Ivory',
    price: 2200,
    active: true,
    variants: [{
      size: 'Age 6',
      stock: 3,
      sku: 'MERCHANT-KIDS'
    }]
  }]);
  await db.collection('users').insertOne({
    _id: ids.user,
    name: 'Existing customer',
    email: 'existing@example.com',
    role: 'customer',
    passwordHash: originalPasswordHash,
    disabled: true,
    sessionVersion: 7
  });
  await db.collection('settings').insertMany([{
    key: 'site',
    value: {
      brand: 'Merchant brand',
      logoSvg: '<svg/>',
      commerce: {
        returnDays: 0,
        returnsEnabled: false,
        taxRate: 12
      },
      socialProof: {
        audienceCount: 0,
        testimonials: []
      },
      experience: {
        home: {
          sections: [],
          rental: {
            enabled: false,
            title: 'Merchant rental copy'
          }
        },
        faq: [],
        footer: {
          groups: []
        }
      }
    }
  }, {
    key: 'seed-cloudinary-media',
    value: {
      cloud: 'test',
      files: {
        '/assets/images/hq/lavender-product.png': {
          url: 'https://res.cloudinary.com/test/image/upload/rental.png'
        }
      }
    }
  }]);
  await db.collection('categories').insertOne({
    name: 'Bridal',
    slug: 'bridal',
    audience: 'Women',
    active: false,
    parent: null
  });
  await db.collection('attributes').insertOne({
    kind: 'color',
    name: 'Pink',
    value: '#111111',
    active: false
  });
  await db.collection('orders').insertOne({
    _id: ids.order,
    number: 'LEGACY-1',
    user: ids.user,
    items: [{
      product: ids.product,
      name: 'Purchase-time product',
      size: 'M',
      price: 9981,
      quantity: 1,
      image: '/uploads/historical.png',
      mode: 'sale'
    }],
    address: {
      name: 'Original buyer',
      line1: 'Original address'
    },
    subtotal: 9981,
    discount: 81,
    shipping: 100,
    total: 10000,
    status: 'Delivered',
    paymentStatus: 'paid',
    paymentMethod: 'cod'
  });
  await db.collection('refunds').insertOne({
    _id: ids.refund,
    order: ids.order,
    returnRequest: ids.request,
    amount: 1000,
    status: 'succeeded',
    reference: 'legacy-confirmed-refund',
    provider: 'manual'
  });
  await db.collection('products').createIndex({
    brand: 1
  }, {
    name: 'merchant_custom_lookup'
  });
}
async function snapshot() {
  const values = {};
  for (const collection of await db.listCollections().toArray()) values[collection.name] = await db.collection(collection.name).find({}).sort({
    _id: 1
  }).toArray();
  return JSON.stringify(values);
}
test('dry-run and status do not mutate documents, migration history or indexes', async () => {
  await fixture();
  const before = await snapshot(),
    beforeCollections = (await db.listCollections().toArray()).map(c => c.name).sort();
  const report = await run(connection, {
    dryRun: true
  });
  assert.equal(report.issues.length, 0, JSON.stringify(report.issues));
  assert.equal(report.migrations.length, 9);
  assert.ok(report.migrations[0].summary.missingSkus > 0);
  assert.equal((await status(connection))[0].state, 'pending');
  assert.equal(await snapshot(), before);
  assert.deepEqual((await db.listCollections().toArray()).map(c => c.name).sort(), beforeCollections);
});
test('versioned migrations preserve merchant data, backfill legacy records and are idempotent', async () => {
  await fixture();
  const response = await run(connection);
  assert.equal(response.applied.length, 9);
  assert.equal(await db.collection('products').countDocuments({ brand: 'Aura Jewels' }), 15);
  assert.equal(await db.collection('media').countDocuments({ src: /^\/assets\/aura\// }), 15);
  const p = await db.collection('products').findOne({
    _id: ids.product
  });
  assert.equal(p.price, 13777);
  assert.equal(p.variants[0].stock, 9);
  assert.equal(p.variants[0].price, 9981);
  assert.match(p.variants[0].sku, /^MIG-/);
  assert.equal(p.variants[1].sku, 'MERCHANT-L');
  assert.equal(p.__v, 4);
  assert.deepEqual(p.images, ['https://cdn.example/edited.png']);
  const user = await db.collection('users').findOne({
    _id: ids.user
  });
  assert.equal(user.passwordHash, originalPasswordHash);
  assert.equal(user.disabled, true);
  assert.equal(user.sessionVersion, 7);
  assert.equal(user.emailVerified, false);
  const site = (await db.collection('settings').findOne({
    key: 'site'
  })).value;
  assert.equal(site.brand, 'Merchant brand');
  assert.equal(site.commerce.returnDays, 0);
  assert.equal(site.commerce.returnsEnabled, false);
  assert.equal(site.commerce.taxRate, 12);
  assert.equal(site.socialProof.audienceCount, 0);
  assert.deepEqual(site.experience.faq, []);
  assert.deepEqual(site.experience.home.sections, []);
  assert.equal(site.experience.home.rental.enabled, false);
  assert.equal(site.experience.home.rental.image, 'https://res.cloudinary.com/test/image/upload/rental.png');
  const categories = await db.collection('categories').find({
    name: 'Bridal'
  }).toArray();
  assert.equal(categories.length, 2);
  assert.equal(categories.find(c => c.audience === 'Women').active, false);
  assert.ok(await db.collection('categories').findOne({
    name: 'Occasion',
    audience: 'Kids',
    parent: categories.find(c => c.audience === 'Kids')._id
  }));
  assert.equal((await db.collection('attributes').findOne({
    name: 'Pink',
    kind: 'color'
  })).value, '#111111');
  const order = await db.collection('orders').findOne({
    _id: ids.order
  });
  assert.equal(order.total, 10000);
  assert.equal(order.items[0].name, 'Purchase-time product');
  assert.equal(order.items[0].image, '/uploads/historical.png');
  assert.equal(order.items[0].variantSku, p.variants[0].sku);
  assert.deepEqual(order.billingAddress, order.address);
  assert.equal(order.refundedAmount, 1000);
  assert.equal(order.refundReserved, 1000);
  assert.equal(order.paymentStatus, 'paid');
  assert.equal(order.seller, undefined);
  assert.equal((await db.collection('refunds').findOne({
    _id: ids.refund
  })).applied, true);
  const result = await verify(connection);
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  assert.ok((await db.collection('products').listIndexes().toArray()).some(i => i.name === 'merchant_custom_lookup'));
  const before = await snapshot();
  assert.deepEqual((await run(connection)).applied, []);
  assert.equal(await snapshot(), before);
  assert.ok((await status(connection)).every(m => m.state === 'completed'));
});
test('duplicate SKUs fail preflight before business records or history are changed', async () => {
  await fixture();
  await db.collection('products').updateOne({
    _id: ids.second
  }, {
    $set: {
      'variants.0.sku': 'MERCHANT-L'
    }
  });
  const before = JSON.stringify(await db.collection('products').find({}).toArray());
  const preview = await plan(connection);
  assert.ok(preview.issues.some(i => i.message.includes('SKU')));
  await assert.rejects(run(connection), /preflight failed/);
  assert.equal(JSON.stringify(await db.collection('products').find({}).toArray()), before);
  assert.equal(await db.collection(HISTORY).countDocuments(), 0);
  assert.equal(await db.collection(LOCKS).countDocuments(), 0);
});
test('an unsafe legacy unique refund-order index is reported and never dropped', async () => {
  await fixture();
  await db.collection('refunds').createIndex({
    order: 1
  }, {
    unique: true,
    name: 'legacy_unique_order'
  });
  const report = await plan(connection);
  assert.ok(report.issues.some(i => i.message.includes('Legacy unique refunds.order')));
  await assert.rejects(run(connection), /preflight failed/);
  assert.ok((await db.collection('refunds').listIndexes().toArray()).some(i => i.name === 'legacy_unique_order'));
});
test('locks exclude simultaneous writers, recover expired leases and do not release another owner', async () => {
  const lease = await acquireLock(connection, {
    leaseMs: 10000
  });
  await assert.rejects(run(connection), /holds the database lock/);
  await lease.release();
  await db.collection(LOCKS).insertOne({
    _id: 'global',
    owner: 'dead-process',
    expiresAt: new Date(0)
  });
  const recovered = await acquireLock(connection);
  assert.notEqual(recovered.owner, 'dead-process');
  await db.collection(LOCKS).updateOne({
    _id: 'global'
  }, {
    $set: {
      owner: 'other-process'
    }
  });
  await assert.rejects(recovered.assertLease(), /lock was lost/);
  await recovered.release();
  assert.equal((await db.collection(LOCKS).findOne({
    _id: 'global'
  })).owner, 'other-process');
});
test('failed additive steps resume safely and record attempts without duplicate data', async () => {
  let attempts = 0;
  const migration = {
    ...migrations[0],
    id: '001-test-resume',
    title: 'Test resumable step',
    plan: async () => ({
      summary: {},
      issues: [],
      warnings: []
    }),
    up: async ctx => {
      await ctx.update('resume_markers', {
        _id: 'once'
      }, {
        $setOnInsert: {
          value: 1
        }
      }, {
        upsert: true
      });
      if (++attempts === 1) throw new Error('Injected recoverable failure');
      return {
        done: true
      };
    }
  };
  await assert.rejects(run(connection, {
    migrations: [migration]
  }), /Injected recoverable/);
  assert.equal((await db.collection(HISTORY).findOne({
    _id: migration.id
  })).state, 'failed');
  const response = await run(connection, {
    migrations: [migration]
  });
  assert.equal(response.applied.length, 1);
  assert.equal(await db.collection('resume_markers').countDocuments(), 1);
  const history = await db.collection(HISTORY).findOne({
    _id: migration.id
  });
  assert.equal(history.state, 'completed');
  assert.equal(history.attempts, 2);
});
test('history rejects changed checksums and unknown future migrations', async () => {
  await fixture();
  await run(connection);
  await db.collection(HISTORY).updateOne({
    _id: '001-catalog'
  }, {
    $set: {
      checksum: 'tampered'
    }
  });
  await assert.rejects(status(connection), /checksum mismatch/);
  await db.collection(HISTORY).deleteOne({
    _id: '001-catalog'
  });
  await db.collection(HISTORY).insertOne({
    _id: '999-future',
    checksum: 'unknown',
    state: 'completed'
  });
  await assert.rejects(status(connection), /unknown to this checkout/);
});
test('financial inconsistencies require reconciliation instead of silently changing balances', async () => {
  await fixture();
  await db.collection('orders').updateOne({
    _id: ids.order
  }, {
    $set: {
      refundedAmount: 0
    }
  });
  const preview = await plan(connection);
  assert.ok(preview.issues.some(i => i.message.includes('Reconcile')));
  await assert.rejects(run(connection), /preflight failed/);
  assert.equal((await db.collection('orders').findOne({
    _id: ids.order
  })).refundedAmount, 0);
});
test('bounded migration runs preserve ordering and verification catches incomplete data', async () => {
  await fixture();
  const first = await run(connection, {
    to: '002-settings'
  });
  assert.deepEqual(first.applied.map(m => m.id), ['001-catalog', '002-settings']);
  assert.equal((await verify(connection)).ok, false);
  assert.deepEqual((await run(connection)).applied.map(m => m.id), ['003-accounts-orders', '004-indexes', '005-aura-jewels', '006-aura-jewels-new-arrivals', '007-aura-storefront-seo', '008-aura-admin-catalog', '009-aura-site-defaults']);
  assert.equal((await verify(connection)).ok, true);
  await assert.rejects(plan(connection, {
    to: 'missing'
  }), /Unknown target/);
});
test('malformed nested settings are blocked without replacing intentional merchant data', async () => {
  await fixture();
  await db.collection('settings').updateOne({
    key: 'site'
  }, {
    $set: {
      'value.experience.home.rental': null
    }
  });
  const preview = await plan(connection);
  assert.ok(preview.issues.some(i => i.message.includes('rental')));
  await assert.rejects(run(connection), /preflight failed/);
  assert.equal((await db.collection('settings').findOne({
    key: 'site'
  })).value.experience.home.rental, null);
});
test('CLI rehearses plan, apply, status and verification against the isolated database', async () => {
  await fixture();
  const {
    execFile
  } = await import('node:child_process');
  const {
    promisify
  } = await import('node:util');
  const exec = promisify(execFile);
  const file = new URL('../../src/migrations/cli.js', import.meta.url);
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    MONGODB_URI: connection.client.s.url
  };
  const before = await snapshot();
  const preview = await exec(process.execPath, [file.pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'plan'], {
    env
  });
  assert.equal(JSON.parse(preview.stdout).issues.length, 0);
  assert.equal(await snapshot(), before);
  const applied = await exec(process.execPath, [file.pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'up'], {
    env
  });
  assert.equal(JSON.parse(applied.stdout).applied.length, 9);
  const checked = await exec(process.execPath, [file.pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'verify'], {
    env
  });
  assert.equal(JSON.parse(checked.stdout).ok, true);
  const states = await exec(process.execPath, [file.pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'status'], {
    env
  });
  assert.ok(JSON.parse(states.stdout).migrations.every(m => m.state === 'completed'));
});
test('transaction topology is checked before applying data changes', async () => {
  await fixture();
  const dbProxy = new Proxy(db, {
    get(target, key) {
      if (key === 'admin') return () => ({
        command: async () => ({
          isWritablePrimary: true
        })
      });
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
  const isolated = {
    db: dbProxy,
    getClient: () => connection.getClient()
  };
  const preview = await plan(isolated);
  assert.ok(preview.issues.some(i => i.message.includes('replica set')));
  const product = JSON.stringify(await db.collection('products').findOne({
    _id: ids.product
  }));
  await assert.rejects(run(isolated), /preflight failed/);
  assert.equal(JSON.stringify(await db.collection('products').findOne({
    _id: ids.product
  })), product);
});

test('migration checksum source normalization is stable across Git LF/CRLF checkouts',async()=>{const {canonicalMigrationText}=await import('../../src/migrations/runner.js');assert.equal(canonicalMigrationText('\ufefffirst\r\nsecond\r\n'),canonicalMigrationText('first\nsecond\n'));});
