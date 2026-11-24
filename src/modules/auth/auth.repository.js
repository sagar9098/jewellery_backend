import { AuthIdentity as User } from './auth.model.js';
export const findByEmail = (email, {
  withPassword = false
} = {}) => withPassword ? User.findOne({
  email
}).select('+passwordHash') : User.findOne({
  email
});
export const createUser = data => User.create(data);
