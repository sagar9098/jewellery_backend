import { z, bcrypt, Product, User, Order, Coupon, Setting, Media, Carrier, Subscriber, Message, auth, admin, sessionCookie, publicUser, encrypt, cleanSvg, fail, publicPayments, integrations, beginPayment, verifyRazorpay, refreshStripe, calculateCart, createOrder, changeOrderStatus, loginLimit, id, email, address, image, transform, productInput, carrierInput, safeId, cartInput, couponInput, uploads, upload } from '../../shared/helpers/controller-context.js';
export const getCarriers = async (req, res) => {
  const pin = String(req.query.pincode || '');
  const list = await Carrier.find({
    enabled: true
  });
  res.json(list.filter(c => !pin || !c.pincodePrefixes.length || c.pincodePrefixes.some(p => pin.startsWith(p))));
};
