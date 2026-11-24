import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const User = model('User', new Schema({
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
    enum: ['customer', 'admin'],
    default: 'customer'
  },
  phone: String,
  addresses: [address],
  wishlist: [{
    type: Schema.Types.ObjectId,
    ref: 'Product'
  }],
  cart: [{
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
