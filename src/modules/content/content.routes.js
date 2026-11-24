import { Router } from 'express';
import * as controller from './content.controller.js';
import { auth, admin, safeId, loginLimit, upload } from '../../shared/helpers/controller-context.js';
const router = Router();
router.get("/api/health", controller.getHealth);
router.get("/api/site", controller.getSite);
router.post("/api/newsletter", controller.postNewsletter);
router.post("/api/contact", controller.postContact);
export default router;
