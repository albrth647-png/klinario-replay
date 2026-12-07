import { generateKeyPairSync, randomBytes } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');

const authSecret = randomBytes(32).toString('base64url');
const privatePkcs8 = privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
const publicSpki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');

console.log('Copia estas líneas en .dev.vars (o usa wrangler secret put en producción):\n');
console.log(`AUTH_SECRET="${authSecret}"`);
console.log(`ENTITLEMENT_PRIVATE_KEY="${privatePkcs8}"`);
console.log('\nClave pública para embeber en la app (SPKI base64):');
console.log(`ENTITLEMENT_PUBLIC_KEY="${publicSpki}"`);
