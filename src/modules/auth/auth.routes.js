import { Router } from 'express';
import * as controller from './auth.controller.js';
import { auth, admin, safeId, loginLimit, upload } from '../../shared/helpers/controller-context.js';
const router = Router();
router.post("/api/auth/register", loginLimit, controller.register);
router.post("/api/auth/login", loginLimit, controller.login);
router.post("/api/auth/logout", controller.logout);
router.get("/api/auth/me", auth, controller.me);
export default router;
