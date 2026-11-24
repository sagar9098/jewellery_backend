import { Router } from 'express';
import * as controller from './product.controller.js';
import { auth, admin, safeId, loginLimit, upload } from '../../shared/helpers/controller-context.js';
const router = Router();
router.get("/api/products", controller.handle1);
router.get("/api/products/:slug", controller.handle2);
export default router;
