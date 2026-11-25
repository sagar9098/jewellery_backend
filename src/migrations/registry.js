import * as catalog from './steps/001-catalog.js';
import * as settings from './steps/002-settings.js';
import * as accounts from './steps/003-accounts-orders.js';
import * as indexes from './steps/004-indexes.js';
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
}];
