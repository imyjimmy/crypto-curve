import { p256, p384 } from "@noble/curves/nist.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { x25519 } from "@noble/curves/ed25519.js";
import type { SupportedDemoCurveId } from "@/types/crypto";

export interface KeyPairHex {
  curveId: SupportedDemoCurveId;
  privateKeyHex: string;
  publicKeyHex: string;
}

export interface EncryptionTrace {
  curveId: SupportedDemoCurveId;
  sharedSecretHex: string;
  hkdfSaltHex: string;
  derivedAesKeyHex: string;
  ivHex: string;
  ciphertextHex: string;
  authTagHex: string;
  plaintextLength: number;
  elapsedMs: number;
}

export interface DecryptionResult {
  ok: boolean;
  plaintext?: string;
  sharedSecretHex?: string;
  derivedAesKeyHex?: string;
  error?: string;
  tampered?: boolean;
  elapsedMs: number;
}

export const SUPPORTED_DEMO_CURVES: {
  id: SupportedDemoCurveId;
  label: string;
  shortLabel: string;
  keyBytes: number;
  formula: string;
}[] = [
  {
    id: "p256",
    label: "P-256 (NIST / secp256r1)",
    shortLabel: "P-256",
    keyBytes: 32,
    formula: "y² = x³ - 3x + b",
  },
  {
    id: "secp256k1",
    label: "secp256k1 (Bitcoin / Ethereum)",
    shortLabel: "secp256k1",
    keyBytes: 32,
    formula: "y² = x³ + 7",
  },
  {
    id: "x25519",
    label: "X25519 (Curve25519 / Signal)",
    shortLabel: "X25519",
    keyBytes: 32,
    formula: "y² = x³ + 486662x² + x",
  },
  {
    id: "p384",
    label: "P-384 (NIST High-Assurance)",
    shortLabel: "P-384",
    keyBytes: 48,
    formula: "y² = x³ - 3x + b (384-bit)",
  },
];

