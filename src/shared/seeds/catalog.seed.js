import bcrypt from 'bcryptjs';
import defaultExperience from './experience.json' with { type: 'json' };
import { Product, User, Order, Coupon, Setting, Media, Carrier } from '../../models.js';
import { config, ROOT, production } from '../../config/env.js';
import fs from 'node:fs';
import path from 'node:path';
import { prepareSeedMedia, migrateSeedMedia } from './media.seed.js';
import { ensureCatalogMetadata } from '../../modules/operations/catalog.service.js';
export const seedCatalog = [['floral-pink-lehenga', 'Floral Pink Lehenga', 12999, 16999, 'Party Wear', 'Pink', '#ed99b5', 'Net', 'pink-product', 'New', 'pink'], ['royal-red-bridal-lehenga', 'Royal Red Bridal Lehenga', 24999, 29999, 'Bridal', 'Red', '#a51629', 'Silk', 'red-product', 'Best Seller', 'red'], ['designer-ivory-lehenga', 'Designer Ivory Lehenga', 18999, 22999, 'Designer', 'Ivory', '#e4cfab', 'Silk', 'ivory-product', 'Trending', 'ivory'], ['lavender-party-wear', 'Lavender Party Wear', 14999, 18999, 'Party Wear', 'Lavender', '#bda9d8', 'Net', 'lavender-product', '', 'lavender'], ['maroon-wedding-lehenga', 'Maroon Wedding Lehenga', 20999, 25999, 'Reception', 'Maroon', '#6f162c', 'Velvet', 'maroon-product', '', 'maroon'], ['peach-designer-lehenga', 'Peach Designer Lehenga', 15999, 19999, 'Designer', 'Pink', '#ecb3b0', 'Georgette', 'pink-product', '', 'pink'], ['heritage-red-silk-lehenga', 'Heritage Red Silk Lehenga', 28999, 34999, 'Bridal', 'Red', '#a51629', 'Silk', 'red-product', '', 'red'], ['ivory-garden-lehenga', 'Ivory Garden Lehenga', 21999, 26999, 'Reception', 'Ivory', '#e4cfab', 'Georgette', 'ivory-product', '', 'ivory']];
export async function seedDatabase({
  force = false, cloudinary = production, demoAccounts = !production && process.env.SEED_DEMO_ACCOUNTS !== 'false'
} = {}) {
  if (!config.adminPassword) throw new Error('Set ADMIN_PASSWORD before seeding a production database.');
  const mediaUrls = cloudinary ? await prepareSeedMedia() : {};
  if (cloudinary) await migrateSeedMedia(mediaUrls);
  const image = name => mediaUrls['/assets/images/hq/' + name + '.png'] || '/assets/images/hq/' + name + '.png';
  const layer = name => mediaUrls['/assets/images/layers/' + name + '.png'] || '/assets/images/layers/' + name + '.png';
  const auraSite = await Setting.exists({ key: 'site', 'value.brand': 'Aura Jewels' });
  let admin = await User.findOne({
    email: config.adminEmail
  });
  if (!admin) admin = await User.create({
    name: auraSite ? 'Aura Jewels Studio' : 'Noor\u00e9 Studio',
    email: config.adminEmail,
    passwordHash: await bcrypt.hash(config.adminPassword, 12),
    role: 'admin'
  });
  if (auraSite && admin.role === 'admin' && ['Noor\u00e9 Studio', 'Noor\u00c3\u00a9 Studio'].includes(admin.name)) {
    admin.name = 'Aura Jewels Studio';
    await admin.save();
  }
  let customer = demoAccounts ? await User.findOne({
    email: 'sagar@example.com'
  }) : null;
  if (demoAccounts && !customer) customer = await User.create({
    name: 'Sagar Patel',
    email: 'sagar@example.com',
    passwordHash: await bcrypt.hash('Sagar@1234', 12),
    phone: '9876543210',
    addresses: [{
      name: 'Sagar Patel',
      phone: '9876543210',
      line1: '123, Green Park, Andheri',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400053'
    }]
  });
  for (let i = 0; i < seedCatalog.length; i++) {
    const [slug, name, price, compareAt, category, color, colorHex, fabric, photo, badge, model] = seedCatalog[i];
    const data = {
      offerType: i === 6 ? 'rent' : i < 5 ? 'both' : 'sale',
      rental: {
        price: Math.round(price * .12),
        deposit: Math.round(price * .25),
        minDays: 3,
        maxDays: 14
      },
      slug,
      name,
      price,
      compareAt,
      category,
      color,
      colorHex,
      fabric,
      images: [image(photo), ...(category === 'Bridal' ? [image('bridal-detail-photo'), image('category-red-model')] : [])],
      badge,
      featured: i < 5,
      active: true,
      rating: 4.8 - i % 3 * .1,
      reviewCount: [1200, 132, 980, 720, 1100, 241, 89, 153][i],
      description: `${name} brings together exquisite craftsmanship and timeless elegance. Delicate floral embroidery, a beautifully flared silhouette and a softly draped dupatta make every moment feel special. Thoughtfully finished for comfort and an unforgettable celebration.`,
      details: [`Colour: ${color}`, `Fabric: ${fabric}`, 'Set includes lehenga, blouse and dupatta', 'Semi-stitched; custom fitting available', 'Intricate hand-finished embroidery'],
      care: 'Dry clean only. Store in a soft muslin cover away from direct sunlight.',
      variants: ['S', 'M', 'L', 'XL', 'XXL'].map((size, j) => ({
        size,
        stock: 12 + (i + j) % 7
      })),
      studio: {
        background: layer('palace-background'),
        model: layer(model + '-model'),
        garment: '',
        pose: 'original',
        layers: []
      }
    };
    await Product.updateOne({
      slug,
      offerType: {
        $exists: false
      }
    }, {
      $set: {
        offerType: data.offerType,
        rental: data.rental
      }
    });
    await Product.updateOne({
      slug
    }, force ? {
      $set: data
    } : {
      $setOnInsert: data
    }, {
      upsert: true
    });
  }
  await Coupon.updateOne({
    code: 'WELCOME10'
  }, {
    $setOnInsert: {
      code: 'WELCOME10',
      percent: 10,
      minimum: 1000,
      maxDiscount: 2500,
      active: true
    }
  }, {
    upsert: true
  });
  const content = {
    experience: defaultExperience,
    commerce: {returnDays:7,returnsEnabled:true,exchangeEnabled:true,taxRate:0,taxIncluded:false,maintenance:false,maintenanceMessage:'Our studio is taking a short break. Please check back soon.',notifyOrderUpdates:true,emailOrderUpdates:false,gstin:''},
    seo: { title: '', description: 'Discover bridal, designer and party wear lehengas to buy or rent. Find your perfect celebration style.', image: '', noIndex: false },
    socialProof: { enabled: true, heading: 'What women love about us', audienceCount: 400000, audienceLabel: 'women', subtitle: 'Beautiful outfits. Unforgettable celebrations.', testimonials: [] },
    logoSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M8 29 4 12l10 8 6-14 6 14 10-8-4 17Z M9 34h22" fill="none" stroke="#ad8c51" stroke-width="2" stroke-linejoin="round"/></svg>',
    theme: {
      accent: '#691027',
      background: '#fff6f2'
    },
    paymentProvider: 'cod',
    codEnabled: true,
    brand: 'Nooré',
    tagline: 'The Lehenga Studio',
    announcement: '✦ Free Shipping on Orders Above ₹999   |   Easy Returns ✦',
    hero: {
      eyebrow: 'Step into Elegance',
      title: 'Premium Lehenga\nCollection',
      subtitle: 'Timeless Beauty. Unmatched Grace.',
      image: image('home-hero-photo'),
      background: layer('palace-background'),
      foreground: layer('hero-model'),
      layered: false,
      cta: 'Explore Collection',
      link: '/collections'
    },
    categories: [{
      name: 'Luxury Pastel Pink',
      subtitle: 'Party Wear • Mehendi • Engagement',
      image: image('category-pink-model'),
      color: '#f4c1cc',
      filter: 'Pink'
    }, {
      name: 'Royal Red & Gold',
      subtitle: 'Bridal Collection • Wedding Reception',
      image: image('category-red-model'),
      color: '#69090e',
      filter: 'Red'
    }, {
      name: 'Minimal Ivory Luxury',
      subtitle: 'Designer Collection • Contemporary',
      image: image('category-ivory-model'),
      color: '#f2ddcb',
      filter: 'Ivory'
    }],
    contact: {
      email: 'hello@noore.studio',
      phone: '+91 98765 43210',
      address: 'Nooré Studio, Jaipur, Rajasthan, India'
    },
    shippingThreshold: 999,
    shippingFee: 99,
    instagram: 'https://www.instagram.com/'
  };
  for (const [name, fee, minDays, maxDays, trackingUrl] of [['Delhivery', 79, 3, 5, 'https://www.delhivery.com/track/package/{tracking}'], ['India Post Speed Post', 49, 5, 8, 'https://www.indiapost.gov.in/'], ['Blue Dart', 149, 2, 4, 'https://www.bluedart.com/tracking']]) await Carrier.updateOne({
    name
  }, {
    $setOnInsert: {
      name,
      enabled: true,
      fee,
      freeAbove: 999,
      minDays,
      maxDays,
      cod: true,
      pincodePrefixes: [],
      trackingUrl
    }
  }, {
    upsert: true
  });
  await Setting.updateOne({
    key: 'site'
  }, force && !auraSite ? {
    $set: {
      value: content
    }
  } : {
    $setOnInsert: {
      value: content
    }
  }, {
    upsert: true
  });
  const savedSite = await Setting.findOne({
    key: 'site'
  });
  savedSite.value = {
    ...(!auraSite && content),
    ...savedSite.value,
    theme: {
      ...content.theme,
      ...savedSite.value.theme
    },
    hero: {
      ...content.hero,
      ...savedSite.value.hero
    }
  };
  savedSite.markModified('value');
  await savedSite.save();
  for (const p of seedCatalog) await Media.updateOne({
    src: image(p[8])
  }, {
    $setOnInsert: {
      name: p[1],
      src: image(p[8]),
      kind: 'photo',
      alt: p[1]
    }
  }, {
    upsert: true
  });
  for (const [name, kind] of [['palace-background', 'background'], ['hero-model', 'model'], ['pink-model', 'model'], ['red-model', 'model'], ['ivory-model', 'model'], ['lavender-model', 'model'], ['maroon-model', 'model'], ['pink-garment', 'garment']]) await Media.updateOne({
    src: layer(name)
  }, {
    $setOnInsert: {
      name: name.replaceAll('-', ' '),
      src: layer(name),
      kind,
      alt: name.replaceAll('-', ' ')
    }
  }, {
    upsert: true
  });
  const products = await Product.find().sort({
    createdAt: 1
  });
  if (customer && !customer.wishlist.length) {
    customer.wishlist = products.slice(0, 4).map(p => p._id);
    await customer.save();
  }
  if (customer && !(await Order.exists({
    user: customer._id
  }))) {
    for (let i = 0; i < 4; i++) {
      const p = products[i],
        date = new Date(Date.now() - (i + 1) * 86400000 * 7),
        status = ['Processing', 'Shipped', 'Delivered', 'Delivered'][i];
      await Order.create({
        number: 'NOOR' + (10234 + i),
        user: customer._id,
        requestId: 'seed-' + i,
        items: [{
          product: p._id,
          name: p.name,
          slug: p.slug,
          image: p.images[0],
          size: 'M',
          quantity: 1,
          price: p.price
        }],
        address: customer.addresses[0].toObject(),
        subtotal: p.price,
        discount: 0,
        shipping: 0,
        total: p.price,
        status,
        paymentStatus: status === 'Delivered' ? 'paid' : 'pending',
        tracking: i === 1 ? 'NOORE-TRACK-10235' : '',
        timeline: [{
          status: 'Processing',
          date
        }, {
          status,
          date: new Date(date.getTime() + 86400000)
        }],
        createdAt: date
      });
    }
  }
  if (demoAccounts) fs.writeFileSync(path.join(ROOT, '.local', 'demo-credentials.json'), JSON.stringify({
    admin: {
      email: config.adminEmail,
      password: process.env.ADMIN_PASSWORD ? 'Use ADMIN_PASSWORD from your environment' : config.adminPassword
    },
    customer: {
      email: 'sagar@example.com',
      password: 'Sagar@1234'
    }
  }, null, 2));
  await ensureCatalogMetadata();
  return {
    products: await Product.countDocuments(),
    adminEmail: admin.email
  };
}
