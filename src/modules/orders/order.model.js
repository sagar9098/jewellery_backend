import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Order = model('Order', new Schema({
  seller: Schema.Types.Mixed,
  refundReserved: { type: Number, default: 0 },
  refundedAmount: { type: Number, default: 0 },
  number: {
    type: String,
    unique: true
  },
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  requestId: {
    type: String,
    required: true
  },
  items: [{
    variantSku: String,
    color: String,
    product: {
      type: Schema.Types.ObjectId,
      ref: 'Product'
    },
    name: String,
    slug: String,
    image: String,
    size: String,
    quantity: Number,
    price: Number,
    mode: String,
    startDate: Date,
    endDate: Date,
    rentalDays: Number,
    deposit: Number
  }],
  address,
  billingAddress: address,
  tax: { type: Number, default: 0 },
  taxRate: { type: Number, default: 0 },
  taxIncluded: { type: Boolean, default: false },
  depositAmount: {
    type: Number,
    default: 0
  },
  depositStatus: {
    type: String,
    default: 'none'
  },
  subtotal: Number,
  discount: Number,
  shipping: Number,
  total: Number,
  coupon: String,
  carrier: {
    type: Schema.Types.ObjectId,
    ref: 'Carrier'
  },
  carrierName: String,
  trackingUrl: String,
  paymentSetupAt: Date,
  payment: {
    setupStartedAt: Date,
    provider: String,
    gatewayOrderId: String,
    sessionId: String,
    paymentId: String,
    expiresAt: Date
  },
  paymentMethod: {
    type: String,
    enum: ['cod', 'razorpay', 'stripe'],
    default: 'cod'
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'paid', 'refunded'],
    default: 'pending'
  },
  status: {
    type: String,
    enum: ['Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Returned', 'Cancelled'],
    default: 'Processing'
  },
  tracking: String,
  notes: String,
  timeline: [{
    status: String,
    date: Date
  }]
}, {
  timestamps: true
}).index({
  user: 1,
  requestId: 1
}, {
  unique: true
}));
