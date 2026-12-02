// Prints a new VAPID key pair for web push: the public key as a var, the private key as a JWK secret.
import { base64UrlEncode } from "../src/shared/base64.js";

const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);

console.log(`VAPID_PUBLIC_KEY=${base64UrlEncode(publicRaw)}`);
console.log(`VAPID_PRIVATE_KEY=${JSON.stringify({ kty, crv, x, y, d })}`);
