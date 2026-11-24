import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Coupon = model('Coupon', new Schema({
  code: {
    type: String,
    unique: true,
    uppercase: true
  },
  percent: {
    type: Number,
    min: 1,
    max: 100
  },
  minimum: {
    type: Number,
    default: 0
  },
  maxDiscount: Number,
  active: {
    type: Boolean,
    default: true
  },
  expiresAt: Date
}, {
  timestamps: true
}));
