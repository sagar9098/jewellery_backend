import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { BACKEND_ROOT } from '../../config/env.js';
import { Product, Order, Setting, Media } from '../../models.js';
import { cloudinaryCredentials, uploadCloudinary } from '../../modules/media/media.service.js';

// Persist each completed upload so a failed seed resumes without uploading it again.
export async function prepareSeedMedia() {
  const { cloud } = await cloudinaryCredentials();
  const key = 'seed-cloudinary-media';
  const saved = await Setting.findOne({ key }).lean();
  const files = saved?.value?.cloud === cloud ? { ...saved.value.files } : {};
  const urls = {};
  const directories = [
    { directory: 'hq', assetPath: 'images/hq' },
    { directory: 'layers', assetPath: 'images/layers' },
    { directory: 'aura', assetPath: 'aura' }
  ];
  for (const { directory, assetPath } of directories) {
    const folder = path.join(BACKEND_ROOT, 'assets', assetPath);
    const names = (await fs.readdir(folder)).filter(name => name.endsWith('.png')).sort();
    if (!names.length) throw new Error(`Seed images missing from ${folder}`);
    for (const name of names) {
      const filename = path.join(folder, name);
      const source = `/assets/${assetPath}/${name}`;
      const hash = crypto.createHash('sha256').update(await fs.readFile(filename)).digest('hex');
      if (files[source]?.hash !== hash || !files[source]?.url?.startsWith('https://')) {
        const publicId = `seed-${directory}-${name.replace(/\.png$/, '')}-${hash.slice(0, 24)}`;
        const url = await uploadCloudinary(filename, name, { publicId });
        files[source] = { hash, url };
        await Setting.updateOne({ key }, { $set: { value: { cloud, files } } }, { upsert: true });
      }
      urls[source] = files[source].url;
    }
  }
  return urls;
}

// Update only exact matching image fields, leaving prices, stock and merchant edits intact.
export async function migrateSeedMedia(urls) {
  const visit = async (model, filter, fields) => {
    const documents = await model.find(filter).select(fields.join(' ')).lean();
    for (const document of documents) {
      const changes = [];
      const walk = (value, prefix) => {
        if (typeof value === 'string' && urls[value]) changes.push([prefix, value, urls[value]]);
        else if (Array.isArray(value)) value.forEach((item, i) => walk(item, `${prefix}.${i}`));
        else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, `${prefix}.${k}`));
      };
      for (const field of fields) walk(document[field], field);
      for (const [field, oldValue, newValue] of changes) {
        await model.updateOne({ _id: document._id, [field]: oldValue }, { $set: { [field]: newValue } });
      }
    }
  };
  await visit(Product, {}, ['images', 'variants', 'studio', 'seo']);
  await visit(Media, { src: { $in: Object.keys(urls) } }, ['src']);
  await visit(Setting, { key: 'site' }, ['value']);
  await visit(Order, {}, ['items']);
}
