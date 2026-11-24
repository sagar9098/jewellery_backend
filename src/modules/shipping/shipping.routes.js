import { Router } from 'express';
import * as controller from './shipping.controller.js';
import { auth, admin, safeId, loginLimit, upload } from '../../shared/helpers/controller-context.js';
const router = Router();
router.get("/api/carriers", controller.getCarriers);
export default router;
