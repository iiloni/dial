/**
 * Idempotent development fixtures, chosen by `DIAL_SEED_PROFILE`. There are no tables to
 * fill yet, so every profile leaves the database alone.
 */
const profile = process.env.DIAL_SEED_PROFILE ?? 'none';

if (!['none', 'basic', 'demo'].includes(profile)) {
  throw new Error(`Unknown DIAL_SEED_PROFILE "${profile}". Use none, basic or demo.`);
}
console.log(`Nothing to seed for the ${profile} profile yet`);
