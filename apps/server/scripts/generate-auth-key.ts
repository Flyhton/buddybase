/**
 * Erzeugt ein Ed25519-Signing-Keypair für Access-Tokens.
 *
 *   corepack pnpm --filter @kidsplace/server auth:keygen
 *
 * Den Base64-Wert als AUTH_TOKEN_PRIVATE_KEY in `.env` setzen.
 * Der Key bleibt ausschließlich auf dem Server (Secret Manager/.env).
 */
import crypto from 'node:crypto';

const { privateKey } = crypto.generateKeyPairSync('ed25519');
const der = privateKey.export({ format: 'der', type: 'pkcs8' });
console.log('AUTH_TOKEN_PRIVATE_KEY=' + Buffer.from(der).toString('base64'));
