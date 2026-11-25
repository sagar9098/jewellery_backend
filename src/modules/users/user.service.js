import bcrypt from 'bcryptjs';
import * as repository from './user.repository.js';
import { fail } from '../../middlewares/auth.middleware.js';
import { Product } from '../products/product.model.js';
export async function updateProfile(user, data) {
  if (data.phone !== undefined && data.phone !== user.phone) user.phoneVerified = false;
  Object.assign(user, data);
  return repository.save(user);
}
export async function updatePassword(userId, data) {
  const user = await repository.withPassword(userId);
  if (!(await bcrypt.compare(data.currentPassword, user.passwordHash))) fail(400, 'Current password is incorrect.');
  user.passwordHash = await bcrypt.hash(data.password, 12);
  user.sessionVersion = (user.sessionVersion || 0) + 1;
  await repository.save(user);
  return user;
}
export async function saveBag(user, data) {
  if (data.phone !== undefined && data.phone !== user.phone) user.phoneVerified = false;
  Object.assign(user, data);
  await repository.save(user);
}
export const wishlist = user => Product.find({
  _id: {
    $in: user.wishlist
  },
  active: true
});
