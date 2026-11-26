import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Product, Setting } from '../../models.js';
import { production } from '../../config/env.js';
import defaults from '../../migrations/defaults/007-aura-storefront-seo.json' with { type: 'json' };

const brand = 'Aura Jewels';
const key = 'aura-storefront-seo';
const catalogFilter = { brand, active: true };
const publicPages = {
  '/': [defaults.title, defaults.description],
  '/collections': ['Jewellery Collections', 'Explore bridal, diamond, gold, and gemstone jewellery collections from Aura Jewels.'],
  '/shop': ['Shop Fine Jewellery', 'Browse Aura Jewels jewellery by category, size, and price.'],
  '/rentals': ['Rent Jewellery', 'Browse fine jewellery available to rent from Aura Jewels.'],
  '/about': ['About Aura Jewels', 'Discover the jewellery, design, and craftsmanship behind Aura Jewels.'],
  '/contact': ['Contact Aura Jewels', 'Get help with Aura Jewels jewellery, orders, delivery, and returns.'],
  '/info/returns': ['Returns and Refunds', 'Find Aura Jewels return information and manage eligible orders.']
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]);
const canonicalProduct = slug => '/product/' + encodeURIComponent(slug);
const segmentedShop = name => '/shop?' + new URLSearchParams({ category: name });
const clean = text => String(text || '').replace(/\s+/g, ' ').trim();

export function storefrontOrigin() {
  try {
    const url = new URL(process.env.SEO_PUBLIC_ORIGIN || '');
    return url.protocol === 'https:' && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash
      ? url.origin : '';
  } catch { return ''; }
}

export async function loadStorefrontSeo() {
  const doc = await Setting.findOne({ key }).lean();
  return { ...defaults, ...doc?.value };
}

export async function saveStorefrontSeo(value) {
  await Setting.updateOne({ key }, { $set: { value } }, { upsert: true });
}

