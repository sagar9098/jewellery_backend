import mongoose from 'mongoose';
import { Schema, model, address, layer, transform } from '../../shared/helpers/model-schemas.js';
export const Subscriber = model('Subscriber', new Schema({
  email: {
    type: String,
    unique: true,
    lowercase: true
  }
}, {
  timestamps: true
}));
