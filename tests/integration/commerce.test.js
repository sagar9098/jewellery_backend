import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import {connectDatabase,closeDatabase} from '../../src/config/database.js';
import {seedDatabase} from '../../src/shared/seeds/catalog.seed.js';
import {app} from '../../src/app.js';
import {Product,User,Order,Setting} from '../../src/models.js';
import {rentalPeriod} from '../../src/modules/orders/orders.service.js';
import {getSessionCookieOptions} from '../../src/config/session.js';
const customer=request.agent(app),admin=request.agent(app);let products,carrier,customerId;
const address={name:'Sagar Patel',phone:'9876543210',line1:'123, Green Park, Andheri',line2:'',city:'Mumbai',state:'Maharashtra',pincode:'400053'};
test('production cross-site cookies are secure; local development remains same-site',()=>{
 assert.deepEqual(getSessionCookieOptions({productionMode:true}),{httpOnly:true,secure:true,sameSite:'none',path:'/'});
 assert.deepEqual(getSessionCookieOptions({productionMode:false}),{httpOnly:true,secure:false,sameSite:'lax',path:'/'});
 assert.equal(getSessionCookieOptions({productionMode:true,sameSite:'lax'}).secure,true);
 assert.equal(getSessionCookieOptions({productionMode:false,sameSite:'none'}).secure,true);
 assert.throws(()=>getSessionCookieOptions({sameSite:'invalid'}));
});
before(async()=>{await connectDatabase({test:true});await seedDatabase();await Promise.all([User.init(),Product.init(),Order.init()]);let r=await customer.post('/api/auth/login').send({email:'sagar@example.com',password:'Sagar@1234'});assert.equal(r.status,200);customerId=r.body.id;r=await admin.post('/api/auth/login').send({email:'admin@noore.local',password:'NooreStudio!2026'});assert.equal(r.status,200);products=(await request(app).get('/api/products')).body.products;carrier=(await request(app).get('/api/carriers')).body[0]},{timeout:120000});
after(async()=>{await closeDatabase()});
test('protects admin data and never returns password hashes or integration secrets',async()=>{assert.equal((await request(app).get('/api/admin/products')).status,401);assert.equal((await customer.get('/api/admin/products')).status,403);const me=await customer.get('/api/auth/me');assert.equal(me.status,200);assert.equal(me.body.passwordHash,undefined);assert.equal((await request(app).get('/api/health')).body.ok,true);const site=(await request(app).get('/api/site')).body;assert.ok(site.logoSvg.startsWith('<svg'));assert.ok(site.theme.accent)});
test('signup ignores a submitted admin role and validates account fields',async()=>{const email='new-customer@example.com';const result=await request(app).post('/api/auth/register').send({name:'New Customer',email,password:'GoodPassword123!',role:'admin'});assert.equal(result.status,201);assert.equal(result.body.role,'customer');assert.equal((await request(app).post('/api/auth/register').send({name:'A',email:'invalid',password:'short'})).status,400)});
test('quotes canonical server prices, discounts, carrier fees and serviceability',async()=>{let r=await admin.post('/api/admin/carriers').send({name:'Test Courier',enabled:true,fee:120,freeAbove:0,minDays:2,maxDays:4,cod:true,pincodePrefixes:['400'],trackingUrl:'https://example.com/track/{tracking}'});assert.equal(r.status,201);const courier=r.body;const p=products[0],items=[{product:p._id,size:'M',quantity:1,price:1}];r=await customer.post('/api/checkout/quote').send({items,coupon:'WELCOME10',carrierId:courier._id,pincode:'400053'});assert.equal(r.status,200);assert.equal(r.body.subtotal,p.price);assert.equal(r.body.shipping,120);assert.equal(r.body.discount,Math.min(Math.round(p.price*.1),2500));assert.equal(r.body.total,p.price-r.body.discount+120);r=await customer.post('/api/checkout/quote').send({items,carrierId:courier._id,pincode:'500001'});assert.equal(r.status,400);assert.equal((await customer.post('/api/checkout/quote').send({items,coupon:'NOTREAL'})).status,400)});
test('creates an idempotent COD order and cancellation restores stock exactly once',async()=>{const p=products[0],stock=(await Product.findById(p._id)).variants.find(v=>v.size==='M').stock;const data={items:[{product:p._id,size:'M',quantity:2}],address,carrierId:carrier._id,paymentMethod:'cod',requestId:crypto.randomUUID()};let r=await customer.post('/api/orders').send(data);assert.equal(r.status,201,JSON.stringify(r.body));const order=r.body.order;assert.equal(order.total,p.price*2);const again=await customer.post('/api/orders').send(data);assert.equal(again.status,201);assert.equal(again.body.order._id,order._id);assert.equal((await Product.findById(p._id)).variants.find(v=>v.size==='M').stock,stock-2);r=await customer.post('/api/orders/'+order._id+'/cancel').send({});assert.equal(r.status,200);assert.equal((await Product.findById(p._id)).variants.find(v=>v.size==='M').stock,stock);await customer.post('/api/orders/'+order._id+'/cancel').send({});assert.equal((await Product.findById(p._id)).variants.find(v=>v.size==='M').stock,stock)});
test('rental quotes include duration and deposit; concurrent overlapping bookings cannot overbook',async()=>{const p=await Product.create({name:'Limited Rental',slug:'limited-rental',price:10000,compareAt:12000,category:'Bridal',offerType:'both',rental:{price:500,deposit:2000,minDays:3,maxDays:14},images:['/assets/images/hq/pink-product.png'],variants:[{size:'M',stock:1}]});const start=new Date(Date.now()+7*86400000).toISOString().slice(0,10),end=new Date(Date.now()+10*86400000).toISOString().slice(0,10);const item={product:String(p._id),size:'M',quantity:1,mode:'rent',startDate:start,endDate:end};let r=await customer.post('/api/checkout/quote').send({items:[item],carrierId:carrier._id,pincode:address.pincode});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.subtotal,1500);assert.equal(r.body.depositAmount,2000);assert.equal(r.body.total,3500);const orderData={items:[item],address,carrierId:carrier._id,paymentMethod:'cod'};const results=await Promise.all([customer.post('/api/orders').send({...orderData,requestId:crypto.randomUUID()}),customer.post('/api/orders').send({...orderData,requestId:crypto.randomUUID()})]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);assert.equal((await Product.findById(p._id)).variants[0].stock,1);const order=results.find(r=>r.status===201).body.order;assert.equal(order.items[0].rentalDays,3);r=await customer.post('/api/checkout/quote').send({items:[{product:String(p._id),size:'M',quantity:1}],carrierId:carrier._id});assert.equal(r.status,409);await customer.post('/api/orders/'+order._id+'/cancel').send({});r=await customer.post('/api/checkout/quote').send({items:[item],carrierId:carrier._id});assert.equal(r.status,200)});
test('rejects past, invalid and out-of-policy rental dates',()=>{assert.throws(()=>rentalPeriod('2020-01-01','2020-01-05',{minDays:3,maxDays:14}));const start=new Date(Date.now()+7*86400000).toISOString().slice(0,10),end=new Date(Date.now()+8*86400000).toISOString().slice(0,10);assert.throws(()=>rentalPeriod(start,end,{minDays:3,maxDays:14}));assert.throws(()=>rentalPeriod('bad','bad',{minDays:3,maxDays:14}))});
test('dynamic branding and SVG validation persist; credentials are encrypted and redacted',async()=>{const settings=(await admin.get('/api/admin/settings')).body;let r=await admin.put('/api/admin/settings').send({...settings.site,brand:'Test Studio'});assert.equal(r.status,200,JSON.stringify(r.body));assert.equal((await request(app).get('/api/site')).body.brand,'Test Studio');r=await admin.put('/api/admin/settings').send({...settings.site,logoSvg:'<svg><script>alert(1)</script></svg>'});assert.equal(r.status,400);r=await admin.put('/api/admin/integrations').send({stripeWebhookSecret:'whsec_local_test'});assert.equal(r.status,200);const secret=(await Setting.findOne({key:'integrations'})).value.stripeWebhookSecret;assert.notEqual(secret,'whsec_local_test');const publicSettings=(await admin.get('/api/admin/settings')).body;assert.equal(publicSettings.integrations.stripeWebhookSecret,true);assert.ok(!JSON.stringify(publicSettings).includes('whsec_local_test'))});
test('Stripe webhooks require valid signatures and exact order amounts, and replay safely',async()=>{const order=await Order.create({number:'WEBHOOK-TEST',user:customerId,requestId:crypto.randomUUID(),items:[],address,total:100,paymentMethod:'stripe',status:'Processing'});const send=async(amount,signature=true)=>{const body=JSON.stringify({type:'checkout.session.completed',data:{object:{metadata:{orderId:String(order._id)},payment_status:'paid',payment_intent:'pi_test',amount_total:amount,currency:'inr'}}});const timestamp=Math.floor(Date.now()/1000),sig=crypto.createHmac('sha256','whsec_local_test').update(timestamp+'.'+body).digest('hex');return request(app).post('/api/webhooks/stripe').set('Content-Type','application/json').set('stripe-signature',`t=${timestamp},v1=${signature?sig:'0'.repeat(64)}`).send(body)};assert.equal((await send(10000,false)).status,400);assert.equal((await send(1)).status,400);assert.equal((await send(10000)).status,200);assert.equal((await send(10000)).status,200);const updated=await Order.findById(order._id);assert.equal(updated.paymentStatus,'paid');assert.equal(updated.timeline.filter(t=>t.status==='Payment received').length,1)});
test('missing payment credentials never produce a fake successful online checkout',async()=>{const p=products[0];const r=await customer.post('/api/orders').send({items:[{product:p._id,size:'M',quantity:1}],address,carrierId:carrier._id,paymentMethod:'razorpay',requestId:crypto.randomUUID()});assert.equal(r.status,400)});
test('Razorpay order creation and captured-payment verification use canonical amounts and signatures',async()=>{const originalFetch=globalThis.fetch;const site=(await admin.get('/api/admin/settings')).body.site;await admin.put('/api/admin/integrations').send({razorpayKeyId:'rzp_test_key',razorpayKeySecret:'test_razorpay_secret'});await admin.put('/api/admin/settings').send({...site,paymentProvider:'razorpay'});const p=products[0];let calls=0;globalThis.fetch=async(url,options)=>{calls++;if(url.endsWith('/v1/orders')){const body=JSON.parse(options.body);assert.equal(body.amount,p.price*100);assert.equal(body.currency,'INR');return new Response(JSON.stringify({id:'order_test_123'}),{status:200})}assert.ok(url.endsWith('/v1/payments/pay_test_123'));return new Response(JSON.stringify({id:'pay_test_123',order_id:'order_test_123',amount:p.price*100,currency:'INR',status:'captured'}),{status:200})};try{const payload={items:[{product:p._id,size:'M',quantity:1}],address,carrierId:carrier._id,paymentMethod:'razorpay',requestId:crypto.randomUUID(),expectedTotal:p.price};let r=await customer.post('/api/orders').send(payload);assert.equal(r.status,201,JSON.stringify(r.body));const order=r.body.order;assert.equal(r.body.payment.key,'rzp_test_key');assert.ok(!JSON.stringify(r.body).includes('test_razorpay_secret'));const signature=crypto.createHmac('sha256','test_razorpay_secret').update('order_test_123|pay_test_123').digest('hex');r=await customer.post('/api/orders/'+order._id+'/verify').send({razorpay_order_id:'order_test_123',razorpay_payment_id:'pay_test_123',razorpay_signature:'0'.repeat(64)});assert.equal(r.status,400);r=await customer.post('/api/orders/'+order._id+'/verify').send({razorpay_order_id:'order_test_123',razorpay_payment_id:'pay_test_123',razorpay_signature:signature});assert.equal(r.status,200);assert.equal(r.body.paymentStatus,'paid');assert.equal(calls,2)}finally{globalThis.fetch=originalFetch;await admin.put('/api/admin/settings').send(site)}});
test('Cloudinary uploads are signed server-side and persist only the returned HTTPS asset URL',async()=>{const originalFetch=globalThis.fetch;await admin.put('/api/admin/integrations').send({cloudinaryCloudName:'test-cloud',cloudinaryApiKey:'test-key',cloudinaryApiSecret:'test-cloud-secret'});globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.cloudinary.com/v1_1/test-cloud/image/upload');const form=options.body;const signed=['folder','public_id','timestamp'].map(k=>k+'='+form.get(k)).join('&');assert.equal(form.get('signature'),crypto.createHash('sha1').update(signed+'test-cloud-secret').digest('hex'));assert.equal(form.get('api_key'),'test-key');assert.ok(form.get('file') instanceof Blob);return new Response(JSON.stringify({secure_url:'https://res.cloudinary.com/test-cloud/image/upload/noore/test.png'}),{status:200})};try{const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1kAAAAASUVORK5CYII=','base64');const r=await admin.post('/api/admin/media').field('kind','model').field('name','Test Cutout').attach('image',png,{filename:'cutout.png',contentType:'image/png'});assert.equal(r.status,201,JSON.stringify(r.body));assert.equal(r.body.src,'https://res.cloudinary.com/test-cloud/image/upload/noore/test.png');assert.equal(r.body.kind,'model')}finally{globalThis.fetch=originalFetch}});

test('production seed uploads all image assets, migrates references and reuses completed uploads',async()=>{
 const originalFetch=globalThis.fetch;
 const product=await Product.findOne({slug:'floral-pink-lehenga'});
 await Product.updateOne({_id:product._id},{$set:{price:13777,'variants.0.stock':17}});
 let calls=0;
 globalThis.fetch=async(url,options)=>{
  calls++;
  assert.equal(url,'https://api.cloudinary.com/v1_1/test-cloud/image/upload');
  const form=options.body;
  assert.equal(form.get('overwrite'),'false');
  const signed=['folder','overwrite','public_id','timestamp'].map(k=>k+'='+form.get(k)).join('&');
  assert.equal(form.get('signature'),crypto.createHash('sha1').update(signed+'test-cloud-secret').digest('hex'));
  return new Response(JSON.stringify({secure_url:'https://res.cloudinary.com/test-cloud/image/upload/noore/'+form.get('public_id')+'.png'}),{status:200});
 };
 try{
  await seedDatabase({cloudinary:true});
  assert.equal(calls,36);
  const updated=await Product.findById(product._id);
  assert.equal(updated.price,13777);assert.equal(updated.variants[0].stock,17);
  for(const p of await Product.find({slug:{$in:['floral-pink-lehenga','royal-red-bridal-lehenga','designer-ivory-lehenga','lavender-party-wear','maroon-wedding-lehenga','peach-designer-lehenga','heritage-red-silk-lehenga','ivory-garden-lehenga']}})){
   assert.ok(p.images.every(src=>src.startsWith('https://res.cloudinary.com/')));
   assert.ok(p.studio.background.startsWith('https://res.cloudinary.com/'));
   assert.ok(p.studio.model.startsWith('https://res.cloudinary.com/'));
  }
  const site=(await request(app).get('/api/site')).body;
  assert.equal(Object.keys(site.mediaUrls).length,36);
  assert.ok(site.mediaUrls['/assets/aura/bloom-ring.png'].startsWith('https://res.cloudinary.com/'));
  assert.ok(site.hero.image.startsWith('https://res.cloudinary.com/'));
  assert.ok(!JSON.stringify(site).includes('test-cloud-secret'));
  const order=await Order.findOne({'items.0.image':{$exists:true}});
  assert.ok(order.items.every(item=>item.image.startsWith('https://res.cloudinary.com/')));
  await seedDatabase({cloudinary:true});
  assert.equal(calls,36);
 }finally{globalThis.fetch=originalFetch}
});

test('public seed images can be embedded by a separately hosted storefront',async()=>{
 const image=await request(app).get('/assets/images/hq/pink-product.png').set('Origin','https://lehengas.vercel.app');
 assert.equal(image.status,200);
 assert.match(image.headers['content-type'],/^image\/png/);
 assert.equal(image.headers['cross-origin-resource-policy'],'cross-origin');
 const apiResponse=await request(app).get('/api/health');
 assert.equal(apiResponse.headers['cross-origin-resource-policy'],'same-origin');
});

test('admin manages community stories and website/product SEO; draft quotes stay private',async()=>{
 const original=(await admin.get('/api/admin/settings')).body.site;
 const socialProof={enabled:true,heading:'Your stories',audienceCount:400000,audienceLabel:'women',subtitle:'Celebrations to remember',testimonials:[{name:'Published customer',location:'Jaipur',quote:'A beautiful celebration outfit.',rating:5,image:'',published:true},{name:'Draft customer',location:'',quote:'Draft feedback',rating:4,image:'',published:false}]};
 const seo={title:'Bridal Lehengas',description:'Buy and rent designer styles',image:'https://res.cloudinary.com/test/preview.png',noIndex:false};
 try{
  const navigation=[{label:'Home',to:'/',enabled:true},{label:'Rentals',to:'/rent',enabled:true}];
  let result=await admin.put('/api/admin/settings').send({...original,socialProof,seo,navigation});assert.equal(result.status,200,JSON.stringify(result.body));
  assert.deepEqual((await request(app).get('/api/site')).body.navigation,navigation);
  assert.equal((await admin.put('/api/admin/settings').send({...original,navigation:[{label:'Bad',to:'//external.example',enabled:true}]})).status,400);
  const site=(await request(app).get('/api/site')).body;assert.deepEqual(site.seo,seo);assert.equal(site.socialProof.audienceCount,400000);assert.equal(site.socialProof.testimonials.length,1);assert.equal(site.socialProof.testimonials[0].name,'Published customer');
  assert.equal((await admin.get('/api/admin/settings')).body.site.socialProof.testimonials.length,2);
  assert.equal((await admin.put('/api/admin/settings').send({...original,socialProof:{...socialProof,audienceCount:-1}})).status,400);
  const p=(await admin.get('/api/admin/products')).body.find(p=>p.slug==='floral-pink-lehenga');
  result=await admin.put('/api/admin/products/'+p._id).send({...p,seo});assert.equal(result.status,200,JSON.stringify(result.body));
  assert.deepEqual((await request(app).get('/api/products/'+p.slug)).body.seo,seo);
  assert.equal((await customer.put('/api/admin/settings').send({...original,seo})).status,403);
 }finally{await admin.put('/api/admin/settings').send(original)}
});
