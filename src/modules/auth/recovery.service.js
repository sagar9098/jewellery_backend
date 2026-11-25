import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { User, Order } from '../../models.js';
import { AuthToken } from '../operations/operations.model.js';
import { config, ROOT, production } from '../../config/env.js';
import { fail, equalHex } from '../../middlewares/auth.middleware.js';
export async function sendMail(to, subject, text) {
  if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM,
        to: [to],
        subject,
        text
      }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) fail(503, 'Email delivery is temporarily unavailable. Please try again later.');
    return;
  }
  if (production) fail(503, 'Email delivery is not configured. Contact the studio.');
  await fs.mkdir(path.join(ROOT, '.local', 'outbox'), {
    recursive: true
  });
  await fs.writeFile(path.join(ROOT, '.local', 'outbox', crypto.randomUUID() + '.json'), JSON.stringify({
    to,
    subject,
    text,
    createdAt: new Date()
  }, null, 2));
}
const hash = value => crypto.createHmac('sha256', config.jwtSecret).update(value).digest('hex');
export async function requestReset(email) {
  if (production && (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM)) fail(503, 'Email delivery is not configured. Contact the studio.');
  const user = await User.findOne({
    email,
    guest: {
      $ne: true
    },
    disabled: {
      $ne: true
    }
  });
  if (!user) return;
  const token = crypto.randomBytes(32).toString('hex');
  await AuthToken.deleteMany({
    user: user._id,
    purpose: 'reset'
  });
  const record = await AuthToken.create({
    user: user._id,
    purpose: 'reset',
    hash: hash(token),
    expiresAt: new Date(Date.now() + 30 * 60000)
  });
  try {
    await sendMail(user.email, 'Reset your studio password', `Reset your password: ${config.clientUrl}/reset-password?token=${token}\nThis link expires in 30 minutes. If you did not request this, ignore this email.`);
  } catch (error) {
    await record.deleteOne();
    throw error;
  }
}
export async function resetPassword(token, password) {
  const claimed = await AuthToken.findOneAndUpdate({
    purpose: 'reset',
    hash: hash(token),
    usedAt: null,
    expiresAt: {
      $gt: new Date()
    }
  }, {
    $set: {
      usedAt: new Date()
    }
  }, {
    returnDocument: 'after'
  });
  if (!claimed) fail(400, 'This reset link is invalid or has expired.');
  await User.updateOne({
    _id: claimed.user
  }, {
    $set: {
      passwordHash: await bcrypt.hash(password, 12)
    },
    $inc: {
      sessionVersion: 1
    }
  });
}
export async function requestVerification(user) {
  if (user.emailVerified) return;
  const code = String(crypto.randomInt(100000, 1000000));
  await AuthToken.deleteMany({
    user: user._id,
    purpose: 'verify'
  });
  const record = await AuthToken.create({
    user: user._id,
    purpose: 'verify',
    hash: hash(user._id + ':' + code),
    expiresAt: new Date(Date.now() + 10 * 60000)
  });
  try {
    await sendMail(user.contactEmail || user.email, 'Verify your email', `Your email verification code is ${code}. It expires in 10 minutes.`);
  } catch (error) {
    await record.deleteOne();
    throw error;
  }
}
export async function verifyEmail(user, code) {
  const record = await AuthToken.findOneAndUpdate({
    user: user._id,
    purpose: 'verify',
    usedAt: null,
    expiresAt: {
      $gt: new Date()
    },
    attempts: {
      $lt: 5
    }
  }, {
    $inc: {
      attempts: 1
    }
  }, {
    returnDocument: 'after'
  });
  if (!record || !equalHex(record.hash, hash(user._id + ':' + code))) fail(400, 'Invalid or expired code. Request a new code after five unsuccessful attempts.');
  const consumed = await AuthToken.updateOne({
    _id: record._id,
    usedAt: null
  }, {
    $set: {
      usedAt: new Date()
    }
  });
  if (!consumed.modifiedCount) fail(400, 'This code has already been used.');
  user.emailVerified = true;
  await user.save();
  return user;
}
export async function requestGuestAccess(email, number) {
  if (production && (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM)) fail(503, 'Email delivery is not configured. Contact the studio.');
  const candidates = await User.find({
    guest: true,
    contactEmail: email,
    disabled: {
      $ne: true
    }
  }).select('_id');
  const order = await Order.findOne({
    number,
    user: {
      $in: candidates.map(u => u._id)
    }
  });
  if (!order) return;
  const user = await User.findById(order.user),
    token = crypto.randomBytes(32).toString('hex');
  const record = await AuthToken.create({
    user: user._id,
    purpose: 'guest',
    hash: hash(token),
    expiresAt: new Date(Date.now() + 30 * 60000)
  });
  try {
    await sendMail(email, 'Access your guest order', `Open your guest order: ${config.clientUrl}/guest-orders?token=${token}\nThis link expires in 30 minutes.`);
  } catch (error) {
    await record.deleteOne();
    throw error;
  }
}
export async function consumeGuestAccess(token) {
  const record = await AuthToken.findOneAndUpdate({
    purpose: 'guest',
    hash: hash(token),
    usedAt: null,
    expiresAt: {
      $gt: new Date()
    }
  }, {
    $set: {
      usedAt: new Date()
    }
  }, {
    returnDocument: 'after'
  });
  if (!record) fail(400, 'This access link is invalid or has expired.');
  const user = await User.findOne({
    _id: record.user,
    guest: true,
    disabled: {
      $ne: true
    }
  });
  if (!user) fail(400, 'Guest order access is unavailable.');
  return user;
}
