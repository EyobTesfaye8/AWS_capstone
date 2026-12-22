import fs from 'node:fs/promises';
import path from 'node:path';
import { closePool, withTransaction } from './pool';
import { logger } from '../utils/logger.util';
import { hashPassword } from '../utils/password.util';

const DEMO_USERS = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Demo Farmer',
    email: 'farmer@demo.local',
    role: 'farmer',
    passwordEnv: 'DEMO_FARMER_PASSWORD',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Demo Agronomist',
    email: 'agronomist@demo.local',
    role: 'agronomist',
    passwordEnv: 'DEMO_AGRONOMIST_PASSWORD',
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    name: 'Demo Admin',
    email: 'admin@demo.local',
    role: 'admin',
    passwordEnv: 'DEMO_ADMIN_PASSWORD',
  },
] as const;

async function runSeed(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run demo seed script in production');
  }

  const demoSql = await fs.readFile(path.join(__dirname, 'seeds', 'seed_demo_data.sql'), 'utf8');

  await withTransaction(async (client) => {
    for (const user of DEMO_USERS) {
      const plainPassword = process.env[user.passwordEnv] || 'DemoPass123!';
      const passwordHash = await hashPassword(plainPassword);
      await client.query(
        `
        INSERT INTO users (id, name, email, password_hash, role)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (id) DO NOTHING
        `,
        [user.id, user.name, user.email, passwordHash, user.role],
      );
    }

    await client.query(demoSql);
  });

  logger.info('Demo seed data applied (skipped existing rows)');
}

runSeed()
  .then(async () => {
    await closePool();
  })
  .catch(async (err) => {
    logger.error({ err }, 'Seed failed');
    await closePool().catch(() => undefined);
    process.exit(1);
  });
