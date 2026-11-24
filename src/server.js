import { connectDatabase, closeDatabase } from './config/database.js';
import { seedDatabase } from './shared/seeds/catalog.seed.js';
import { config, production } from './config/env.js';
import { expireReservations } from './modules/orders/orders.service.js';
import { app } from './app.js';
await connectDatabase();
if (!production) console.log('Development seed:', await seedDatabase());
const timer = setInterval(() => expireReservations().catch(console.error), 60000);
timer.unref();
const server = app.listen(config.port, process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1'), () => console.log(`Nooré API ready: http://localhost:${config.port} | credentials: .local/demo-credentials.json`));
async function shutdown() {
  clearInterval(timer);
  server.close();
  await closeDatabase();
  process.exit(0);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
