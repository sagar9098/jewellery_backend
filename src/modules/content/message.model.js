import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Message = model('Message', new Schema({
  name: String,
  email: String,
  message: String,
  read: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
}));
