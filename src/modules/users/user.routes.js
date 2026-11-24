import { Router } from 'express';
import * as controller from './user.controller.js';
import { auth, admin, safeId, loginLimit, upload } from '../../shared/helpers/controller-context.js';
const router = Router();
router.put("/api/account", auth, controller.handle1);
router.put("/api/account/password", auth, controller.handle2);
router.put("/api/account/bag", auth, controller.handle3);
router.get("/api/account/wishlist", auth, controller.handle4);
export default router;
