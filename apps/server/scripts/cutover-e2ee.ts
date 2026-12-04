/**
 * Einmaliger, explizit bestätigter Cutover auf E2EE.
 *
 *   E2EE_CUTOVER_CONFIRM=DELETE_PLAINTEXT \
 *     corepack pnpm --filter @kidsplace/server cutover:e2ee -- --confirm
 *
 * Löscht ausschließlich die Klartext-Tabelle `messages`.
 * Vorher: DB-Backup, Wartungsfenster, MIN_CLIENT_VERSION/E2EE_ENABLED setzen.
 */
import { closeDatabase } from '../src/db/client.js';
import { countPlaintextMessages, purgePlaintextMessages } from '../src/cutover.js';

const confirmed = process.argv.includes('--confirm')
  && process.env.E2EE_CUTOVER_CONFIRM === 'DELETE_PLAINTEXT';

if (!confirmed) {
  console.error('ABBRUCH: Cutover nicht bestätigt.');
  console.error('Setze E2EE_CUTOVER_CONFIRM=DELETE_PLAINTEXT und übergib --confirm.');
  process.exit(1);
}

try {
  const before = await countPlaintextMessages();
  console.log(`[Cutover] Klartext-Nachrichten vor dem Löschen: ${before}`);
  const deleted = await purgePlaintextMessages();
  const after = await countPlaintextMessages();
  console.log(`[Cutover] Gelöscht: ${deleted}; verbleibend: ${after}`);
  console.log('[Cutover] audit_log wurde nicht verändert.');
} finally {
  await closeDatabase();
}
