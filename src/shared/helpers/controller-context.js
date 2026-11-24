import { id, email, address, image, transform } from '../utils/validation.js';
export { id, email, address, image, transform };
import multer from 'multer';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ROOT, config, production } from '../../config/env.js';
import { Product, User, Order, Coupon, Setting, Media, Carrier, Subscriber, Message } from '../../models.js';
import { auth, admin, sessionCookie, publicUser, encrypt, cleanSvg, fail } from '../../middlewares/auth.middleware.js';
import { publicPayments, integrations, beginPayment, verifyRazorpay, refreshStripe, webhook } from '../../modules/payments/payments.service.js';
import { calculateCart, createOrder, changeOrderStatus } from '../../modules/orders/orders.service.js';
import { loginLimit } from '../../middlewares/rate-limit.middleware.js';
export { productInput } from '../../modules/products/product.validation.js';
import { productInput } from '../../modules/products/product.validation.js';
export { carrierInput } from '../../modules/shipping/carrier.validation.js';
import { carrierInput } from '../../modules/shipping/carrier.validation.js';
export const safeId = (req, res, next) => {
  if (req.params.id && !mongoose.isValidObjectId(req.params.id)) return next(Object.assign(new Error('Not found.'), {
    status: 404
  }));
  next();
};
export { cartInput } from '../../modules/orders/order.validation.js';
import { cartInput } from '../../modules/orders/order.validation.js';
export { couponInput } from '../../modules/coupons/coupon.validation.js';
import { couponInput } from '../../modules/coupons/coupon.validation.js';
export const uploads = path.join(ROOT, 'uploads');
fs.mkdirSync(uploads, {
  recursive: true
});
export const upload = multer({
  storage: multer.diskStorage({
    destination: uploads,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + ({
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp'
    }[file.mimetype] || ''))
  }),
  limits: {
    fileSize: 10 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => cb(null, ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype))
});
export { mongoose, fs, path, crypto, ROOT, config, production, z, bcrypt, Product, User, Order, Coupon, Setting, Media, Carrier, Subscriber, Message, auth, admin, sessionCookie, publicUser, encrypt, cleanSvg, fail, publicPayments, integrations, beginPayment, verifyRazorpay, refreshStripe, calculateCart, createOrder, changeOrderStatus, loginLimit };
