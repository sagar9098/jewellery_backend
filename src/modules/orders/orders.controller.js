import { z, bcrypt, Product, User, Order, Coupon, Setting, Media, Carrier, Subscriber, Message, auth, admin, sessionCookie, publicUser, encrypt, cleanSvg, fail, publicPayments, integrations, beginPayment, verifyRazorpay, refreshStripe, calculateCart, createOrder, changeOrderStatus, loginLimit, id, email, address, image, transform, productInput, carrierInput, safeId, cartInput, couponInput, uploads, upload } from '../../shared/helpers/controller-context.js';
export const postCheckoutQuote = async (req, res) => {
  const d = cartInput.parse(req.body);
  const {
    carrierCod,
    ...quote
  } = await calculateCart(d.items, d.coupon, d.carrierId, d.pincode);
  res.json(quote);
};
export const postOrders = async (req, res) => {
  const d = cartInput.extend({
    address,
    billingAddress: address.optional(),
    paymentMethod: z.enum(['cod', 'razorpay', 'stripe']),
    expectedTotal: z.number().int().nonnegative().optional(),
    requestId: z.string().uuid()
  }).parse(req.body);
  const payments = await publicPayments();
  if (d.paymentMethod === 'cod' && !payments.codEnabled) fail(400, 'Cash on delivery is not available.');
  if (d.paymentMethod !== 'cod' && (payments.provider !== d.paymentMethod || !payments[d.paymentMethod + 'Configured'])) fail(400, 'This payment method is unavailable.');
  const order = await createOrder(req.user, d);
  let payment = {
    provider: order.paymentMethod
  };
  try {
    if (order.paymentStatus !== 'paid' && order.status !== 'Cancelled') payment = await beginPayment(order, req.user);
  } catch (e) {
    if (order.paymentMethod !== 'cod' && e.status !== 409) await changeOrderStatus(order._id, 'Cancelled', {
      notes: 'Payment setup failed; stock released.'
    });
    throw e;
  }
  req.user.cart = [];
  await req.user.save();
  res.status(201).json({
    order,
    payment
  });
};
export const getOrders = async (req, res) => res.json(await Order.find({
  user: req.user._id
}).sort({
  createdAt: -1
}));
export const getOrdersById = async (req, res) => {
  let o = await Order.findOne({
    _id: req.params.id,
    ...(req.user.role === 'admin' ? {} : {
      user: req.user._id
    })
  });
  if (!o) fail(404, 'Order not found.');
  if (o.paymentMethod === 'stripe' && o.paymentStatus === 'pending' && o.status !== 'Cancelled' && req.query.refresh === 'true') o = await refreshStripe(o);
  res.json(o);
};
export const postOrdersByIdVerify = async (req, res) => {
  const o = await Order.findOne({
    _id: req.params.id,
    user: req.user._id
  });
  if (!o) fail(404, 'Order not found.');
  const payload = z.object({
    razorpay_payment_id: z.string().max(100),
    razorpay_order_id: z.string().max(100),
    razorpay_signature: z.string().max(128)
  }).parse(req.body);
  res.json(await verifyRazorpay(o, payload));
};
export const postOrdersByIdCancel = async (req, res) => {
  const o = await Order.findOne({
    _id: req.params.id,
    user: req.user._id
  });
  if (!o) fail(404, 'Order not found.');
  res.json(await changeOrderStatus(o._id, 'Cancelled'));
};
