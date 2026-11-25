import mongoose from 'mongoose';
import { Product } from '../../models.js';
import { InventoryTransaction, AuditLog } from '../operations/operations.model.js';
import { productInput } from './product.validation.js';
import { fail } from '../../middlewares/auth.middleware.js';
export async function saveAdminProduct(actor, id, body) {
  const data = productInput.parse(body),
    session = await mongoose.startSession();
  let output;
  try {
    await session.withTransaction(async () => {
      const existing = id ? await Product.findById(id).session(session) : null;
      if (id && !existing) fail(404, 'Product not found.');
      if (existing && Number.isInteger(body.__v) && body.__v !== existing.__v) fail(409, 'This product changed while you were editing. Reload it before saving.');
      const before = new Map((existing?.variants || []).map(v => [v.sku || v.size, v.stock]));
      output = existing || new Product();
      Object.assign(output, data);
      await output.save({
        session
      });
      const records = output.variants.map(v => ({
        product: output._id,
        sku: v.sku,
        size: v.size,
        delta: v.stock - (before.get(v.sku) || 0),
        reason: existing ? 'admin product edit' : 'initial inventory',
        actor
      })).filter(v => v.delta !== 0);
      if (records.length) await InventoryTransaction.create(records, {
        session,
        ordered: true
      });
      await AuditLog.create([{
        actor,
        action: existing ? 'update' : 'create',
        resource: 'products',
        resourceId: String(output._id),
        details: {
          name: output.name
        }
      }], {
        session
      });
    });
  } finally {
    await session.endSession();
  }
  return output;
}
