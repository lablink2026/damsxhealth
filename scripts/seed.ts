import { runSeed } from '../src/db/bootstrap';

export { runSeed };

if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  runSeed().catch((err) => {
    console.error('Seed script error:', err);
    process.exit(1);
  });
}
