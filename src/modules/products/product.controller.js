import { listProducts, getProduct } from './product.service.js';
export async function handle1(req, res) {
  res.json(await listProducts(req.query));
}
export async function handle2(req, res) {
  res.json(await getProduct(req.params.slug));
}
