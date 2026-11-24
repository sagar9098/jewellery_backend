import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Setting = model('Setting', new Schema({
  key: {
    type: String,
    unique: true
  },
  value: Schema.Types.Mixed
}, {
  timestamps: true
}));
