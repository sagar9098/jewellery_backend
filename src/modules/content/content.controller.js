import { mongoose, fs, path, crypto, ROOT, config, production, z, bcrypt, Product, User, Order, Coupon, Setting, Media, Carrier, Subscriber, Message, auth, admin, sessionCookie, publicUser, encrypt, cleanSvg, fail, publicPayments, integrations, beginPayment, verifyRazorpay, refreshStripe, calculateCart, createOrder, changeOrderStatus, loginLimit, id, email, address, image, transform, productInput, carrierInput, safeId, cartInput, couponInput, uploads, upload } from '../../shared/helpers/controller-context.js';
export const getHealth = (req, res) => res.json({
  ok: mongoose.connection.readyState === 1,
  service: 'noore-api'
});
export const getSite = async (req, res) => {
  const setting = await Setting.findOne({
    key: 'site'
  });
  res.json({
    ...setting?.value,
    socialProof: setting?.value?.socialProof ? { ...setting.value.socialProof, testimonials: (setting.value.socialProof.testimonials || []).filter(t => t.published) } : { enabled: true, heading: 'What women love about us', audienceCount: 400000, audienceLabel: 'women', subtitle: 'Beautiful outfits. Unforgettable celebrations.', testimonials: [] },
    mediaUrls: Object.fromEntries(Object.entries((await Setting.findOne({ key: 'seed-cloudinary-media' }).lean())?.value?.files || {}).map(([source, asset]) => [source, asset.url])),
    payments: await publicPayments()
  });
};
export const postNewsletter = async (req, res) => {
  const data = z.object({
    email
  }).parse(req.body);
  await Subscriber.updateOne({
    email: data.email
  }, {
    $setOnInsert: data
  }, {
    upsert: true
  });
  res.json({
    message: 'You’re part of the Nooré family. Thank you for joining!'
  });
};
export const postContact = async (req, res) => {
  const data = z.object({
    name: z.string().trim().min(2).max(100),
    email,
    message: z.string().trim().min(10).max(4000)
  }).parse(req.body);
  await Message.create(data);
  res.status(201).json({
    message: 'Your message has reached our studio. We’ll be in touch.'
  });
};
