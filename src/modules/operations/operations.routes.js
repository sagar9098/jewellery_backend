import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Product, Order, User, Setting } from '../../models.js';
import { auth, fail, publicUser } from '../../middlewares/auth.middleware.js';
import { id, image, email } from '../../shared/utils/validation.js';
import { upload } from '../../shared/helpers/controller-context.js';
import { storeImage } from '../media/media.service.js';
import fs from 'node:fs/promises';
import { Category, Attribute, Review, ReturnRequest, Notification, InventoryTransaction, AuditLog, Refund } from './operations.model.js';
import { catalogFacets, storePolicy } from './catalog.service.js';
import { requestReturn, updateReturn, processRefund, syncRefund, audit } from './operations.service.js';
import { invoiceHtml } from './invoice.service.js';
import { beginPayment } from '../payments/payments.service.js';
const router = Router();
const pagination = req => {
  const page = z.coerce.number().int().min(1).max(100000).default(1).parse(req.query.page);
  return {
    page,
    skip: (page - 1) * 30
  };
};
async function list(req, res, model, query = {}) {
  const {
    page,
    skip
  } = pagination(req);
  const [items, total] = await Promise.all([model.find(query).sort({
    createdAt: -1
  }).skip(skip).limit(30), model.countDocuments(query)]);
  res.json({
    items,
    total,
    page,
    pages: Math.ceil(total / 30)
  });
}
const categoryInput = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  parent: id.nullable().default(null),
  audience: z.string().max(50).default('Women'),
  image: image.or(z.literal('')).default(''),
  description: z.string().max(2000).default(''),
  active: z.boolean().default(true),
  sort: z.number().int().min(0).max(10000).default(0)
});
const attributeInput = z.object({
  kind: z.enum(['size', 'color', 'brand', 'fabric']),
  name: z.string().trim().min(1).max(100),
  value: z.string().max(100).default(''),
  active: z.boolean().default(true),
  sort: z.number().int().min(0).max(10000).default(0)
});
router.get('/api/catalog/facets', async (req, res) => res.json(await catalogFacets()));
router.get('/api/catalog/categories', async (req, res) => res.json(await Category.find({
  active: true
}).sort({
  sort: 1,
  name: 1
})));
router.get('/api/search/suggestions', async (req, res) => {
  const q = z.string().max(80).parse(String(req.query.q || '')).trim();
  if (q.length < 2) return res.json([]);
  const regex = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  res.json(await Product.find({
    active: true,
    name: {
      $regex: regex,
      $options: 'i'
    }
  }).select('name slug images price').limit(6));
});
async function auraTaxonomyFilter(resource) {
  const products = await Product.find().select('brand category subcategory fabric color variants.size variants.color').lean();
  const values = products => products.flatMap(product => resource === 'categories'
    ? [['category', product.category], ['category', product.subcategory]]
    : [['brand', product.brand], ['fabric', product.fabric], ['color', product.color],
      ...(product.variants || []).flatMap(variant => [['size', variant.size], ['color', variant.color]])]
  ).filter(([, name]) => name);
  const aura = new Set(values(products.filter(p => p.brand === 'Aura Jewels')).map(pair => JSON.stringify(pair)));
  const legacy = [...new Set(values(products.filter(p => p.brand !== 'Aura Jewels')).map(pair => JSON.stringify(pair)))]
    .filter(pair => !aura.has(pair)).map(pair => JSON.parse(pair));
  if (!legacy.length) return {};
  return { $nor: legacy.map(([kind, name]) => resource === 'categories' ? { name } : { kind, name }) };
}
for (const [resource, model, schema] of [['categories', Category, categoryInput], ['attributes', Attribute, attributeInput]]) {
  router.get('/api/admin/' + resource, async (req, res) => list(req, res, model, req.query.store === 'aura' ? await auraTaxonomyFilter(resource) : {}));
  const save = async (req, res) => {
    const data = schema.parse(req.body);
    const key = req.params.id ? id.parse(req.params.id) : null;
    if (resource === 'categories' && data.parent) {
      let parent = data.parent;
      const seen = new Set(key ? [key] : []);
      while (parent) {
        if (seen.has(String(parent))) fail(400, 'Category hierarchy cannot contain a cycle.');
        seen.add(String(parent));
        const p = await Category.findById(parent);
        if (!p) fail(400, 'Parent category not found.');
        parent = p.parent;
      }
    }
    const document = key ? await model.findByIdAndUpdate(key, data, {
      runValidators: true,
      returnDocument: 'after'
    }) : await model.create(data);
    if (!document) fail(404, 'Record not found.');
    await audit(req.user._id, 'save', resource, document._id);
    res.status(key ? 200 : 201).json(document);
  };
  router.post('/api/admin/' + resource, save);
  router.put('/api/admin/' + resource + '/:id', save);
  router.delete('/api/admin/' + resource + '/:id', async (req, res) => {
    const document = await model.findByIdAndUpdate(id.parse(req.params.id), {
      $set: {
        active: false
      }
    }, {
      returnDocument: 'after'
    });
    if (!document) fail(404, 'Record not found.');
    await audit(req.user._id, 'archive', resource, document._id);
    res.json(document);
  });
}
router.get('/api/products/:id/reviews', async (req, res) => {
  const product = id.parse(req.params.id);
  const reviews = await Review.find({
    product,
    status: 'approved'
  }).select('name rating title body createdAt').sort({
    createdAt: -1
  }).limit(50);
  res.json(reviews);
});
router.post('/api/products/:id/reviews', auth, async (req, res) => {
  const product = id.parse(req.params.id),
    data = z.object({
      rating: z.number().int().min(1).max(5),
      title: z.string().trim().min(2).max(150),
      body: z.string().trim().min(10).max(2000)
    }).parse(req.body);
  if (!(await Order.exists({
    user: req.user._id,
    status: {
      $in: ['Delivered', 'Returned']
    },
    'items.product': product
  }))) fail(403, 'Only customers with a delivered purchase can review this product.');
  const record = await Review.findOneAndUpdate({
    user: req.user._id,
    product
  }, {
    $set: {
      ...data,
      name: req.user.name,
      status: 'pending'
    }
  }, {
    upsert: true,
    returnDocument: 'after'
  });
  res.status(201).json(record);
});
router.get('/api/admin/reviews', (req, res) => list(req, res, Review));
router.put('/api/admin/reviews/:id', async (req, res) => {
  const data = z.object({
    status: z.enum(['approved', 'rejected', 'pending'])
  }).parse(req.body);
  const record = await Review.findByIdAndUpdate(id.parse(req.params.id), data, {
    returnDocument: 'after'
  });
  if (!record) fail(404, 'Review not found.');
  const stats = await Review.aggregate([{
    $match: {
      product: record.product,
      status: 'approved'
    }
  }, {
    $group: {
      _id: null,
      rating: {
        $avg: '$rating'
      },
      count: {
        $sum: 1
      }
    }
  }]);
  await Product.updateOne({
    _id: record.product
  }, {
    $set: {
      rating: stats[0]?.rating || 0,
      reviewCount: stats[0]?.count || 0
    }
  });
  await audit(req.user._id, 'moderate', 'reviews', record._id);
  res.json(record);
});
router.get('/api/account/notifications', auth, (req, res) => list(req, res, Notification, {
  user: req.user._id
}));
router.put('/api/account/notifications/:id', auth, async (req, res) => {
  const record = await Notification.findOneAndUpdate({
    _id: id.parse(req.params.id),
    user: req.user._id
  }, {
    $set: {
      read: true
    }
  }, {
    returnDocument: 'after'
  });
  if (!record) fail(404, 'Notification not found.');
  res.json(record);
});
router.get('/api/account/returns', auth, (req, res) => list(req, res, ReturnRequest, {
  user: req.user._id
}));
router.post('/api/account/returns', auth, async (req, res) => {
  const data = z.object({
    order: id,
    itemIndex: z.number().int().min(0),
    quantity: z.number().int().min(1).max(10),
    type: z.enum(['return', 'exchange']),
    reason: z.string().trim().min(10).max(2000),
    images: z.array(image).max(5).default([]),
    replacementSku: z.string().max(100).default('')
  }).parse(req.body);
  res.status(201).json(await requestReturn(req.user, data));
});
router.post('/api/account/returns/:id/cancel', auth, async (req, res) => {
  const record = await ReturnRequest.findOneAndUpdate({
    _id: id.parse(req.params.id),
    user: req.user._id,
    status: {
      $in: ['Requested', 'Approved']
    }
  }, {
    $set: {
      status: 'Cancelled'
    },
    $push: {
      history: {
        status: 'Cancelled',
        date: new Date()
      }
    }
  }, {
    returnDocument: 'after'
  });
  if (!record) fail(400, 'This request cannot be cancelled.');
  res.json(record);
});
router.post('/api/account/evidence', auth, upload.single('image'), async (req, res) => {
  if (!req.file) fail(400, 'Choose a PNG, JPEG or WebP.');
  const head = (await fs.readFile(req.file.path)).subarray(0, 12);
  if (!(head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || head.subarray(0, 3).equals(Buffer.from([255, 216, 255])) || head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP')) {
    await fs.unlink(req.file.path);
    fail(400, 'Invalid image.');
  }
  res.status(201).json({
    src: await storeImage(req.file)
  });
});
router.get('/api/admin/returns', (req, res) => list(req, res, ReturnRequest));
router.put('/api/admin/returns/:id', async (req, res) => {
  const data = z.object({
    status: z.string().max(50),
    notes: z.string().max(2000).default(''),
    replacementTracking: z.string().max(150).optional(),
    pickupDate: z.iso.datetime().optional()
  }).parse(req.body);
  res.json(await updateReturn(req.user._id, id.parse(req.params.id), data));
});
router.get('/api/admin/inventory', (req, res) => list(req, res, InventoryTransaction));
router.post('/api/admin/inventory', async (req, res) => {
  const d = z.object({
    product: id,
    sku: z.string().min(1).max(100),
    delta: z.number().int().min(-100000).max(100000).refine(v => v !== 0),
    reason: z.string().trim().min(5).max(300)
  }).parse(req.body);
  const session = await mongoose.startSession();
  let p;
  try {
    await session.withTransaction(async () => {
      p = await Product.findOneAndUpdate({
        _id: d.product,
        variants: {
          $elemMatch: {
            sku: d.sku,
            stock: {
              $gte: Math.max(0, -d.delta)
            }
          }
        }
      }, {
        $inc: {
          'variants.$.stock': d.delta,
          __v: 1
        }
      }, {
        session,
        returnDocument: 'after'
      });
      if (!p) fail(409, 'Variant not found or stock would become negative.');
      await InventoryTransaction.create([{
        ...d,
        actor: req.user._id
      }], {
        session
      });
    });
  } finally {
    await session.endSession();
  }
  await audit(req.user._id, 'adjust', 'inventory', d.product, {
    sku: d.sku,
    delta: d.delta
  });
  res.json(p);
});
router.get('/api/admin/audit', (req, res) => list(req, res, AuditLog));
router.get('/api/admin/refunds', (req, res) => list(req, res, Refund));
router.post('/api/admin/refunds', async (req, res) => {
  const d = z.object({
    order: id,
    reason: z.string().min(10).max(500)
  }).parse(req.body);
  res.json(await processRefund(req.user._id, d.order, d.reason));
});
router.post('/api/admin/refunds/manual', async (req, res) => {
  const d = z.object({
    order: id,
    reference: z.string().trim().min(5).max(150),
    reason: z.string().min(10).max(500)
  }).parse(req.body);
  res.json(await processRefund(req.user._id, d.order, d.reason, {
    manualReference: d.reference
  }));
});
router.post('/api/admin/returns/:id/refund', async (req, res) => {
  const record = await ReturnRequest.findById(id.parse(req.params.id));
  if (!record) fail(404, 'Request not found.');
  const d = z.object({
    reference: z.string().trim().min(5).max(150).optional()
  }).parse(req.body);
  res.json(await processRefund(req.user._id, record.order, 'Refund for approved return ' + record._id, {
    returnId: record._id,
    manualReference: d.reference
  }));
});
router.post('/api/orders/:id/retry', auth, async (req, res) => {
  const order = await Order.findOne({
    _id: id.parse(req.params.id),
    user: req.user._id,
    paymentStatus: 'pending',
    status: {
      $ne: 'Cancelled'
    }
  });
  if (!order || order.payment.expiresAt && order.payment.expiresAt < new Date()) fail(400, 'This payment window expired. Place a new order.');
  res.json({
    order,
    payment: await beginPayment(order, req.user)
  });
});
router.get('/api/account/refunds', auth, async (req, res) => {
  const orders = await Order.find({
    user: req.user._id
  }).select('_id');
  await list(req, res, Refund, {
    order: {
      $in: orders.map(o => o._id)
    }
  });
});
const permissions = ['dashboard', 'products', 'orders', 'rentals', 'customers', 'coupons', 'media', 'carriers', 'messages', 'subscribers', 'categories', 'attributes', 'inventory', 'returns', 'reviews', 'reports', 'refunds'];
router.get('/api/admin/staff', async (req, res) => res.json({
  items: await User.find({
    role: 'staff'
  }).select('name email permissions disabled'),
  permissions
}));
router.post('/api/admin/staff', async (req, res) => {
  const d = z.object({
    name: z.string().min(2).max(100),
    email,
    password: z.string().min(12).max(128),
    permissions: z.array(z.enum(permissions)).max(30)
  }).parse(req.body);
  const user = await User.create({
    ...d,
    password: undefined,
    passwordHash: await bcrypt.hash(d.password, 12),
    role: 'staff'
  });
  await audit(req.user._id, 'create', 'staff', user._id);
  res.status(201).json(publicUser(user));
});
router.put('/api/admin/staff/:id', async (req, res) => {
  const d = z.object({
    disabled: z.boolean(),
    permissions: z.array(z.enum(permissions)).max(30)
  }).parse(req.body);
  const user = await User.findOneAndUpdate({
    _id: id.parse(req.params.id),
    role: 'staff'
  }, {
    $set: d,
    $inc: {
      sessionVersion: 1
    }
  }, {
    returnDocument: 'after'
  });
  if (!user) fail(404, 'Staff member not found.');
  await audit(req.user._id, 'update', 'staff', user._id);
  res.json(publicUser(user));
});
router.put('/api/admin/customers/:id/status', async (req, res) => {
  const d = z.object({
    disabled: z.boolean()
  }).parse(req.body);
  const user = await User.findOneAndUpdate({
    _id: id.parse(req.params.id),
    role: 'customer'
  }, {
    $set: d,
    $inc: {
      sessionVersion: 1
    }
  }, {
    returnDocument: 'after'
  });
  if (!user) fail(404, 'Customer not found.');
  await audit(req.user._id, 'status', 'customers', user._id);
  res.json(publicUser(user));
});
router.get('/api/admin/reports', async (req, res) => {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const from = req.query.from ? new Date(date.parse(req.query.from)) : new Date(Date.now() - 30 * 86400000),
    to = req.query.to ? new Date(date.parse(req.query.to) + 'T23:59:59.999Z') : new Date();
  if (!Number.isFinite(+from) || !Number.isFinite(+to) || from > to) fail(400, 'Choose a valid date range.');
  const orders = await Order.find({
    ...(req.query.store === 'aura' ? { 'items.product': { $in: await Product.distinct('_id', { brand: 'Aura Jewels' }) } } : {}),
    createdAt: {
      $gte: from,
      $lte: to
    }
  }).lean();
  const paid = orders.filter(o => o.paymentStatus === 'paid');
  const sold = new Map();
  for (const o of paid) for (const i of o.items) sold.set(i.name, (sold.get(i.name) || 0) + i.quantity);
  res.json({
    from,
    to,
    orders: orders.length,
    revenue: paid.reduce((s, o) => s + o.total, 0),
    tax: paid.reduce((s, o) => s + (o.tax || 0), 0),
    refunded: orders.filter(o => o.paymentStatus === 'refunded').reduce((s, o) => s + o.total, 0),
    bestSellers: [...sold].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, quantity]) => ({
      name,
      quantity
    })),
    transactions: orders.map(o => ({
      id: o._id,
      number: o.number,
      total: o.total,
      method: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      status: o.status,
      createdAt: o.createdAt
    })),
    lowStock: await Product.find({
      ...(req.query.store === 'aura' ? { brand: 'Aura Jewels' } : {}), active: true,
      variants: {
        $elemMatch: {
          stock: {
            $lt: 5
          }
        }
      }
    }).select('name variants')
  });
});
router.get('/api/orders/:id/invoice', auth, async (req, res) => {
  const order = await Order.findOne({
    _id: id.parse(req.params.id),
    ...(req.user.role === 'admin' ? {} : {
      user: req.user._id
    })
  });
  if (!order) fail(404, 'Order not found.');
  const site = (await Setting.findOne({
    key: 'site'
  }))?.value || {};
  res.type('html').set('Cache-Control', 'no-store').send(invoiceHtml(order, site));
});
router.post('/api/admin/refunds/:id/refresh', async (req, res) => res.json(await syncRefund(req.user._id, id.parse(req.params.id))));
router.post('/api/orders/:id/cancellation-request', auth, async (req, res) => {
  const d = z.object({
    reason: z.string().trim().min(10).max(500)
  }).parse(req.body);
  const order = await Order.findOne({
    _id: id.parse(req.params.id),
    user: req.user._id,
    paymentStatus: 'paid',
    status: {
      $in: ['Pending', 'Confirmed', 'Processing', 'Packed']
    }
  });
  if (!order) fail(400, 'This order is not eligible for a cancellation request.');
  const record = await Refund.findOneAndUpdate({
    key: 'order-' + order._id
  }, {
    $setOnInsert: {
      key: 'order-' + order._id,
      order: order._id,
      requestedBy: req.user._id,
      amount: order.total,
      reason: d.reason,
      provider: order.paymentMethod,
      status: 'requested'
    }
  }, {
    upsert: true,
    returnDocument: 'after'
  });
  await audit(req.user._id, 'cancellation.request', 'orders', order._id);
  res.status(201).json(record);
});
router.get('/api/admin/customers/:id', async (req, res) => {
  const user = await User.findOne({
    _id: id.parse(req.params.id),
    role: 'customer'
  });
  if (!user) fail(404, 'Customer not found.');
  res.json({
    user: publicUser(user),
    disabled: user.disabled,
    orders: await Order.find({
      user: user._id
    }).sort({
      createdAt: -1
    }).limit(100)
  });
});
export default router;
