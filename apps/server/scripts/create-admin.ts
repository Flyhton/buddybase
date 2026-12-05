import { db } from '../src/db/client.js';
import { adminAccounts } from '../src/db/schema.js';
import { hashSecret, id, now } from '../src/crypto.js';

const email = (process.argv[2] ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
const password = process.argv[3] ?? process.env.ADMIN_PASSWORD ?? '';
const role = (process.argv[4] ?? process.env.ADMIN_ROLE ?? 'admin').trim();

if (!email || !password) {
  console.error('Usage: pnpm --filter @kidsplace/server admin:create <email> <password> [role]');
  process.exit(1);
}
if (password.length < 12) {
  console.error('Admin-Passwort muss mindestens 12 Zeichen haben.');
  process.exit(1);
}

await db.insert(adminAccounts)
  .values({
    id: id('adm'),
    email,
    passwordHash: hashSecret(password),
    role,
    totpSecret: null,
    totpEnabled: false,
    totpRecoveryCodes: [],
    createdAt: now(),
    disabledAt: null,
  })
  .onConflictDoUpdate({
    target: adminAccounts.email,
    set: { passwordHash: hashSecret(password), role, disabledAt: null },
  });

console.log(`Admin-Konto bereit: ${email} (${role})`);
process.exit(0);
