import * as catalog from './steps/001-catalog.js';
import * as settings from './steps/002-settings.js';
import * as accounts from './steps/003-accounts-orders.js';
import * as indexes from './steps/004-indexes.js';
import * as aura from './steps/005-aura-jewels.js';
import * as arrivals from './steps/006-aura-jewels-new-arrivals.js';
import * as auraSeo from './steps/007-aura-storefront-seo.js';
import * as auraAdmin from './steps/008-aura-admin-catalog.js';
import * as auraSite from './steps/009-aura-site-defaults.js';
export const migrations = [{
  id: '001-catalog',
  title: 'Managed categories, attributes and legacy SKUs',
  file: 'steps/001-catalog.js',
  dependencies: ['helpers.js'],
  ...catalog
}, {
  id: '002-settings',
  title: 'Missing storefront content and commerce defaults',
  file: 'steps/002-settings.js',
  dependencies: ['helpers.js', 'defaults/002-settings.json'],
  ...settings
}, {
  id: '003-accounts-orders',
  title: 'Legacy account, order and refund bookkeeping',
  file: 'steps/003-accounts-orders.js',
  dependencies: ['helpers.js'],
  ...accounts
}, {
  id: '004-indexes',
  title: 'Additive unique, lookup and expiry indexes',
  file: 'steps/004-indexes.js',
  dependencies: ['helpers.js', 'defaults/004-indexes.json'],
  ...indexes
}, {
  id: '005-aura-jewels',
  title: 'Aura Jewels storefront catalog',
  file: 'steps/005-aura-jewels.js',
  dependencies: ['defaults/005-aura-jewels.json'],
  ...aura
}, {
  id: '006-aura-jewels-new-arrivals',
  title: 'Aura Jewels new arrivals',
  file: 'steps/006-aura-jewels-new-arrivals.js',
  dependencies: ['defaults/006-aura-jewels-new-arrivals.json'],
  ...arrivals
}, {
  id: '007-aura-storefront-seo',
  title: 'Aura Jewels storefront metadata',
  file: 'steps/007-aura-storefront-seo.js',
  dependencies: ['defaults/007-aura-storefront-seo.json'],
  ...auraSeo
}, {
  id: '008-aura-admin-catalog',
  title: 'Aura Jewels admin media and storefront defaults',
  file: 'steps/008-aura-admin-catalog.js',
  dependencies: ['defaults/008-aura-admin-catalog.json'],
  ...auraAdmin
}, {
  id: '009-aura-site-defaults',
  title: 'Aura Jewels storefront settings and compatibility defaults',
  file: 'steps/009-aura-site-defaults.js',
  dependencies: ['defaults/009-aura-site-defaults.json', 'helpers.js'],
  ...auraSite
}];
