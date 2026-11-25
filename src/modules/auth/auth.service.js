import bcrypt from 'bcryptjs';
import * as repository from './auth.repository.js';
import { fail } from '../../middlewares/auth.middleware.js';
export async function registerCustomer(data) {
  if (await repository.findByEmail(data.email)) fail(409, 'An account already exists with this email.');
  return repository.createUser({
    name: data.name,
    email: data.email,
    passwordHash: await bcrypt.hash(data.password, 12)
  });
}
export async function authenticate(data) {
  const user = await repository.findByEmail(data.email, {
    withPassword: true
  });
  if (!user || user.disabled || user.guest || !(await bcrypt.compare(data.password, user.passwordHash))) fail(401, 'Email or password is incorrect.');
  return user;
}
