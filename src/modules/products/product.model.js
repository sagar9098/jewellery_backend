import mongoose from 'mongoose';
import { variantSku } from './variant-sku.js';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
const productSchema = new Schema({
  brand: { type: String, default: '' },
  audience: { type: String, default: 'Women' },
  subcategory: { type: String, default: '' },
  trending: { type: Boolean, default: false },
  returnEligible: { type: Boolean, default: true },
  seo: { title: String, description: String, image: String, noIndex: Boolean },
  slug: {
    type: String,
    unique: true,
    required: true
  },
  name: {
    type: String,
    required: true
  },
  price: {
    type: Number,
    min: 1,
    required: true
  },
  compareAt: {
    type: Number,
    min: 0
  },
  category: {
    type: String,
    required: true
  },
  color: String,
  colorHex: String,
  fabric: String,
  description: String,
  details: [String],
  care: String,
  images: [String],
  offerType: {
    type: String,
    enum: ['sale', 'rent', 'both'],
    default: 'sale'
  },
  rental: {
    price: {
      type: Number,
      min: 0,
      default: 1499
    },
    deposit: {
      type: Number,
      min: 0,
      default: 3000
    },
    minDays: {
      type: Number,
      min: 1,
      default: 3
    },
    maxDays: {
      type: Number,
      min: 1,
      default: 14
    }
  },
  rentalVersion: {
    type: Number,
    default: 0
  },
  badge: String,
  featured: {
    type: Boolean,
    default: false
  },
  active: {
    type: Boolean,
    default: true
  },
  rating: {
    type: Number,
    default: 4.8
  },
  reviewCount: {
    type: Number,
    default: 0
  },
  variants: [{
    sku: String,
    color: String,
    price: Number,
    images: [String],
    size: {
      type: String,
      required: true
    },
    stock: {
      type: Number,
      min: 0,
      default: 0
    }
  }],
  studio: {
    background: String,
    model: String,
    garment: String,
    pose: {
      type: String,
      default: 'original'
    },
    layers: [layer]
  }
}, {
  timestamps: true, optimisticConcurrency: true
});
productSchema.pre('validate',function(){
 for(const [index,v] of this.variants.entries())if(!v.sku)v.sku=variantSku(this,v,index);
});
productSchema.index({'variants.sku':1},{unique:true,sparse:true});
productSchema.index({active:1,category:1,createdAt:-1});
export const Product=model('Product',productSchema);