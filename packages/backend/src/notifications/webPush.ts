// Standard Web Push on node:crypto (docs/specs/2026-12-03-the-hive-as-an-iphone-app-with-notificat.md, Sending to the
// iPhone): the payload encrypted for one subscription as RFC 8291 says (`aes128gcm`, RFC 8188's one record), and the
// VAPID header that tells Apple's push service the hive is allowed to send, as RFC 8292 says (an ES256 JWT). Pure
// functions: the key pair, the salt and the clock come in as arguments, so RFC 8291's Appendix A vector checks them.
import {
  createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign, type webcrypto,
} from "node:crypto";

/** A P-256 key as a JWK: what `KeyObject.export({ format: "jwk" })` gives. */
export interface Jwk {
  kty?: string;
  crv?: string;
  x?: string;
  y?: string;
  d?: string;
}

/** The hive's VAPID key pair, as the `phonePush` setting keeps it. */
export interface VapidKeys {
  /** The raw P-256 point (65 bytes, 0x04 first), base64url: the page subscribes with it, and the header names it. */
  publicKey: string;
  /** The private key as a JWK (`kty`, `crv`, `x`, `y`, `d`). */
  privateJwk: Jwk;
}

/** RFC 8188's record size. One record holds the whole payload: a notification's text is far smaller. */
const RECORD_SIZE = 4096;
/** The AES-GCM tag, and the padding delimiter of the last record. */
const TAG_LENGTH = 16;
const LAST_RECORD = 0x02;
/** How long a VAPID JWT is good for: Apple refuses anything over a day. */
export const VAPID_LIFETIME_S = 12 * 60 * 60;

const b64u = (bytes: Buffer): string => bytes.toString("base64url");
const fromB64u = (text: string): Buffer => Buffer.from(text, "base64url");

/** A new P-256 key pair for VAPID. */
export function makeVapidKeys(): VapidKeys {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = privateKey.export({ format: "jwk" }) as Jwk;
  return { publicKey: b64u(rawPublicKey(jwk)), privateJwk: jwk };
}

/** The uncompressed point a JWK's x and y make. */
function rawPublicKey(jwk: Jwk): Buffer {
  if (!jwk.x || !jwk.y) throw new Error("The VAPID key has no public part.");
  return Buffer.concat([Buffer.from([0x04]), fromB64u(jwk.x), fromB64u(jwk.y)]);
}

/** HKDF-SHA-256 with one output block, as RFC 8291 writes it out: extract, then expand to at most 32 bytes. */
function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk).update(Buffer.concat([info, Buffer.from([0x01])])).digest().subarray(0, length);
}

export interface EncryptOptions {
  /** The application server's ECDH private key (32 bytes). Fresh on each call unless given: only a test gives it. */
  serverPrivateKey?: Buffer;
  /** The 16-byte salt. Fresh on each call unless given. */
  salt?: Buffer;
}

/**
 * The `aes128gcm` body for one subscription (RFC 8291 section 3, RFC 8188 section 2): `salt (16) || rs (4) || idlen (1)
 * || keyid (the server's public key, 65) || AES-128-GCM(plaintext || 0x02)`. `p256dh` and `auth` are the
 * subscription's keys, base64url.
 */
export function encrypt(payload: string | Buffer, p256dh: string, auth: string, options: EncryptOptions = {}): Buffer {
  const plaintext = typeof payload === "string" ? Buffer.from(payload, "utf8") : payload;
  if (plaintext.length + 1 + TAG_LENGTH > RECORD_SIZE) throw new Error("The notification is too long to push.");
  const uaPublic = fromB64u(p256dh);
  const authSecret = fromB64u(auth);
  const server = createECDH("prime256v1");
  if (options.serverPrivateKey) server.setPrivateKey(options.serverPrivateKey);
  else server.generateKeys();
  const asPublic = server.getPublicKey();
  const salt = options.salt ?? randomBytes(16);

  const ecdhSecret = server.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, ecdhSecret, keyInfo, 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0", "latin1"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0", "latin1"), 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.update(Buffer.from([LAST_RECORD])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, ciphertext]);
}

/**
 * The `Authorization` header for a push to `endpoint` (RFC 8292 section 3): `vapid t=<JWT>, k=<public key>`. The JWT is
 * ES256, with `aud` the endpoint's origin, `exp` 12 hours from `now`, and `sub` the subject: the origin the iPhone
 * subscribed from, which Apple already knows from the subscription.
 */
export function vapidAuth(endpoint: string, subject: string, keys: VapidKeys, now: number = Date.now()): string {
  const header = { typ: "JWT", alg: "ES256" };
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + VAPID_LIFETIME_S, sub: subject };
  const input = `${b64u(Buffer.from(JSON.stringify(header)))}.${b64u(Buffer.from(JSON.stringify(claims)))}`;
  const key = createPrivateKey({ key: keys.privateJwk as webcrypto.JsonWebKey, format: "jwk" });
  const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${input}.${b64u(signature)}, k=${keys.publicKey}`;
}
