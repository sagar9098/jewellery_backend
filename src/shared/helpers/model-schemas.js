import mongoose from 'mongoose';
const {
  Schema,
  model
} = mongoose;
export const address = new Schema({
  name: String,
  phone: String,
  line1: String,
  line2: String,
  city: String,
  state: String,
  pincode: String
}, {
  _id: false
});
export const transform = new Schema({
  x: {
    type: Number,
    default: 0
  },
  y: {
    type: Number,
    default: 0
  },
  scale: {
    type: Number,
    default: 1
  },
  rotation: {
    type: Number,
    default: 0
  },
  visible: {
    type: Boolean,
    default: true
  }
}, {
  _id: false
});
export const layer = new Schema({
  name: String,
  kind: {
    type: String,
    enum: ['background', 'model', 'garment', 'overlay']
  },
  src: String,
  transform: {
    type: transform,
    default: () => ({})
  }
}, {
  _id: false
});
export { Schema, model };
