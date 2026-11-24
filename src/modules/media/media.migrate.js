import fs from 'node:fs/promises';
import path from 'node:path';
import { connectDatabase, closeDatabase } from '../../config/database.js';
import { ROOT } from '../../config/env.js';
import { Product, Setting, Media } from '../../models.js';
import { uploadCloudinary } from './media.service.js';
const apply = process.argv.includes('--apply');
await connectDatabase();
try {
  const products = await Product.find(),
    settings = await Setting.find({
      key: 'site'
    }),
    media = await Media.find();
  const records = [...products, ...settings, ...media];
  const urls = new Set();
  function collect(v) {
    if (typeof v === 'string' && /^\/(assets|uploads)\//.test(v)) urls.add(v);else if (Array.isArray(v)) v.forEach(collect);else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  }
  records.forEach(r => collect(r.toObject()));
  console.log(`${urls.size} local assets referenced. ${apply ? 'Uploading to Cloudinary.' : 'Dry run; add --apply to upload and update database URLs.'}`);
  if (apply) {
    const replacement = new Map();
    for (const url of urls) {
      const file = path.resolve(ROOT, '.' + url);
      if (!file.startsWith(ROOT + path.sep)) throw new Error('Asset outside workspace.');
      await fs.access(file);
      replacement.set(url, await uploadCloudinary(file, path.basename(file)));
      console.log('Uploaded ' + path.basename(file));
    }
    function replace(v) {
      if (typeof v === 'string') return replacement.get(v) || v;
      if (Array.isArray(v)) return v.map(replace);
      if (v && typeof v === 'object' && v.constructor === Object) return Object.fromEntries(Object.entries(v).map(([k, val]) => [k, replace(val)]));
      return v;
    }
    for (const r of records) {
      const data = replace(r.toObject());
      delete data._id;
      delete data.__v;
      await r.constructor.updateOne({
        _id: r._id
      }, {
        $set: data
      });
    }
    console.log('Migration finished. Original local assets preserved.');
  }
} finally {
  await closeDatabase();
}
