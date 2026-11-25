import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Product = model('Product', new Schema({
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
  timestamps: true
}));
