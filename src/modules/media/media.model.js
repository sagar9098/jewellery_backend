import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Media = model('Media', new Schema({
  name: String,
  src: String,
  legacySample: Boolean,
  kind: {
    type: String,
    enum: ['photo', 'background', 'model', 'garment', 'overlay'],
    default: 'photo'
  },
  alt: String
}, {
  timestamps: true
}));
