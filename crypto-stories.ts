export interface CryptoStory {
  id: string;
  larryQuip: string;
  wasItHacked: {
    verdict: "Unbroken" | "Implementation Snafus" | "Quantum Warning";
    summary: string;
    famousIncidentTitle: string;
    famousIncidentStory: string;
  };
  companiesUsingIt: string[];
  soWhatTakeaway: string;
  newsItems: Array<{
    date: string;
    headline: string;
    blurb: string;
    url?: string;
    isSupabaseLw16?: boolean;
  }>;
}

export const CRYPTO_STORIES: Record<string, CryptoStory> = {
  p256: {
    id: "p256",
    larryQuip:
      "“Every browser, every phone, every Passkey uses P-256. It’s the Toyota Camry of curves—nobody brags about it, and it never breaks down.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "P-256’s core elliptic-curve math has never been broken. However, a separate 2006 random-number generator (Dual_EC_DRBG) that used P-256 points became infamous for a suspected backdoor.",
      famousIncidentTitle: "The 2013 Dual_EC_DRBG Backdoor Scandal",
      famousIncidentStory:
        "Leaked documents suggested NIST’s Dual_EC_DRBG random generator contained a kleptographic trapdoor tied to mystery P-256 constants. P-256 itself stayed safe, but the distrust sparked the rise of Curve25519.",
    },
    companiesUsingIt: [
      "Apple (Secure Enclave & Passkeys)",
      "Supabase (ES256 Data API JWTs)",
      "Cloudflare & Chrome (TLS 1.3)",
      "Google & Microsoft WebAuthn",
    ],
    soWhatTakeaway:
      "If you logged into a bank, tapped Apple Pay, or verified a Supabase JWT today, P-256 quietly guarded your session in under 2 milliseconds.",
    newsItems: [
      {
        date: "Nov 27, 2026",
        headline: "Supabase Data API makes ES256 (P-256) JWT verification 9× faster",
        blurb:
          "PostgREST benchmarks cut P-256 ECDSA token verification time by ~89% across all Supabase regions—making asymmetric elliptic-curve auth blazing fast.",
        url: "https://supabase.com/changelog/data-api-faster-jwt-verification",
        isSupabaseLw16: true,
      },
      {
        date: "Dec 9, 2026",
        headline: "Supabase Launch Week 16: Database Token Access for Trusted Partners",
        blurb:
          "Integrations like Stripe and Grafana connect to Postgres 17.6+ with short-lived tokens and mandatory TLS instead of static database passwords.",
        url: "https://supabase.com/blog/secure-database-access-for-trusted-partners",
        isSupabaseLw16: true,
      },
    ],
  },
  secp256k1: {
    id: "secp256k1",
    larryQuip:
      "“Just y² = x³ + 7? No weird mystery numbers? Honestly, I respect a curve that keeps its equation clean and doesn’t try to impress anybody.”",
    wasItHacked: {
      verdict: "Implementation Snafus",
      summary:
        "The secp256k1 curve itself is completely unbroken—protecting over a trillion dollars of crypto assets—but sloppy nonce handling has caused legendary wallet hacks.",
      famousIncidentTitle: "The PlayStation 3 & Android Bitcoin Nonce Snafu (2010 / 2013)",
      famousIncidentStory:
        "Sony’s PS3 firmware signer used a constant ‘random’ number (k = 4!) on ECDSA, and an early Android Java bug reused nonces in Bitcoin wallets—letting attackers solve for private keys with high-school algebra!",
    },
    companiesUsingIt: [
      "Bitcoin Network",
      "Ethereum & Layer-2s",
      "Ledger & Trezor Hardware Wallets",
      "Nostr Social Protocol",
    ],
    soWhatTakeaway:
      "Even an unbreakable curve can be undone by bad randomness. Modern wallets use RFC 6979 deterministic nonces or BIP-340 Schnorr signatures so the PS3 snafu can never repeat.",
    newsItems: [
      {
        date: "Ongoing",
        headline: "Bitcoin Taproot (BIP-340) upgrades secp256k1 to Schnorr signatures",
        blurb:
          "Allows multi-signature transactions to aggregate into a single compact signature—cheaper, faster, and more private on-chain.",
      },
      {
        date: "2024–2026",
        headline: "secp256k1 holds the biggest bug bounty on Earth",
        blurb:
          "Because billions in public Bitcoin addresses sit in plain sight on-chain, anyone who broke secp256k1’s discrete log would have an instant multi-billion-dollar incentive—and nobody has.",
      },
    ],
  },
  x25519: {
    id: "x25519",
    larryQuip:
      "“Curve25519 does key exchange using ONLY the x-coordinate. Doesn’t even bother with y! That’s the kind of minimal effort I can get behind.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Designed from scratch in 2005 by Daniel J. Bernstein to resist timing side-channels, invalid-curve attacks, and backdoor doubts. Zero breaks in 20+ years.",
      famousIncidentTitle: "Why It Won the Internet After 2013",
      famousIncidentStory:
        "After distrust of NIST curves peaked in 2013, Signal, WhatsApp, WireGuard, OpenSSH, and TLS 1.3 all standardized on X25519 because every constant is openly derived from 2²⁵⁵ - 19.",
    },
    companiesUsingIt: [
      "Signal & WhatsApp (E2EE)",
      "WireGuard VPN",
      "Cloudflare & Chrome (TLS 1.3)",
      "OpenSSH & Tailscale",
    ],
    soWhatTakeaway:
      "When you send an encrypted WhatsApp or Signal message, X25519 is the exact curve running Alice & Bob’s handshake under the hood.",
    newsItems: [
      {
        date: "2025–2026",
        headline: "X25519MLKEM768 hybrid post-quantum TLS rolls out across browsers",
        blurb:
          "Chrome, Firefox, and Cloudflare now pair X25519 with post-quantum ML-KEM-768 so today’s encrypted traffic can’t be harvested and decrypted by future quantum computers.",
      },
      {
        date: "Modern E2EE",
        headline: "Signal PQXDH & Apple iMessage PQ3 build on Curve25519",
        blurb:
          "Even as post-quantum lattices arrive, X25519 remains the battle-tested classical anchor in hybrid handshakes.",
      },
    ],
  },
  ed25519: {
    id: "ed25519",
    larryQuip:
      "“Twisted Edwards curve—sounds like an eccentric uncle from Boca Raton. Turns out it signs Git commits and SSH keys with zero drama.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "The signature twin of Curve25519. Uses deterministic nonces derived from the private key + message hash, completely eliminating PS3-style random-number disasters.",
      famousIncidentTitle: "Zero Bad-Nonce Meltdowns by Design",
      famousIncidentStory:
        "Unlike classic ECDSA, Ed25519 never asks your OS for a fresh random number during signing—and its twisted Edwards addition formula has no special edge cases for identity points.",
    },
    companiesUsingIt: [
      "GitHub & GitLab (SSH Keys)",
      "Solana & Cardano",
      "Cloudflare DNSSEC",
      "1Password & Age Encryption",
    ],
    soWhatTakeaway:
      "If you run `ssh-keygen -t ed25519`, you get tiny 68-character public keys that verify thousands of signatures per second.",
    newsItems: [
      {
        date: "Default Standard",
        headline: "OpenSSH & GitHub recommend Ed25519 over legacy RSA keys",
        blurb:
          "Faster key generation, smaller keys, immune to weak-RNG signing failures, and resistant to side-channel timing leaks.",
      },
    ],
  },
  p384: {
    id: "p384",
    larryQuip:
      "“384 bits—matches a 7,680-bit RSA key. A little dramatic for texting your lunch order, sure, but government compliance folks sleep better.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Offers 192 bits of classical security—64 bits more margin than P-256—at a modest CPU cost. Widely mandated in high-assurance federal & enterprise PKI.",
      famousIncidentTitle: "CNSA 1.0 & Enterprise Certificate Authorities",
      famousIncidentStory:
        "Root certificate authorities and government VPNs chose P-384 for long-lived keys that must stay trustworthy for 15–20 years.",
    },
    companiesUsingIt: [
      "DigiCert & Let’s Encrypt (ECDSA Chains)",
      "AWS KMS & Google Cloud HSM",
      "Enterprise Government PKI (CNSA)",
      "Financial Clearing Networks",
    ],
    soWhatTakeaway:
      "When certificates live for a decade or compliance demands 192-bit classical strength, P-384 steps in without forcing massive RSA payloads.",
    newsItems: [
      {
        date: "2025–2030",
        headline: "CNSA 2.0 plans gradual transition from P-384 to Post-Quantum ML-KEM-1024",
        blurb:
          "High-assurance networks keep P-384 active today while phasing in lattice-based post-quantum standards over the next decade.",
      },
    ],
  },
  "aes-256-gcm": {
    id: "aes-256-gcm",
    larryQuip:
      "“AES-GCM doesn’t just lock the briefcase—it puts a wax tamper-seal over the clasp. Touch one bit and the whole thing blows the whistle.”",
    wasItHacked: {
      verdict: "Implementation Snafus",
      summary:
        "AES-256 itself has zero practical cryptanalytic breaks after 25+ years. The classic footgun is reusing the same 96-bit IV (nonce) twice with the same key.",
      famousIncidentTitle: "The Nonce-Reuse ‘Forbidden Attack’",
      famousIncidentStory:
        "In 2016 researchers discovered 184 live HTTPS servers reusing AES-GCM nonces—allowing attackers to recover the authentication key and forge packets. That’s why generating a fresh random IV per message (like in our Alice & Bob tab!) is sacred.",
    },
    companiesUsingIt: [
      "Supabase (AES-256 Disk Encryption at Rest & Vault)",
      "HTTPS / TLS 1.3 (CPU AES-NI accelerated)",
      "Signal, WhatsApp & iMessage",
      "Apple FileVault & AWS S3",
    ],
    soWhatTakeaway:
      "Elliptic curves agree on a shared secret; AES-256-GCM does the actual heavy lifting of scrambling your data at gigabytes per second.",
    newsItems: [
      {
        date: "Always On",
        headline: "Supabase encrypts all Postgres disks at rest with AES-256",
        blurb:
          "Paired with mandatory TLS in transit and Supabase Vault for authenticated secret storage inside Postgres.",
      },
    ],
  },
  "chacha20-poly1305": {
    id: "chacha20-poly1305",
    larryQuip:
      "“No fancy AES hardware chip on your budget Android phone? ChaCha20 runs blazingly fast in plain software—zero complaints.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Designed by Daniel J. Bernstein with simple add-rotate-XOR operations that run in constant time without lookup tables—immune to cache-timing attacks.",
      famousIncidentTitle: "Why Mobile Web Traffic Adopted ChaCha20",
      famousIncidentStory:
        "Google pioneered ChaCha20-Poly1305 in Chrome on Android phones lacking AES-NI silicon, tripling TLS throughput and extending battery life.",
    },
    companiesUsingIt: [
      "WireGuard VPN",
      "Cloudflare & Google TLS 1.3",
      "OpenSSH",
      "Tailscale & Signal",
    ],
    soWhatTakeaway:
      "Together with X25519, ChaCha20-Poly1305 forms the modern speed-demon duo for VPNs and mobile connections.",
    newsItems: [
      {
        date: "Industry Standard",
        headline: "RFC 8439 makes ChaCha20-Poly1305 a mandatory TLS 1.3 cipher suite",
        blurb:
          "Used seamlessly alongside AES-GCM depending on client CPU capabilities.",
      },
    ],
  },
  ecdh: {
    id: "ecdh",
    larryQuip:
      "“Alice and Bob shout public points across a crowded coffee shop, and somehow both end up with the exact same private secret. Pretty, pretty good.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Classic Diffie-Hellman ported to elliptic curves. Secure as long as implementations validate peer points and pass the raw shared secret through a KDF like HKDF.",
      famousIncidentTitle: "The Missing Authentication Trap (MITM)",
      famousIncidentStory:
        "Pure ephemeral ECDH stops passive eavesdroppers (Eve), but without certificates or signatures (like TLS X.509 or Signal Safety Numbers), an active imposter could swap public keys in the middle.",
    },
    companiesUsingIt: [
      "Every HTTPS Website (TLS 1.3 ECDHE)",
      "Signal, WhatsApp & iMessage",
      "WireGuard & OpenSSH",
      "This App’s Alice & Bob Live Game!",
    ],
    soWhatTakeaway:
      "ECDH is how two strangers on the internet create a private encryption key in broad daylight without ever mailing a password.",
    newsItems: [
      {
        date: "Live Right Now",
        headline: "Try real ECDH across 4 curves in Tab 1 → Alice & Bob",
        blurb:
          "Watch Alice & Bob compute a·B === b·A locally while Supabase Postgres only ever stores public keys and ciphertext.",
      },
    ],
  },
  "ecdsa-eddsa": {
    id: "ecdsa-eddsa",
    larryQuip:
      "“A digital signature doesn’t hide the message—it proves nobody quietly changed ‘pay $10’ into ‘pay $10,000’ while you went to the bathroom.”",
    wasItHacked: {
      verdict: "Implementation Snafus",
      summary:
        "Cryptographically solid; ECDSA requires perfect per-signature randomness whereas EdDSA (Ed25519) removes RNG risk via deterministic nonces.",
      famousIncidentTitle: "Supabase’s 9× Faster ES256 Verification",
      famousIncidentStory:
        "Because every API call verifies a JWT signature, speeding up ES256 (P-256 ECDSA) verification directly lowers latency across millions of database requests.",
    },
    companiesUsingIt: [
      "Supabase Auth & Data API (ES256 JWTs)",
      "Bitcoin, Ethereum & Solana",
      "Apple App Store Code Signing",
      "GitHub Commit Verification",
    ],
    soWhatTakeaway:
      "Digital signatures are the backbone of JWTs, software updates, and Supabase’s new Launch Week 16 Trusted Partner tokens.",
    newsItems: [
      {
        date: "Nov 27, 2026",
        headline: "Supabase speeds up ES256 JWT verification by 9× (-89% time)",
        blurb:
          "Test real P-256 ES256 signing & scope-forgery detection in our LW16 Token Access Lab!",
        url: "https://supabase.com/changelog/data-api-faster-jwt-verification",
        isSupabaseLw16: true,
      },
    ],
  },
  "rsa-2048": {
    id: "rsa-2048",
    larryQuip:
      "“RSA is like my 1998 landline—it changed the world, it still technically works, and the cord is ten times bigger than it needs to be.”",
    wasItHacked: {
      verdict: "Quantum Warning",
      summary:
        "2048-bit RSA has never been factored classically (largest factored is 829 bits / RSA-250), but padding bugs like Bleichenbacher’s oracle haunt legacy libraries—and future quantum computers threaten both RSA & ECC.",
      famousIncidentTitle: "ROBOT & Bleichenbacher Padding Oracles (1998–2018)",
      famousIncidentStory:
        "Even decades after RSA’s invention, tiny error-message leaks in RSA PKCS#1 v1.5 decryption let researchers sign arbitrary messages on major web servers.",
    },
    companiesUsingIt: [
      "Legacy TLS Certificates",
      "PGP / GPG Email",
      "Enterprise Smart Cards & Banking",
      "Older SSH Keys",
    ],
    soWhatTakeaway:
      "RSA invented public-key crypto in 1977, but modern systems prefer 256-bit Elliptic Curves (12× smaller keys, faster, fewer padding traps).",
    newsItems: [
      {
        date: "2024–2030",
        headline: "NIST plans deprecation of 2048-bit RSA & ECC by 2030–2035",
        blurb:
          "Industry is migrating toward hybrid ECC + Post-Quantum ML-KEM / ML-DSA standards.",
      },
    ],
  },
  "sha-256": {
    id: "sha-256",
    larryQuip:
      "“Change one comma in War and Peace and SHA-256 gives you a totally unrecognizable fingerprint. Try un-blending that smoothie.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Zero collisions have ever been found for SHA-256 (unlike its retired ancestors MD5 and SHA-1). Even quantum Grover’s algorithm leaves it with 128-bit collision strength.",
      famousIncidentTitle: "Why SHA-1 Died (Google SHAttered, 2017)",
      famousIncidentStory:
        "Google & CWI Amsterdam generated two different PDFs with the exact same SHA-1 hash in 2017—forcing Git, browsers, and CAs to standardize on SHA-256.",
    },
    companiesUsingIt: [
      "Bitcoin Proof-of-Work",
      "TLS Certificates & OAuth PKCE (S256)",
      "Git & Docker Image Digests",
      "HKDF-SHA256 & ES256 Signatures",
    ],
    soWhatTakeaway:
      "Try typing one letter in the live Avalanche Grid in the center canvas—flipping 1 bit flips ~50% of the entire 256-bit fingerprint!",
    newsItems: [
      {
        date: "Everyday Crypto",
        headline: "Powers OAuth 2.0 PKCE (S256) in Supabase Auth & Trusted Partners",
        blurb:
          "Hashes temporary code verifiers so intercepted OAuth redirects can’t be redeemed by an attacker.",
      },
    ],
  },
  blake3: {
    id: "blake3",
    larryQuip:
      "“Same airtight fingerprint as SHA-256, except it runs eight blenders at once in parallel. Finally, somebody respecting my time.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Built on the SHA-3 finalist BLAKE2 lineage with a binary Merkle tree structure, achieving multi-GB/s hashing speeds on modern CPUs with zero known weaknesses.",
      famousIncidentTitle: "Built for Multi-Core Era (2020)",
      famousIncidentStory:
        "SHA-256 processes data serially block by block; BLAKE3 chunks files into 1 KiB leaves so SIMD & multi-core CPUs can hash giant artifacts in milliseconds.",
    },
    companiesUsingIt: [
      "Rust Cargo & Build Caches",
      "Bazel & Turborepo Content Hashing",
      "IPFS / Iroh Content Addressing",
      "Modern Backup Tools",
    ],
    soWhatTakeaway:
      "BLAKE3 is the go-to modern hash whenever you need cryptographic integrity on gigabytes of files without waiting around.",
    newsItems: [
      {
        date: "2024–2026",
        headline: "Rapid adoption across developer toolchains & cloud caches",
        blurb:
          "Delivers 4× to 10× speedups over SHA-256 while supporting keyed hashing and key derivation natively.",
      },
    ],
  },
  "hkdf-sha256": {
    id: "hkdf-sha256",
    larryQuip:
      "“You don’t drink straight from the hose—you run it through a Brita filter. HKDF is the Brita filter between an elliptic curve and AES.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Standardized in RFC 5869 by Hugo Krawczyk, HKDF uses HMAC-SHA256 in Extract + Expand phases to turn raw ECDH coordinates into uniform, domain-separated keys.",
      famousIncidentTitle: "Why Raw Curve Points Shouldn’t Go Straight into AES",
      famousIncidentStory:
        "Raw elliptic curve x-coordinates aren’t uniformly random across all 256 bits. HKDF mixes in a random salt and context label (`info`) so every session key is cryptographically clean.",
    },
    companiesUsingIt: [
      "TLS 1.3 Key Schedule",
      "Signal Double Ratchet",
      "Noise Protocol (WhatsApp & WireGuard)",
      "This App’s Alice & Bob Pipeline!",
    ],
    soWhatTakeaway:
      "Every time Alice clicks Encrypt in Tab 1, HKDF-SHA256 distills the curve’s shared secret + a fresh 16-byte salt into a crisp 256-bit AES key.",
    newsItems: [
      {
        date: "Web Standard",
        headline: "Built directly into every browser via Web Crypto `crypto.subtle`",
        blurb:
          "Zero third-party dependencies needed to run RFC 5869 HKDF natively in Chrome, Safari, and Firefox.",
      },
    ],
  },
  argon2id: {
    id: "argon2id",
    larryQuip:
      "“Passwords are terrible—people pick ‘Fluffy123’. Argon2id forces attackers to burn through mountains of RAM for every single guess.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Winner of the Password Hashing Competition (2015). Memory-hard design defeats GPU and ASIC brute-force rigs that crush fast hashes like SHA-256.",
      famousIncidentTitle: "Why Fast Hashes Fail for Passwords (2012 LinkedIn Breach)",
      famousIncidentStory:
        "Unsalted SHA-1 password hashes were cracked by the millions on consumer GPUs in hours. Argon2id intentionally demands megabytes of RAM per guess so cracking becomes economically absurd.",
    },
    companiesUsingIt: [
      "1Password & Bitwarden",
      "OWASP #1 Recommended Password Hash",
      "Modern Auth Backends",
      "Disk Encryption Key Wrapping",
    ],
    soWhatTakeaway:
      "Never store passwords with plain SHA-256! Use Argon2id (or better yet, Passkeys + short-lived OAuth tokens like Supabase LW16).",
    newsItems: [
      {
        date: "OWASP 2026",
        headline: "Argon2id remains the #1 password hashing standard worldwide",
        blurb:
          "Combines Argon2i (side-channel defense) and Argon2d (GPU resistance) in one safe default.",
      },
    ],
  },
  "ml-kem": {
    id: "ml-kem",
    larryQuip:
      "“Quantum computers might someday crack elliptic curves, so mathematicians hid a secret dot inside a 700-dimensional noisy crystal maze. Good luck with that.”",
    wasItHacked: {
      verdict: "Unbroken",
      summary:
        "Standardized by NIST as FIPS 203 (formerly CRYSTALS-Kyber) in 2024 to survive future fault-tolerant quantum computers running Shor’s algorithm.",
      famousIncidentTitle: "Defending Against ‘Harvest Now, Decrypt Later’",
      famousIncidentStory:
        "Even before large quantum computers exist, nation-state eavesdroppers can record encrypted traffic today hoping to decrypt it in 10–15 years. Hybrid X25519 + ML-KEM-768 shuts that door right now.",
    },
    companiesUsingIt: [
      "Chrome, Firefox & Edge (TLS 1.3 Hybrid)",
      "Cloudflare Edge Network",
      "Apple iMessage PQ3",
      "Signal PQXDH",
    ],
    soWhatTakeaway:
      "You’re probably ALREADY using post-quantum cryptography today—over half of Chrome traffic to Cloudflare already negotiates X25519 + ML-KEM-768!",
    newsItems: [
      {
        date: "2024–2026",
        headline: "NIST FIPS 203 (ML-KEM) ships live across mainstream browsers",
        blurb:
          "Combined with X25519 in hybrid handshakes so connections stay safe even if either classical or lattice math ever had a surprise.",
      },
    ],
  },
};
