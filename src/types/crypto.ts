export type SupportedDemoCurveId = "p256" | "secp256k1" | "x25519" | "p384";

export interface CryptoFamily {
  id: string;
  name: string;
  tagline: string;
  analogy: string;
  description: string;
  accent_color: string;
  icon: string;
  sort_order: number;
}

export interface CryptoAlgorithm {
  id: string;
  family_id: string;
  name: string;
  short_name: string;
  summary: string;
  analogy: string;
  how_it_works: string;
  key_size_bits: number;
  security_bits: number;
  difficulty: "beginner" | "intermediate" | "advanced";
  used_in: string[];
  status: "recommended" | "legacy" | "emerging";
  demo_curve_id: string | null;
  sort_order: number;
}

export interface EllipticCurveInfo {
  id: string;
  name: string;
  aliases: string[];
  form: string;
  equation_display: string;
  field_prime_display: string;
  key_bits: number;
  security_bits: number;
  rsa_equivalent_bits: number;
  primary_use: string;
  supports_demo_ecdh: boolean;
  tagline: string;
  beginner_explanation: string;
  used_in: string[];
  plot_type: "weierstrass" | "koblitz" | "montgomery" | "edwards";
  plot_a: number;
  plot_b: number;
  accent_color: string;
  sort_order: number;
}

export interface DemoRoom {
  id: string;
  room_code: string;
  curve_id: string;
  mode: "sandbox" | "two-device";
  alice_public_key: string;
  bob_public_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface EncryptedMessageRow {
  id: string;
  room_id: string;
  room_code: string;
  curve_id: string;
  sender: "alice" | "bob";
  sender_public_key: string;
  hkdf_salt_hex: string;
  iv_hex: string;
  ciphertext_hex: string;
  plaintext_length: number;
  created_at: string;
}

export interface CurveUsageStat {
  curve_id: string;
  count: number;
}

export interface PartnerTokenEventRow {
  id: string;
  session_code: string;
  partner_name: string;
  postgres_role: string;
  scope: "database_token_access:read" | "database_token_access:write";
  connection_mode: "supavisor_jit" | "direct_ssl";
  event_type:
    | "token_minted"
    | "handshake_verified"
    | "token_rotated"
    | "tamper_blocked"
    | "replay_blocked"
    | "ssl_enforced_reject"
    | "jit_flag_missing"
    | "access_revoked";
  jwt_kid: string;
  signature_valid: boolean;
  detail: string;
  created_at: string;
}

export interface InitialCatalogData {
  families: CryptoFamily[];
  algorithms: CryptoAlgorithm[];
  curves: EllipticCurveInfo[];
  recentMessages: EncryptedMessageRow[];
  curveStats: Record<string, number>;
  recentPartnerEvents: PartnerTokenEventRow[];
}
