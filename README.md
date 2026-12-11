# CipherCurve — Interactive Cryptography & Elliptic Curve Lab

Built from scratch for **Supabase Builder Day Austin**.

## What It Does
- **Cryptography Families Explorer**: Beginner-friendly taxonomy grouped by family (**Symmetric**, **Asymmetric & Elliptic Curve**, **Cryptographic Hashing**, **Key Derivation & Post-Quantum**) backed by Supabase Postgres with plain-English analogies, real-world apps, and ECC vs. RSA key-size comparisons.
- **Interactive Elliptic Curve Visualizer**: Compare **P-256**, **secp256k1**, **Curve25519 / X25519**, **Ed25519**, and **P-384** with smooth real-number curve plots, interactive scalar multiplication (`k · G`) chord-and-tangent hops, and a `mod 73` finite-field scatter toggle.
- **Alice ↔ Bob "Hello World" Curve Encryption Lab**: Real client-side **ECDH + HKDF-SHA256 + AES-256-GCM** using `@noble/curves` and Web Crypto over **Supabase Postgres + Supabase Realtime**:
  - 1-Screen Sandbox mode & 2-Device Live Room invite links (`?room=CODE&role=bob`).
  - Zero private keys or plaintext ever touch Supabase.
  - Built-in **Eve Tamper Simulator** (flip 1 bit in transit to watch AES-GCM authentication catch tampering live).

## Stack
- Next.js 16 (App Router, Turbopack, TypeScript, Tailwind CSS v4)
- Supabase Postgres, Row Level Security (RLS), and Supabase Realtime
- `@noble/curves` (P-256, secp256k1, X25519, P-384) + native Web Crypto API