function publicImage(value, origin) {
  if (typeof value !== 'string') return '';
  if (/^\/(assets|uploads|media)\//.test(value)) return origin ? origin + value : value;
  try { return new URL(value).protocol === 'https:' ? value : ''; }
  catch { return ''; }
}

async function pageMetadata(req) {
  const pathname = req.path.replace(/\/$/, '') || '/';
  const settings = await loadStorefrontSeo();
  const origin = storefrontOrigin();
  let title = settings.title || defaults.title;
  let description = settings.description || defaults.description;
  let image = settings.image || '/media/hero.png';
  let canonicalPath = pathname;
  let indexable = false;
  let status = 200;
  let product;

  if (Object.hasOwn(publicPages, pathname)) {
    indexable = true;
    if (pathname !== '/') [title, description] = publicPages[pathname];
    if (pathname === '/shop' && typeof req.query.category === 'string' && await Product.exists({ ...catalogFilter, category: req.query.category })) {
      title = req.query.category + ' Jewellery';
      description = 'Shop ' + req.query.category.toLowerCase() + ' from Aura Jewels.';
      canonicalPath = segmentedShop(req.query.category);
    }
  } else if (/^\/product\/[a-z0-9-]+$/.test(pathname)) {
    product = await Product.findOne({ ...catalogFilter, slug: pathname.slice('/product/'.length) })
      .select('name description images price offerType variants.stock seo slug').lean();
    if (!product) {
      title = 'Product unavailable';
      description = 'Find available jewellery in the Aura Jewels collection.';
      status = 404;
    } else {
      indexable = !product.seo?.noIndex;
      title = product.seo?.title || product.name;
      description = product.seo?.description || product.description || 'Discover ' + product.name + ' from Aura Jewels.';
      image = product.seo?.image || product.images?.[0] || image;
      canonicalPath = canonicalProduct(product.slug);
    }
  } else if (/^\/info\/[a-z0-9-]+$/.test(pathname)) {
    const site = await Setting.findOne({ key: 'site' }).select('value.pages').lean();
    const page = site?.value?.pages?.[pathname.slice('/info/'.length)];
    if (page?.title) {
      indexable = true;
      title = page.title;
      description = clean(page.body).slice(0, 170);
    } else status = 404;
  } else if (!/^\/(?:admin(?:\/|$)|bag$|checkout$|account(?:\/|$)|payment(?:\/|$)|forgot-password$|reset-password$|guest-access$|guest-orders$)/.test(pathname)) {
    title = 'Page not found';
    status = 404;
  }

  if (!title.toLowerCase().includes(brand.toLowerCase())) title += ' | ' + brand;
  const canonical = origin && indexable ? origin + canonicalPath : '';
  const imageUrl = publicImage(image, origin);
  const robots = production && origin && indexable && !settings.noIndex ? 'index,follow' : 'noindex,follow';
  const structuredData = product && canonical && product.offerType !== 'rent' && robots.startsWith('index') ? {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: clean(description),
    image: (product.images || []).map(src => publicImage(src, origin)).filter(Boolean),
    brand: { '@type': 'Brand', name: brand },
    offers: {
      '@type': 'Offer', priceCurrency: 'INR', price: product.price, url: canonical,
      availability: 'https://schema.org/' + (product.variants?.some(v => v.stock > 0) ? 'InStock' : 'OutOfStock')
    }
  } : undefined;

  return { title: clean(title), description: clean(description).slice(0, 170), imageUrl,
    canonical, robots, status, structuredData, type: product ? 'product' : 'website' };
}

export function metadataMarkup(meta) {
  const tag = (attribute, key, value) => value ? '<meta ' + attribute + '="' + key + '" content="' + escape(value) + '">' : '';
  return [
    '<title>' + escape(meta.title) + '</title>',
    tag('name', 'description', meta.description),
    tag('name', 'robots', meta.robots),
    tag('property', 'og:site_name', brand),
    tag('property', 'og:type', meta.type),
    tag('property', 'og:title', meta.title),
    tag('property', 'og:description', meta.description),
    tag('property', 'og:url', meta.canonical),
    tag('property', 'og:image', meta.imageUrl),
    tag('name', 'twitter:card', 'summary_large_image'),
    tag('name', 'twitter:title', meta.title),
    tag('name', 'twitter:description', meta.description),
    tag('name', 'twitter:image', meta.imageUrl),
    meta.canonical && '<link rel="canonical" href="' + escape(meta.canonical) + '">',
    meta.structuredData && '<script type="application/ld+json">' + JSON.stringify(meta.structuredData).replace(/</g, '\\u003c') + '</script>'
  ].filter(Boolean).join('\n');
}

export function installStorefrontRoutes(app, dist) {
  app.get('/robots.txt', async (_req, res) => {
    const origin = storefrontOrigin();
    const settings = await loadStorefrontSeo();
    const enabled = production && origin && !settings.noIndex;
    res.type('text/plain').send(enabled
      ? 'User-agent: *\nDisallow: /api/\nDisallow: /admin\nSitemap: ' + origin + '/sitemap.xml\n'
      : 'User-agent: *\nDisallow: /\n');
  });
  app.get('/sitemap.xml', async (_req, res) => {
    const origin = storefrontOrigin();
    const settings = await loadStorefrontSeo();
    if (!production || !origin || settings.noIndex) return res.sendStatus(404);
    const products = await Product.find({ ...catalogFilter, 'seo.noIndex': { $ne: true } }).select('slug category updatedAt').lean();
    const entries = [
      ...Object.keys(publicPages).map(url => ({ url })),
      ...[...new Set(products.map(p => p.category))].filter(Boolean).map(name => ({ url: segmentedShop(name) })),
      ...products.map(p => ({ url: canonicalProduct(p.slug), updated: p.updatedAt }))
    ];
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + entries.map(({ url, updated }) =>
        '<url><loc>' + escape(origin + url) + '</loc>' + (updated ? '<lastmod>' + updated.toISOString() + '</lastmod>' : '') + '</url>'
      ).join('') + '</urlset>');
  });
  app.get('/{*path}', async (req, res, next) => {
    if (!req.accepts('html') || path.extname(req.path)) return next();
    const [template, meta] = await Promise.all([readFile(path.join(dist, 'index.html'), 'utf8'), pageMetadata(req)]);
    res.status(meta.status).set('Cache-Control', 'no-cache').set('X-Robots-Tag', meta.robots).type('html').send(
      template.replace(/<!-- storefront-seo:start -->[\s\S]*?<!-- storefront-seo:end -->/, () => metadataMarkup(meta))
    );
  });
}
