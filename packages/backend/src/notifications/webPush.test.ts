import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encrypt, makeVapidKeys, vapidAuth, VAPID_LIFETIME_S } from "./webPush";

// RFC 8291, Appendix A: "Intermediate Values for Encryption".
const RFC = {
  plaintext: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  authSecret: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_" +
    "yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

const b = (text: string) => Buffer.from(text, "base64url");

function hkdf(salt: Buffer, ikm: Buffer, info: string | Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  const infoBytes = typeof info === "string" ? Buffer.from(info, "latin1") : info;
  return createHmac("sha256", prk).update(Buffer.concat([infoBytes, Buffer.from([1])])).digest().subarray(0, length);
}

/** The user agent's side of RFC 8291: what the iPhone does with a pushed body. */
function decrypt(body: Buffer, uaPrivate: Buffer, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body.readUInt8(20);
  const asPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  expect(rs).toBe(4096);
  const ua = createECDH("prime256v1");
  ua.setPrivateKey(uaPrivate);
  const secret = ua.computeSecret(asPublic);
  const ikm = hkdf(authSecret, secret, Buffer.concat([Buffer.from("WebPush: info\0", "latin1"), ua.getPublicKey(), asPublic]), 32);
  const cek = hkdf(salt, ikm, "Content-Encoding: aes128gcm\0", 16);
  const nonce = hkdf(salt, ikm, "Content-Encoding: nonce\0", 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const padded = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  expect(padded[padded.length - 1]).toBe(0x02);
  return padded.subarray(0, padded.length - 1).toString("utf8");
}

describe("encrypt", () => {
  it("gives RFC 8291 Appendix A's body byte for byte", () => {
    const body = encrypt(b(RFC.plaintext), RFC.uaPublic, RFC.authSecret, {
      serverPrivateKey: b(RFC.asPrivate),
      salt: b(RFC.salt),
    });
    expect(body.toString("base64url")).toBe(RFC.body);
  });

  it("is decrypted by the user agent's private key, with a fresh key and salt each time", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = Buffer.alloc(16, 7).toString("base64url");
    const payload = JSON.stringify({ title: "flux", body: "Adjustable font\nRound up or down?", path: "/cards/c1", tag: "hive-c1" });
    const one = encrypt(payload, ua.getPublicKey().toString("base64url"), auth);
    const two = encrypt(payload, ua.getPublicKey().toString("base64url"), auth);
    expect(decrypt(one, ua.getPrivateKey(), Buffer.alloc(16, 7))).toBe(payload);
    expect(decrypt(two, ua.getPrivateKey(), Buffer.alloc(16, 7))).toBe(payload);
    expect(one.subarray(0, 16).equals(two.subarray(0, 16))).toBe(false);
    expect(one.subarray(21, 86).equals(two.subarray(21, 86))).toBe(false);
  });

  it("refuses a payload that doesn't fit one record", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    expect(() => encrypt("x".repeat(4096), ua.getPublicKey().toString("base64url"), RFC.authSecret)).toThrow(/too long/);
  });
});

describe("vapidAuth", () => {
  it("signs an ES256 JWT for the endpoint's origin, 12 hours ahead, with the subject, and names the public key", () => {
    const keys = makeVapidKeys();
    expect(b(keys.publicKey)).toHaveLength(65);
    expect(b(keys.publicKey)[0]).toBe(0x04);
    const now = Date.UTC(2026, 11, 3, 12, 0, 0);
    const header = vapidAuth("https://web.push.apple.com/QGuQyavXutnMw?x=1", "https://mac.tail1234.ts.net:4317", keys, now);
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, jwt, k] = match!;
    expect(k).toBe(keys.publicKey);
    const [h, c, s] = jwt!.split(".");
    expect(JSON.parse(b(h!).toString())).toEqual({ typ: "JWT", alg: "ES256" });
    expect(JSON.parse(b(c!).toString())).toEqual({
      aud: "https://web.push.apple.com",
      exp: now / 1000 + VAPID_LIFETIME_S,
      sub: "https://mac.tail1234.ts.net:4317",
    });
    expect(VAPID_LIFETIME_S).toBe(12 * 60 * 60);
    // The public key the header names verifies the signature, in JOSE's r || s form.
    const raw = b(keys.publicKey);
    const publicKey = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") },
      format: "jwk",
    });
    const signature = b(s!);
    expect(signature).toHaveLength(64);
    expect(verify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature)).toBe(true);
  });
});
