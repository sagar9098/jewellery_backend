import { User } from './user.model.js';
export const withPassword = id => User.findById(id).select('+passwordHash');
export const save = user => user.save();
