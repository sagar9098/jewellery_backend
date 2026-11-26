import defaults from '../defaults/008-aura-admin-catalog.json' with { type: 'json' };

const aura = { brand: 'Aura Jewels' };
const backupKey = 'legacy-noore-site';
const seededSite = value => value?.tagline === 'The Lehenga Studio' &&
  ['Nooré', 'NoorÃ©', 'Noore'].includes(value.brand);

async function readContext(ctx) {
  const settings = ctx.db.collection('settings');
  const [site, cloud, products] = await Promise.all([
    settings.findOne({ key: 'site' }),
    settings.findOne({ key: 'seed-cloudinary-media' }),
    ctx.db.collection('products').find(aura).project({ name: 1, images: 1 }).toArray()
  ]);
  const files = defaults.legacyMediaFiles.map(file => '/assets/' + file);
  const legacyUrls = [...files, ...files.map(file => cloud?.value?.files?.[file]?.url).filter(Boolean)];
  const images = new Map();
  for (const product of products) for (const src of product.images || []) {
    if (src && !images.has(src)) images.set(src, product.name);
  }
  return { site, legacyUrls, images };
}

export async function plan(ctx) {
  const { site, legacyUrls, images } = await readContext(ctx);
  const media = ctx.db.collection('media');
  return { summary: {
    legacyBranding: seededSite(site?.value),
    legacyMedia: await media.countDocuments({ src: { $in: legacyUrls }, legacySample: { $ne: true } }),
    auraImages: images.size
  }, issues: [], warnings: [] };
}

export async function up(ctx) {
  const { site, legacyUrls, images } = await readContext(ctx);
  const media = ctx.db.collection('media');
  await ctx.assertLease();
  const legacy = await media.updateMany({ src: { $in: legacyUrls }, legacySample: { $ne: true } }, { $set: { legacySample: true } });
  let inserted = 0;
  for (const [src, name] of images) {
    await ctx.assertLease();
    const now = new Date();
    const change = await media.updateOne({ src }, { $setOnInsert: {
      name, src, kind: 'photo', alt: name, createdAt: now, updatedAt: now
    } }, { upsert: true });
    inserted += change.upsertedCount;
  }
  if (seededSite(site?.value)) {
    await ctx.transaction(async session => {
      const settings = ctx.db.collection('settings');
      const current = await settings.findOne({ _id: site._id }, { session });
      if (!seededSite(current?.value)) return;
      await settings.updateOne({ key: backupKey }, { $setOnInsert: { value: current.value } }, { upsert: true, session });
      const next = { ...current.value, ...defaults.site };
      if (current.value.contact?.email && current.value.contact.email !== 'hello@noore.studio') next.contact = current.value.contact;
      if (current.value.socialProof?.testimonials?.length) next.socialProof = { ...next.socialProof, testimonials: current.value.socialProof.testimonials };
      delete next.experience;
      if (next.seo?.description?.includes('party wear lehengas')) delete next.seo;
      await settings.updateOne({ _id: current._id }, { $set: { value: next } }, { session });
    });
  }
  return { legacyMediaHidden: legacy.modifiedCount, auraImagesRegistered: inserted };
}

export async function verify(ctx) {
  const { legacyUrls, images } = await readContext(ctx);
  const media = ctx.db.collection('media');
  const legacy = await media.countDocuments({ src: { $in: legacyUrls }, legacySample: { $ne: true } });
  const registered = await media.distinct('src', { src: { $in: [...images.keys()] }, legacySample: { $ne: true } });
  const issues = [];
  if (legacy) issues.push('Legacy sample media remains in the Aura library.');
  return { summary: { legacyRemaining: legacy, auraImages: registered.length }, issues, warnings: [] };
}
