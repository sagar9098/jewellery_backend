import mongoose from 'mongoose';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT, production } from './env.js';
let embedded;
export async function connectDatabase({
  test = false
} = {}) {
  let uri = config.mongoUri;
  if (test || !uri) {
    if (production && !test) throw new Error('MONGODB_URI is required in production.');
    process.env.MONGOMS_DOWNLOAD_DIR = path.join(ROOT, '.local', 'mongodb-binaries');
    const {
      MongoMemoryReplSet
    } = await import('mongodb-memory-server');
    const dbPath = test ? fs.mkdtempSync(path.join(ROOT, '.local', 'test-db-')) : path.join(ROOT, '.local', 'mongo-data');
    fs.mkdirSync(dbPath, {
      recursive: true
    });
    embedded = await MongoMemoryReplSet.create({
      binary: {
        version: '8.0.17'
      },
      instanceOpts: [{
        dbPath,
        ...(!test ? {
          port: Number(process.env.MONGODB_DEV_PORT || 55443)
        } : {})
      }],
      replSet: {
        count: 1,
        storageEngine: 'wiredTiger',
        dbName: test ? 'noore_test' : 'noore'
      }
    });
    uri = embedded.getUri(test ? 'noore_test' : 'noore');
  }
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000
  });
  return mongoose.connection;
}
export async function closeDatabase() {
  await mongoose.disconnect();
  if (embedded) await embedded.stop({
    doCleanup: false,
    force: false
  });
}
