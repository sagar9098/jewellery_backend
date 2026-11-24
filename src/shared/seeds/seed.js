import { connectDatabase, closeDatabase } from '../../config/database.js';
import { seedDatabase } from './catalog.seed.js';
try {
  await connectDatabase();
  console.log('Seed complete:', await seedDatabase({
    force: process.argv.includes('--reset-catalog')
  }));
} finally {
  await closeDatabase();
}
