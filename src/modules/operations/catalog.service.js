import { variantSku } from '../products/variant-sku.js';
import crypto from 'node:crypto';
import { Product, Setting } from '../../models.js';
import { Category, Attribute } from './operations.model.js';
export async function catalogFacets() {
  const products = await Product.find({
    active: true
  }).select('category subcategory audience color colorHex fabric brand variants rating').lean();
  const categories = await Category.find({
    active: true
  }).sort({
    sort: 1,
    name: 1
  }).lean();
  const attributes = await Attribute.find({
    active: true
  }).sort({
    sort: 1,
    name: 1
  }).lean();
  const values = field => [...new Set(products.map(p => p[field]).filter(Boolean))].sort();
  return {
    categories: categories.length || (await Category.exists({})) ? categories : values('category').map(name => ({
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      audience: 'Women',
      parent: null
    })),
    attributes,
    sizes: [...new Set([...attributes.filter(a => a.kind === 'size').map(a => a.name), ...products.flatMap(p => p.variants.map(v => v.size))])],
    colors: [...new Set([...values('color'), ...products.flatMap(p=>p.variants.map(v=>v.color).filter(Boolean))])].sort().map(name => ({
      name,
      value: attributes.find(a => a.kind === 'color' && a.name === name)?.value || products.find(p => p.color === name)?.colorHex || '#e8d5d8'
    })),
    brands: values('brand'),
    fabrics: values('fabric'),
    audiences: values('audience'),
    subcategories: values('subcategory')
  };
}
export async function ensureCatalogMetadata(filter = {}) {
  const products = await Product.find(filter).sort({active:-1,_id:1});
  for (const p of products) {
    const audience=p.audience||'Women';
    async function category(name,parent=null){
      const found=await Category.findOne({name,audience,parent});if(found)return found;
      const identity=JSON.stringify([name,audience,String(parent||'')]),suffix=crypto.createHash('sha256').update(identity).digest('hex').slice(0,12);
      let slug=name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80)||'category-'+suffix;
      if(await Category.exists({slug}))slug=slug.slice(0,70)+'-'+suffix;
      return Category.findOneAndUpdate({name,audience,parent},{$setOnInsert:{name,slug,audience,parent,active:p.active!==false}},{upsert:true,returnDocument:'after'});
    }
    const parent=await category(p.category);if(p.subcategory)await category(p.subcategory,parent._id);    for (const [kind, name, value] of [['color', p.color, p.colorHex], ['fabric', p.fabric, ''], ['brand', p.brand || '', ''], ...p.variants.map(v => ['size', v.size, ''])]) if (name) await Attribute.updateOne({
      kind,
      name
    }, {
      $setOnInsert: {
        kind,
        name,
        value,
        active: true
      }
    }, {
      upsert: true
    });
    for (const [i, v] of p.variants.entries()) if (!v.sku) await Product.updateOne({
      _id: p._id,
      [`variants.${i}.sku`]: {
        $exists: false
      }
    }, {
      $set: {
        [`variants.${i}.sku`]: variantSku(p,v,i)
      }
    });
  }
}
export async function storePolicy() {
  const s = (await Setting.findOne({
    key: 'site'
  }))?.value || {};
  return {
    returnDays: 7,
    returnsEnabled: true,
    exchangeEnabled: true,
    taxRate: 0,
    taxIncluded: false,
    maintenance: false,
    maintenanceMessage: 'Our studio is taking a short break. Please check back soon.',
    ...s.commerce
  };
}
