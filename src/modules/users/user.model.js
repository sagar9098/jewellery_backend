import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const User = model('User', new Schema({
  guest: { type: Boolean, default: false },
  contactEmail: String,
  phoneVerified: { type: Boolean, default: false },
  emailVerified: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  sessionVersion: { type: Number, default: 0 },
  permissions: [String],
  name: {
    type: String,
    required: true
  },
  email: {
    type: String,
    unique: true,
    required: true,
    lowercase: true
  },
  passwordHash: {
    type: String,
    required: true,
    select: false
  },
  role: {
    type: String,
    enum: ['customer', 'admin', 'staff'],
    default: 'customer'
  },
  phone: String,
  addresses: [address],
  wishlist: [{
    type: Schema.Types.ObjectId,
    ref: 'Product'
  }],
  cart: [{
    variantSku: String,
    product: {
      type: Schema.Types.ObjectId,
      ref: 'Product'
    },
    size: String,
    quantity: Number,
    mode: {
      type: String,
      default: 'sale'
    },
    startDate: String,
    endDate: String
  }]
}, {
  timestamps: true
}));
