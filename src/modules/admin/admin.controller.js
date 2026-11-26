import { audit } from '../operations/operations.service.js';
import { saveAdminProduct } from '../products/product.admin.service.js';
import { storeImage } from '../media/media.service.js';
import { experienceInput } from '../settings/experience.validation.js';
import { seoInput, socialProofInput } from '../../shared/utils/seo.validation.js';
import { mongoose, fs, path, crypto, ROOT, config, production, z, bcrypt, Product, User, Order, Coupon, Setting, Media, Carrier, Subscriber, Message, auth, admin, sessionCookie, publicUser, encrypt, cleanSvg, fail, publicPayments, integrations, beginPayment, verifyRazorpay, refreshStripe, calculateCart, createOrder, changeOrderStatus, loginLimit, id, email, address, image, transform, productInput, carrierInput, safeId, cartInput, couponInput, uploads, upload } from '../../shared/helpers/controller-context.js';
export const getAdminDashboard = async (req, res) => {
  const orderFilter={};
  const productFilter = req.query.store === 'aura' ? { brand: 'Aura Jewels' } : {};
  if (req.query.store === 'aura') orderFilter['items.product'] = { $in: await Product.distinct('_id', productFilter) };
  for(const [key,operator] of [['from','$gte'],['to','$lte']])if(req.query[key]){const value=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).parse(req.query[key]);orderFilter.createdAt={...orderFilter.createdAt,[operator]:new Date(value+(key==='to'?'T23:59:59.999Z':'T00:00:00.000Z'))};}
  if (Object.values(orderFilter.createdAt || {}).some(d => !Number.isFinite(d.getTime()))) fail(400, 'Choose valid dates.');
  if(orderFilter.createdAt?.$gte>orderFilter.createdAt?.$lte)fail(400,'Choose a valid date range.');
  const [orders, products, customers, recent, lowStock, subscribers] = await Promise.all([Order.find(orderFilter), Product.countDocuments({
    ...productFilter, active: true
  }), User.countDocuments({
    role: 'customer'
  }), Order.find(orderFilter).populate('user', 'name email').sort({
    createdAt: -1
  }).limit(6), Product.find({
    ...productFilter, active: true,
    variants: {
      $elemMatch: {
        stock: {
          $lt: 5
        }
      }
    }
  }).limit(8), Subscriber.countDocuments()]);
  const paid = orders.filter(o => o.paymentStatus === 'paid');
  const sales = Array.from({
    length: 7
  }, (_, i) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - i));
    const key = date.toISOString().slice(0, 10);
    return {
      date: key,
      label: date.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short'
      }),
      revenue: paid.filter(o => o.createdAt.toISOString().startsWith(key)).reduce((s, o) => s + o.total, 0)
    };
  });
  res.json({
    revenue: paid.reduce((s, o) => s + o.total, 0),
    orders: orders.length,
    products,
    customers,
    subscribers,
    recent,
    lowStock,
    sales,
    pending: orders.filter(o => o.status === 'Processing').length
  });
};
export const getAdminProducts = async (req, res) => res.json(await Product.find(req.query.store === 'aura' ? { brand: 'Aura Jewels' } : {}).sort({
  createdAt: -1
}));
export const postAdminProducts = async (req, res) => res.status(201).json(await saveAdminProduct(req.user._id, null, req.body));
export const putAdminProductsById = async (req, res) => res.json(await saveAdminProduct(req.user._id, req.params.id, req.body));
export const deleteAdminProductsById = async (req, res) => {
  await Product.updateOne({
    _id: req.params.id
  }, {
    $set: {
      active: false
    }
  });
  res.json({
    ok: true
  });
};
export const getAdminOrders = async (req, res) => {
  const filter = req.query.store === 'aura'
    ? { 'items.product': { $in: await Product.distinct('_id', { brand: 'Aura Jewels' }) } }
    : {};
  res.json(await Order.find(filter).populate('user', 'name email').sort({ createdAt: -1 }));
};
export const putAdminOrdersById = async (req, res) => {
  const d = z.object({
    status: z.enum(['Pending', 'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Returned', 'Cancelled']),
    tracking: z.string().max(150).optional(),
    notes: z.string().max(2000).optional(),
    carrierId: id.optional()
  }).parse(req.body);
  const extra = {};
  if (d.tracking !== undefined) extra.tracking = d.tracking;
  if (d.notes !== undefined) extra.notes = d.notes;
  if (d.carrierId) {
    const c = await Carrier.findById(d.carrierId);
    if (!c) fail(400, 'Carrier not found.');
    Object.assign(extra, {
      carrier: c._id,
      carrierName: c.name,
      trackingUrl: c.trackingUrl
    });
  }
  const updated = await changeOrderStatus(req.params.id, d.status, extra);
  await audit(req.user._id,'status','orders',updated._id,{status:d.status});
  res.json(updated);
};
export const getAdminCustomers = async (req, res) => res.json(await User.find({
  role: 'customer'
}).select('-cart -wishlist').sort({
  createdAt: -1
}));
export const getAdminCoupons = async (req, res) => res.json(await Coupon.find().sort({
  createdAt: -1
}));
export const postAdminCoupons = async (req, res) => res.status(201).json(await Coupon.create(couponInput.parse(req.body)));
export const putAdminCouponsById = async (req, res) => res.json(await Coupon.findByIdAndUpdate(req.params.id, couponInput.parse(req.body), {
  returnDocument: 'after',
  runValidators: true
}));
export const getAdminCarriers = async (req, res) => res.json(await Carrier.find().sort({
  createdAt: 1
}));
export const postAdminCarriers = async (req, res) => res.status(201).json(await Carrier.create(carrierInput.parse(req.body)));
export const putAdminCarriersById = async (req, res) => res.json(await Carrier.findByIdAndUpdate(req.params.id, carrierInput.parse(req.body), {
  returnDocument: 'after',
  runValidators: true
}));
export const deleteAdminCarriersById = async (req, res) => {
  await Carrier.updateOne({
    _id: req.params.id
  }, {
    $set: {
      enabled: false
    }
  });
  res.json({
    ok: true
  });
};
export const getAdminSettings = async (req, res) => {
  const value = (await Setting.findOne({
    key: 'site'
  }))?.value || {};
  const keys = await integrations();
  res.json({
    site: value,
    integrations: Object.fromEntries(['razorpayKeyId', 'razorpayKeySecret', 'razorpayWebhookSecret', 'stripeSecretKey', 'stripeWebhookSecret', 'cloudinaryCloudName', 'cloudinaryApiKey', 'cloudinaryApiSecret'].map(k => [k, !!keys[k]]))
  });
};
export const putAdminSettings = async (req, res) => {
  const schema = z.object({
    commerce: z.object({ notifyOrderUpdates: z.boolean().optional(), emailOrderUpdates: z.boolean().optional(), returnDays: z.number().int().min(0).max(90), returnsEnabled: z.boolean(), exchangeEnabled: z.boolean(), taxRate: z.number().min(0).max(50), taxIncluded: z.boolean(), maintenance: z.boolean(), maintenanceMessage: z.string().max(500), gstin: z.string().max(30).optional() }).optional(),
    experience: experienceInput.optional(),
    seo: seoInput.optional(),
    socialProof: socialProofInput.optional(),
    navigation: z.array(z.object({ label: z.string().trim().min(1).max(40), to: z.string().regex(/^\/(?!\/)/).max(200), enabled: z.boolean() })).min(1).max(10).optional(),
    pages: z.record(z.string(), z.object({
      title: z.string().max(150),
      body: z.string().max(20000)
    })).optional(),
    brand: z.string().trim().min(2).max(60),
    tagline: z.string().max(100),
    logoSvg: z.string().max(30000),
    announcement: z.string().max(300),
    theme: z.object({
      accent: z.string().regex(/^#[a-f\d]{6}$/i),
      background: z.string().regex(/^#[a-f\d]{6}$/i)
    }),
    paymentProvider: z.enum(['cod', 'razorpay', 'stripe']),
    codEnabled: z.boolean(),
    hero: z.object({
      eyebrow: z.string().max(100),
      title: z.string().max(150),
      subtitle: z.string().max(200),
      image,
      background: image,
      foreground: image,
      layered: z.boolean(),
      cta: z.string().max(50),
      link: z.string().regex(/^\//).max(200)
    }),
    categories: z.array(z.object({
      name: z.string().max(100),
      subtitle: z.string().max(200),
      image,
      color: z.string().regex(/^#[a-f\d]{6}$/i),
      filter: z.string().max(50)
    })).min(1).max(6),
    contact: z.object({
      email,
      phone: z.string().max(30),
      address: z.string().max(300)
    }),
    shippingThreshold: z.number().int().min(0),
    shippingFee: z.number().int().min(0),
    instagram: z.url().refine(u => u.startsWith('https://'))
  });
  const data = schema.parse(req.body);
  data.logoSvg = cleanSvg(data.logoSvg);
  await Setting.updateOne({
    key: 'site'
  }, {
    $set: {
      value: data
    }
  }, {
    upsert: true
  });
  await audit(req.user._id,'update','settings','site');
  res.json(data);
};
export const putAdminIntegrations = async (req, res) => {
  const data = z.object({
    razorpayKeyId: z.string().max(300).optional(),
    razorpayKeySecret: z.string().max(300).optional(),
    razorpayWebhookSecret: z.string().max(300).optional(),
    stripeSecretKey: z.string().max(300).optional(),
    stripeWebhookSecret: z.string().max(300).optional(),
    cloudinaryCloudName: z.string().max(100).optional(),
    cloudinaryApiKey: z.string().max(300).optional(),
    cloudinaryApiSecret: z.string().max(300).optional()
  }).parse(req.body);
  const keys = await integrations();
  for (const [k, v] of Object.entries(data)) if (v?.trim()) keys[k] = encrypt(v.trim());
  await Setting.updateOne({
    key: 'integrations'
  }, {
    $set: {
      value: keys
    }
  }, {
    upsert: true
  });
  res.json({
    ok: true
  });
};
export const getAdminMessages = async (req, res) => res.json(await Message.find().sort({
  createdAt: -1
}));
export const putAdminMessagesByIdRead = async (req, res) => {
  await Message.updateOne({
    _id: req.params.id
  }, {
    $set: {
      read: true
    }
  });
  res.json({
    ok: true
  });
};
export const getAdminSubscribers = async (req, res) => res.json(await Subscriber.find().sort({
  createdAt: -1
}));
export const getAdminMedia = async (req, res) => res.json(await Media.find(req.query.store === 'aura' ? { legacySample: { $ne: true } } : {}).sort({
  createdAt: -1
}));
export const postAdminMedia = async (req, res) => {
  if (!req.file) fail(400, 'Choose a PNG, JPG or WebP image up to 10 MB.');
  const head = fs.readFileSync(req.file.path).subarray(0, 12);
  const valid = head.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || head.subarray(0, 3).equals(Buffer.from([255, 216, 255])) || head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP';
  if (!valid) {
    fs.unlinkSync(req.file.path);
    fail(400, 'The file is not a valid image.');
  }
  const kind = z.enum(['photo', 'background', 'model', 'garment', 'overlay']).parse(req.body.kind || 'photo');
  const stored = await storeImage(req.file);
  const media = await Media.create({
    name: String(req.body.name || req.file.originalname).slice(0, 100),
    src: stored,
    kind,
    alt: String(req.body.alt || '').slice(0, 200)
  });
  res.status(201).json(media);
};
