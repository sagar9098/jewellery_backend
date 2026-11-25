import mongoose from 'mongoose';
const {
  Schema,
  model
} = mongoose;
export const Category = model('Category', new Schema({
  name: {
    type: String,
    required: true
  },
  slug: {
    type: String,
    unique: true,
    required: true
  },
  parent: {
    type: Schema.Types.ObjectId,
    ref: 'Category',
    default: null
  },
  audience: {
    type: String,
    default: 'Women'
  },
  image: String,
  description: String,
  active: {
    type: Boolean,
    default: true
  },
  sort: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
}));
export const Attribute = model('Attribute', new Schema({
  kind: {
    type: String,
    enum: ['size', 'color', 'brand', 'fabric'],
    required: true
  },
  name: {
    type: String,
    required: true
  },
  value: String,
  active: {
    type: Boolean,
    default: true
  },
  sort: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
}).index({
  kind: 1,
  name: 1
}, {
  unique: true
}));
export const Review = model('Review', new Schema({
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  product: {
    type: Schema.Types.ObjectId,
    ref: 'Product',
    required: true
  },
  name: String,
  rating: {
    type: Number,
    min: 1,
    max: 5
  },
  title: String,
  body: String,
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  }
}, {
  timestamps: true
}).index({
  user: 1,
  product: 1
}, {
  unique: true
}));
export const ReturnRequest = model('ReturnRequest', new Schema({
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  order: {
    type: Schema.Types.ObjectId,
    ref: 'Order'
  },
  itemIndex: Number,
  quantity: Number,
  type: {
    type: String,
    enum: ['return', 'exchange']
  },
  reason: String,
  images: [String],
  replacementSku: String,
  status: {
    type: String,
    enum: ['Requested', 'Approved', 'Pickup Scheduled', 'Received', 'Quality Passed', 'Rejected', 'Refund Pending', 'Refunded', 'Replacement Shipped', 'Completed', 'Cancelled'],
    default: 'Requested'
  },
  refundAmount: Number,
  refundReference: String,
  replacementTracking: String,
  pickupDate: Date,
  notes: String,
  history: [{
    status: String,
    date: Date,
    note: String
  }]
}, {
  timestamps: true
}).index({
  order: 1,
  itemIndex: 1
}, {
  unique: true
}));
export const AuditLog = model('AuditLog', new Schema({
  actor: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  action: String,
  resource: String,
  resourceId: String,
  details: Schema.Types.Mixed
}, {
  timestamps: true
}).index({
  createdAt: -1
}));
export const InventoryTransaction = model('InventoryTransaction', new Schema({
  product: {
    type: Schema.Types.ObjectId,
    ref: 'Product'
  },
  sku: String,
  size: String,
  delta: Number,
  reason: String,
  order: {
    type: Schema.Types.ObjectId,
    ref: 'Order'
  },
  actor: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  }
}, {
  timestamps: true
}).index({
  product: 1,
  createdAt: -1
}));
export const Notification = model('Notification', new Schema({
  emailStatus: {
    type: String,
    enum: ['disabled', 'pending', 'sent', 'failed'],
    default: 'disabled'
  },
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  title: String,
  body: String,
  link: String,
  read: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
}).index({
  user: 1,
  createdAt: -1
}));
export const AuthToken = model('AuthToken', new Schema({
  user: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  purpose: {
    type: String,
    enum: ['reset', 'verify', 'guest']
  },
  hash: {
    type: String,
    unique: true
  },
  expiresAt: Date,
  usedAt: Date,
  attempts: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
}).index({
  expiresAt: 1
}, {
  expireAfterSeconds: 0
}));
export const Refund = model('Refund', new Schema({
  providerAttemptedAt: Date,
  key: {
    type: String,
    unique: true
  },
  returnRequest: {
    type: Schema.Types.ObjectId,
    ref: 'ReturnRequest'
  },
  reserved: {
    type: Boolean,
    default: false
  },
  applied: {
    type: Boolean,
    default: false
  },
  order: {
    type: Schema.Types.ObjectId,
    ref: 'Order'
  },
  requestedBy: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  amount: Number,
  reason: String,
  provider: String,
  reference: String,
  status: {
    type: String,
    enum: ['requested', 'processing', 'pending', 'succeeded', 'failed'],
    default: 'requested'
  }
}, {
  timestamps: true
}));
