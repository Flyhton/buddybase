import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { adminAccounts } from '../src/db/schema.js';

const email = (process.argv[2] ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
if (!email) {
  console.error('Usage: pnpm --filter @kidsplace/server admin:reset-2fa <email>');
  process.exit(1);
}

const [admin] = await db.select().from(adminAccounts).where(eq(adminAccounts.email, email));
if (!admin) {
  console.error(`Admin-Konto nicht gefunden: ${email}`);
  process.exit(1);
}

await db.update(adminAccounts)
  .set({ totpSecret: null, totpEnabled: false, totpRecoveryCodes: [] })
  .where(eq(adminAccounts.id, admin.id));

console.log(`2FA für ${email} zurückgesetzt. Beim nächsten Login neu einrichten.`);
process.exit(0);
