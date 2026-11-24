import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Carrier = model('Carrier', new Schema({
  name: {
    type: String,
    required: true
  },
  enabled: {
    type: Boolean,
    default: true
  },
  fee: {
    type: Number,
    min: 0,
    default: 99
  },
  freeAbove: {
    type: Number,
    min: 0,
    default: 999
  },
  minDays: {
    type: Number,
    min: 1,
    default: 3
  },
  maxDays: {
    type: Number,
    min: 1,
    default: 7
  },
  cod: {
    type: Boolean,
    default: true
  },
  pincodePrefixes: [String],
  trackingUrl: {
    type: String,
    default: ''
  }
}, {
  timestamps: true
}));