export function isSupportedDemoCurve(id: string): id is SupportedDemoCurveId {
  return id === "p256" || id === "secp256k1" || id === "x25519" || id === "p384";
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim().toLowerCase().replace(/^0x/, "");
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  const buffer = new ArrayBuffer(clean.length / 2);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function truncateHex(hex: string, head = 10, tail = 8): string {
  if (!hex || hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}…${hex.slice(-tail)}`;
}

export function generateKeyPair(curveId: SupportedDemoCurveId): KeyPairHex {
  switch (curveId) {
    case "p256": {
      const { secretKey, publicKey } = p256.keygen();
      return {
        curveId,
        privateKeyHex: bytesToHex(secretKey),
        publicKeyHex: bytesToHex(publicKey),
      };
    }
    case "secp256k1": {
      const { secretKey, publicKey } = secp256k1.keygen();
      return {
        curveId,
        privateKeyHex: bytesToHex(secretKey),
        publicKeyHex: bytesToHex(publicKey),
      };
    }
    case "x25519": {
      const { secretKey, publicKey } = x25519.keygen();
      return {
        curveId,
        privateKeyHex: bytesToHex(secretKey),
        publicKeyHex: bytesToHex(publicKey),
      };
    }
    case "p384": {
      const { secretKey, publicKey } = p384.keygen();
      return {
        curveId,
        privateKeyHex: bytesToHex(secretKey),
        publicKeyHex: bytesToHex(publicKey),
      };
    }
  }
}

export function computeSharedSecretHex(
  curveId: SupportedDemoCurveId,
  myPrivateKeyHex: string,
  peerPublicKeyHex: string
): string {
  const priv = hexToBytes(myPrivateKeyHex);
  const pub = hexToBytes(peerPublicKeyHex);

  let rawShared: Uint8Array;
  switch (curveId) {
    case "p256":
      rawShared = p256.getSharedSecret(priv, pub);
      break;
    case "secp256k1":
      rawShared = secp256k1.getSharedSecret(priv, pub);
      break;
    case "x25519":
      rawShared = x25519.getSharedSecret(priv, pub);
      break;
    case "p384":
      rawShared = p384.getSharedSecret(priv, pub);
      break;
  }

  return bytesToHex(rawShared);
}

async function deriveAesKeyFromSharedSecret(
  sharedSecretHex: string,
  saltHex: string,
  curveId: SupportedDemoCurveId
): Promise<{ cryptoKey: CryptoKey; keyHex: string }> {
  const secretBytes = hexToBytes(sharedSecretHex);
  const saltBytes = hexToBytes(saltHex);
  const infoBytes = new TextEncoder().encode(`ciphercurve-ecies-v1:${curveId}`);

  const baseKey = await globalThis.crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HKDF" },
    false,
    ["deriveKey"]
  );

  const cryptoKey = await globalThis.crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: saltBytes,
      info: infoBytes,
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );

  const exportedRaw = await globalThis.crypto.subtle.exportKey("raw", cryptoKey);
  return {
    cryptoKey,
    keyHex: bytesToHex(new Uint8Array(exportedRaw)),
  };
}

export async function encryptMessageOnCurve(params: {
  curveId: SupportedDemoCurveId;
  senderPrivateKeyHex: string;
  recipientPublicKeyHex: string;
  plaintext: string;
}): Promise<EncryptionTrace> {
  const start = performance.now();
  const { curveId, senderPrivateKeyHex, recipientPublicKeyHex, plaintext } = params;

  const sharedSecretHex = computeSharedSecretHex(
    curveId,
    senderPrivateKeyHex,
    recipientPublicKeyHex
  );

  const saltBytes = new Uint8Array(16);
  const ivBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(saltBytes);
  globalThis.crypto.getRandomValues(ivBytes);

  const hkdfSaltHex = bytesToHex(saltBytes);
  const ivHex = bytesToHex(ivBytes);

  const { cryptoKey, keyHex: derivedAesKeyHex } = await deriveAesKeyFromSharedSecret(
    sharedSecretHex,
    hkdfSaltHex,
    curveId
  );

  const encodedPlaintext = new TextEncoder().encode(plaintext);
  const encryptedBuf = await globalThis.crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: ivBytes,
      tagLength: 128,
    },
    cryptoKey,
    encodedPlaintext
  );

  const fullCiphertextBytes = new Uint8Array(encryptedBuf);
  const ciphertextHex = bytesToHex(fullCiphertextBytes);
  // Last 16 bytes (32 hex chars) of AES-GCM output are the 128-bit authentication tag
  const authTagHex = ciphertextHex.slice(-32);
  const elapsedMs = Math.max(0.1, Number((performance.now() - start).toFixed(2)));

  return {
    curveId,
    sharedSecretHex,
    hkdfSaltHex,
    derivedAesKeyHex,
    ivHex,
    ciphertextHex,
    authTagHex,
    plaintextLength: encodedPlaintext.length,
    elapsedMs,
  };
}

export async function decryptMessageOnCurve(params: {
  curveId: SupportedDemoCurveId;
  recipientPrivateKeyHex: string;
  senderPublicKeyHex: string;
  hkdfSaltHex: string;
  ivHex: string;
  ciphertextHex: string;
}): Promise<DecryptionResult> {
  const start = performance.now();
  try {
    const {
      curveId,
      recipientPrivateKeyHex,
      senderPublicKeyHex,
      hkdfSaltHex,
      ivHex,
      ciphertextHex,
    } = params;

    const sharedSecretHex = computeSharedSecretHex(
      curveId,
      recipientPrivateKeyHex,
      senderPublicKeyHex
    );

    const { cryptoKey, keyHex: derivedAesKeyHex } = await deriveAesKeyFromSharedSecret(
      sharedSecretHex,
      hkdfSaltHex,
      curveId
    );

    const ivBytes = hexToBytes(ivHex);
    const cipherBytes = hexToBytes(ciphertextHex);

    const decryptedBuf = await globalThis.crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: ivBytes,
        tagLength: 128,
      },
      cryptoKey,
      cipherBytes
    );

    const plaintext = new TextDecoder().decode(decryptedBuf);
    return {
      ok: true,
      plaintext,
      sharedSecretHex,
      derivedAesKeyHex,
      elapsedMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    };
  } catch (err) {
    return {
      ok: false,
      tampered: true,
      error:
        err instanceof Error
          ? "AES-GCM authentication failed — ciphertext was tampered with or key does not match."
          : "Decryption failed.",
      elapsedMs: Math.max(0.1, Number((performance.now() - start).toFixed(2))),
    };
  }
}

/**
 * Flips a single bit in a hex string so beginners can witness AES-GCM tamper detection live.
 */
export function flipOneBitInHex(hex: string): string {
  if (!hex || hex.length < 2) return hex;
  const bytes = hexToBytes(hex);
  const idx = Math.floor(bytes.length / 2);
  bytes[idx] = bytes[idx] ^ 0x01;
  return bytesToHex(bytes);
}

/**
 * Generates a short readable Austin-hackathon-friendly room code like "CURVE-7K4M".
 */
export function generateRoomCode(): string {
  const prefixes = ["CURVE", "ECDH", "AUSTIN", "CIPHER", "ALICE"];
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const randBytes = new Uint8Array(5);
  globalThis.crypto.getRandomValues(randBytes);
  const prefix = prefixes[randBytes[0] % prefixes.length];
  let suffix = "";
  for (let i = 1; i < 5; i++) {
    suffix += chars[randBytes[i] % chars.length];
  }
  return `${prefix}-${suffix}`;
}

/**
 * Computes discrete points on a small toy finite field curve y² ≡ x³ + ax + b (mod p)
 * so beginners can see how real-world curves look as discrete points modulo a prime!
 */
export function computeFiniteFieldPoints(
  a: number,
  b: number,
  p = 73
): Array<{ x: number; y: number }> {
  const mod = (n: number, m: number) => ((n % m) + m) % m;
  const points: Array<{ x: number; y: number }> = [];
  const aInt = Math.round(a);
  const bInt = Math.round(b);
  for (let x = 0; x < p; x++) {
    const rhs = mod(x * x * x + aInt * x + bInt, p);
    for (let y = 0; y < p; y++) {
      if (mod(y * y, p) === rhs) {
        points.push({ x, y });
      }
    }
  }
  return points;
}

/**
 * Exact modular arithmetic point addition on y² ≡ x³ + ax + b (mod p)
 * so the finite-field graph plots genuine k·G discrete jumps across the grid!
 */
export function computeFiniteFieldScalarHops(
  a: number,
  b: number,
  p: number,
  maxK = 8
): Array<{ k: number; x: number; y: number }> {
  const mod = (n: number, m: number) => ((n % m) + m) % m;
  const modPow = (base: number, exp: number, m: number) => {
    let res = 1;
    let bVal = mod(base, m);
    let e = exp;
    while (e > 0) {
      if (e & 1) res = (res * bVal) % m;
      bVal = (bVal * bVal) % m;
      e >>= 1;
    }
    return res;
  };
  const modInv = (n: number, m: number) => modPow(n, m - 2, m);

  const pts = computeFiniteFieldPoints(a, b, p);
  if (pts.length === 0) return [];

  // Pick a non-zero-y generator point near the left-middle of the field
  const G =
    pts.find((pt) => pt.y !== 0 && pt.x >= Math.floor(p / 7)) ??
    pts.find((pt) => pt.y !== 0) ??
    pts[0];

  const aInt = mod(Math.round(a), p);
  const addMod = (
    P: { x: number; y: number },
    Q: { x: number; y: number }
  ): { x: number; y: number } | null => {
    if (P.x === Q.x && mod(P.y + Q.y, p) === 0) return null;
    let lam: number;
    if (P.x === Q.x && P.y === Q.y) {
      const denom = mod(2 * P.y, p);
      if (denom === 0) return null;
      lam = mod((3 * P.x * P.x + aInt) * modInv(denom, p), p);
    } else {
      const denom = mod(Q.x - P.x, p);
      if (denom === 0) return null;
      lam = mod((Q.y - P.y) * modInv(denom, p), p);
    }
    const rx = mod(lam * lam - P.x - Q.x, p);
    const ry = mod(lam * (P.x - rx) - P.y, p);
    return { x: rx, y: ry };
  };

  const hops: Array<{ k: number; x: number; y: number }> = [
    { k: 1, x: G.x, y: G.y },
  ];
  let curr = G;
  for (let k = 2; k <= maxK; k++) {
    const next = addMod(curr, G);
    if (!next) break;
    hops.push({ k, x: next.x, y: next.y });
    curr = next;
  }
  return hops;
}

/**
 * Exact real-number Weierstrass point addition on y² = x³ + ax + b
 * for animating G, 2G, 3G, ..., kG in the beginner visualizer!
 */
export interface Point2D {
  x: number;
  y: number;
}

export function addWeierstrassPoints(
  P: Point2D,
  Q: Point2D,
  a: number
): { sum: Point2D; intersection: Point2D; slope: number } | null {
  const eps = 1e-9;
  let slope: number;
  if (Math.abs(P.x - Q.x) < eps) {
    if (Math.abs(P.y + Q.y) < eps || Math.abs(P.y) < eps) {
      return null; // Point at infinity
    }
    // Point doubling: tangent slope
    slope = (3 * P.x * P.x + a) / (2 * P.y);
  } else {
    // Chord slope
    slope = (Q.y - P.y) / (Q.x - P.x);
  }

  const rx = slope * slope - P.x - Q.x;
  const ryIntersection = slope * (rx - P.x) + P.y;
  const ry = -ryIntersection;

  if (!Number.isFinite(rx) || !Number.isFinite(ry)) return null;
  return {
    intersection: { x: rx, y: ryIntersection },
    sum: { x: rx, y: ry },
    slope,
  };
}

// ============================================================================
// REAL ES256 (ECDSA over NIST P-256 + SHA-256) JWT Engine
// Demonstrates Supabase's Trusted Partner Database Token Access + 9x faster ES256
// ============================================================================

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function encodeJsonBase64Url(obj: unknown): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
}

export interface Es256SigningKeyPair {
  kid: string;
  privateKeyHex: string;
  publicKeyHex: string;
  jwkPublic: {
    kty: "EC";
    crv: "P-256";
    alg: "ES256";
    use: "sig";
    kid: string;
    x: string;
    y: string;
  };
}

export interface PartnerJwtPayload {
  iss: string;
  sub: string;
  aud: string;
  partner: string;
  client_id: string;
  role: string;
  scope: "database_token_access:read" | "database_token_access:write";
  project_refs: string[];
  jti: string;
  refresh_generation: number;
  iat: number;
  exp: number;
}

export interface SignedPartnerJwt {
  token: string;
  headerB64: string;
  payloadB64: string;
  signatureB64: string;
  header: { alg: "ES256"; typ: "JWT"; kid: string };
  payload: PartnerJwtPayload;
  signElapsedMs: number;
}

export interface JwtVerificationResult {
  valid: boolean;
  reason: string;
  verifyElapsedMs: number;
  decodedPayload?: PartnerJwtPayload;
}

export function generateEs256SigningKeyPair(): Es256SigningKeyPair {
  const { secretKey } = p256.keygen();
  // Uncompressed 65-byte point: 0x04 || X (32B) || Y (32B) so we can publish a real JWK!
  const uncompressedPub = p256.getPublicKey(secretKey, false);
  const xBytes = uncompressedPub.slice(1, 33);
  const yBytes = uncompressedPub.slice(33, 65);
  const kidSuffix = bytesToHex(xBytes.slice(0, 4));
  const kid = `sb-es256-${kidSuffix}`;

  return {
    kid,
    privateKeyHex: bytesToHex(secretKey),
    publicKeyHex: bytesToHex(uncompressedPub),
    jwkPublic: {
      kty: "EC",
      crv: "P-256",
      alg: "ES256",
      use: "sig",
      kid,
      x: toBase64Url(xBytes),
      y: toBase64Url(yBytes),
    },
  };
}

export function signPartnerJwtEs256(
  signingKey: Es256SigningKeyPair,
  payload: PartnerJwtPayload
): SignedPartnerJwt {
  const start = performance.now();
  const header = {
    alg: "ES256" as const,
    typ: "JWT" as const,
    kid: signingKey.kid,
  };
  const headerB64 = encodeJsonBase64Url(header);
  const payloadB64 = encodeJsonBase64Url(payload);
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);

  // Real ECDSA signature over NIST P-256 (prehash: true applies SHA-256 per ES256 / RFC 7518)
  const sigBytes = p256.sign(signingInput, hexToBytes(signingKey.privateKeyHex), {
    lowS: true,
    prehash: true,
  });
  const signatureB64 = toBase64Url(sigBytes);
  const signElapsedMs = Math.max(0.05, Number((performance.now() - start).toFixed(2)));

  return {
    token: `${headerB64}.${payloadB64}.${signatureB64}`,
    headerB64,
    payloadB64,
    signatureB64,
    header,
    payload,
    signElapsedMs,
  };
}

export function verifyPartnerJwtEs256(
  token: string,
  publicKeyHex: string,
  options?: {
    expectedProjectRef?: string;
    revoked?: boolean;
  }
): JwtVerificationResult {
  const start = performance.now();
  try {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return {
        valid: false,
        reason: "401 JWT could not be decoded — malformed token structure.",
        verifyElapsedMs: Math.max(0.05, Number((performance.now() - start).toFixed(2))),
      };
    }

    const [headerB64, payloadB64, signatureB64] = parts;
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const sigBytes = fromBase64Url(signatureB64);
    const pubBytes = hexToBytes(publicKeyHex);

    const isSigValid = p256.verify(sigBytes, signingInput, pubBytes, {
      prehash: true,
    });

    const decodedPayload = JSON.parse(
      new TextDecoder().decode(fromBase64Url(payloadB64))
    ) as PartnerJwtPayload;

    const verifyElapsedMs = Math.max(
      0.05,
      Number((performance.now() - start).toFixed(2))
    );

    if (!isSigValid) {
      return {
        valid: false,
        reason:
          "401 Invalid ES256 Signature — P-256 ECDSA proof failed! Payload claims were tampered with after signing.",
        verifyElapsedMs,
        decodedPayload,
      };
    }

    if (options?.revoked) {
      return {
        valid: false,
        reason:
          "401 Access Revoked — Organization revoked this OAuth app; JIT provider immediately rejected token & closed sessions.",
        verifyElapsedMs,
        decodedPayload,
      };
    }

    if (
      options?.expectedProjectRef &&
      !decodedPayload.project_refs.includes(options.expectedProjectRef)
    ) {
      return {
        valid: false,
        reason:
          "403 Authorization does not cover this project — customer did not select this project ref during scoped OAuth.",
        verifyElapsedMs,
        decodedPayload,
      };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (decodedPayload.exp <= nowSec) {
      return {
        valid: false,
        reason:
          "401 Invalid access token — 24-hour TTL expired; refresh token rotation required.",
        verifyElapsedMs,
        decodedPayload,
      };
    }

    return {
      valid: true,
      reason: `ES256 (P-256) signature verified against JWKS key ${decodedPayload.jti.slice(0, 8)} in ${verifyElapsedMs}ms.`,
      verifyElapsedMs,
      decodedPayload,
    };
  } catch {
    return {
      valid: false,
      reason: "401 JWT could not be decoded.",
      verifyElapsedMs: Math.max(0.05, Number((performance.now() - start).toFixed(2))),
    };
  }
}

/**
 * Escalates a signed JWT's payload claim (read -> write) WITHOUT re-signing,
 * so beginners can watch real P-256 ECDSA catch claim forgery instantly!
 */
export function tamperPartnerJwtScope(token: string): string {
  const parts = token.split(".");
  if (parts.length !== 3) return token;
  const decoded = JSON.parse(
    new TextDecoder().decode(fromBase64Url(parts[1]))
  ) as PartnerJwtPayload;
  const tamperedPayload: PartnerJwtPayload = {
    ...decoded,
    scope:
      decoded.scope === "database_token_access:read"
        ? "database_token_access:write"
        : "database_token_access:read",
    role: "postgres_superuser_escalated",
  };
  const newPayloadB64 = encodeJsonBase64Url(tamperedPayload);
  return `${parts[0]}.${newPayloadB64}.${parts[2]}`;
}
