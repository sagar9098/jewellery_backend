import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { integrations } from '../payments/payments.service.js';
import { decrypt, fail } from '../../middlewares/auth.middleware.js';
import { production } from '../../config/env.js';
export async function cloudinaryCredentials() {
  const keys = await integrations();
  const cloud = keys.cloudinaryCloudName ? decrypt(keys.cloudinaryCloudName) : process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = keys.cloudinaryApiKey ? decrypt(keys.cloudinaryApiKey) : process.env.CLOUDINARY_API_KEY;
  const secret = keys.cloudinaryApiSecret ? decrypt(keys.cloudinaryApiSecret) : process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !apiKey || !secret) fail(503, 'Configure Cloudinary in admin integrations before uploading production images.');
  if (!/^[a-zA-Z0-9_-]+$/.test(cloud)) fail(400, 'Cloudinary cloud name is invalid.');
  return { cloud, apiKey, secret };
}
export async function uploadCloudinary(filePath, name = 'noore-asset', { publicId } = {}) {
  const { cloud, apiKey, secret } = await cloudinaryCredentials();
  const parameters = {
    folder: 'noore',
    public_id: publicId || name.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 100) + '-' + crypto.randomUUID().slice(0, 8),
    timestamp: String(Math.floor(Date.now() / 1000))
  };
  if (publicId) parameters.overwrite = 'false';
  const signed = Object.keys(parameters).sort().map(k => k + '=' + parameters[k]).join('&');
  const signature = crypto.createHash('sha1').update(signed + secret).digest('hex');
  const body = new FormData();
  for (const [k, v] of Object.entries(parameters)) body.set(k, v);
  body.set('api_key', apiKey);
  body.set('signature', signature);
  body.set('file', new Blob([await fs.readFile(filePath)]), name);
  const response = await fetch('https://api.cloudinary.com/v1_1/' + cloud + '/image/upload', {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json();
  if (!response.ok || !/^https:\/\//.test(data.secure_url || '')) fail(502, 'Cloudinary upload failed. Check the account credentials and storage limits.');
  return data.secure_url;
}
export async function storeImage(file) {
  const keys = await integrations(),
    configured = !!(keys.cloudinaryCloudName && keys.cloudinaryApiKey && keys.cloudinaryApiSecret) || !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
  if (production || configured) {
    try {
      return await uploadCloudinary(file.path, file.filename);
    } finally {
      await fs.unlink(file.path).catch(() => {});
    }
  }
  return '/uploads/' + file.filename;
}
