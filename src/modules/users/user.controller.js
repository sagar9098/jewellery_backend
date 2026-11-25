import * as service from './user.service.js';
import { profileSchema, passwordSchema, bagSchema } from './user.validation.js';
import { publicUser, sessionCookie } from '../../middlewares/auth.middleware.js';
export async function handle1(req, res) {
  res.json(publicUser(await service.updateProfile(req.user, profileSchema.parse(req.body))));
}
export async function handle2(req, res) {
  const updated = await service.updatePassword(req.user._id, passwordSchema.parse(req.body));
  sessionCookie(res, updated);
  res.json({
    ok: true
  });
}
export async function handle3(req, res) {
  await service.saveBag(req.user, bagSchema.parse(req.body));
  res.json({
    ok: true
  });
}
export async function handle4(req, res) {
  res.json(await service.wishlist(req.user));
}
