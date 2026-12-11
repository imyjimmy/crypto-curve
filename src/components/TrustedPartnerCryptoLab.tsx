"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  Database,
  ExternalLink,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  Zap,
} from "lucide-react";
import type { PartnerTokenEventRow, SupportedDemoCurveId } from "@/types/crypto";
import {
  generateEs256SigningKeyPair,
  generateRoomCode,
  signPartnerJwtEs256,
  tamperPartnerJwtScope,
  verifyPartnerJwtEs256,
  type Es256SigningKeyPair,
  type JwtVerificationResult,
  type SignedPartnerJwt,
} from "@/lib/ecc-engine";
import { getSupabaseClient } from "@/lib/supabase";

interface TrustedPartnerCryptoLabProps {
  recentPartnerEvents: PartnerTokenEventRow[];
  onPartnerEventLogged?: (event: PartnerTokenEventRow) => void;
  onJumpToDemo: (curveId: SupportedDemoCurveId) => void;
}

interface PartnerPreset {
  id: string;
  name: string;
  rolePrefix: string;
  clientId: string;
  useCase: string;
}

const LAUNCH_PARTNERS: PartnerPreset[] = [
  {
    id: "stripe",
    name: "Stripe Data Pipeline",
    rolePrefix: "stripe_pipeline_user",
    clientId: "3f9a2c1e8b40",
    useCase: "Syncs billing & invoices into Postgres",
  },
  {
    id: "grafana",
    name: "Grafana Observability",
    rolePrefix: "grafana_obs_user",
    clientId: "7a1d9e04c211",
    useCase: "Queries pg_stat_activity & metrics",
  },
  {
    id: "stacksync",
    name: "Stacksync",
    rolePrefix: "stacksync_etl_user",
    clientId: "b4c820f1a90e",
    useCase: "Two-way real-time CRM ↔ Postgres sync",
  },
  {
    id: "postgresai",
    name: "PostgresAI",
    rolePrefix: "postgresai_adv_user",
    clientId: "e8124b7c5d3a",
    useCase: "Index & query performance diagnostics",
  },
];

const DEMO_PROJECT_REF = "yltnwzgiqgixpksddiah";

interface HandshakeCheck {
  label: string;
  cryptoPrimitive: string;
  status: "pass" | "fail" | "idle";
  detail: string;
}

export function TrustedPartnerCryptoLab({
  recentPartnerEvents,
  onPartnerEventLogged,
  onJumpToDemo,
}: TrustedPartnerCryptoLabProps) {
  const supabase = useMemo(() => getSupabaseClient(), []);

  const [sessionCode] = useState<string>(() => generateRoomCode());
  const [partner, setPartner] = useState<PartnerPreset>(LAUNCH_PARTNERS[0]);
  const [scope, setScope] = useState<
    "database_token_access:read" | "database_token_access:write"
  >("database_token_access:read");
  const [connectionMode, setConnectionMode] = useState<
    "supavisor_jit" | "direct_ssl"
  >("supavisor_jit");

  // Real client-side P-256 ES256 signing authority (simulating Supabase's JWKS control plane)
  const [signingKey, setSigningKey] = useState<Es256SigningKeyPair | null>(null);
  const [signedJwt, setSignedJwt] = useState<SignedPartnerJwt | null>(null);
  const [activeTokenStr, setActiveTokenStr] = useState<string | null>(null);
  const [isTampered, setIsTampered] = useState(false);

  // Refresh token rotation state (single-use rotation!)
  const [refreshGen, setRefreshGen] = useState(1);
  const [activeRefreshToken, setActiveRefreshToken] = useState<string>("");
  const [retiredRefreshTokens, setRetiredRefreshTokens] = useState<string[]>(
    []
  );

  // Revocation & connection simulation toggles
  const [isRevoked, setIsRevoked] = useState(false);
  const [sslVerifyFull, setSslVerifyFull] = useState(true);
  const [includeJitFlag, setIncludeJitFlag] = useState(true);
  const [showJwks, setShowJwks] = useState(false);

  // Latest verification / attack outcome
  const [lastCheckBanner, setLastCheckBanner] = useState<{
    ok: boolean;
    title: string;
    detail: string;
    verifyMs?: number;
  } | null>(null);
  const [handshakeChecks, setHandshakeChecks] = useState<HandshakeCheck[]>([]);
  const [activeSessionPid, setActiveSessionPid] = useState<number | null>(null);
  const [isLogging, setIsLogging] = useState(false);

  const postgresRole = `${partner.rolePrefix}_${partner.clientId.slice(0, 8)}`;

  const logEventToSupabase = useCallback(
    async (params: {
      eventType: PartnerTokenEventRow["event_type"];
      jwtKid: string;
      signatureValid: boolean;
      detail: string;
      overrideScope?: "database_token_access:read" | "database_token_access:write";
      overridePartner?: string;
      overrideRole?: string;
      overrideConn?: "supavisor_jit" | "direct_ssl";
    }) => {
      setIsLogging(true);
      try {
        const { data } = await supabase
          .from("partner_token_events")
          .insert({
            session_code: sessionCode,
            partner_name: params.overridePartner ?? partner.name,
            postgres_role: params.overrideRole ?? postgresRole,
            scope: params.overrideScope ?? scope,
            connection_mode: params.overrideConn ?? connectionMode,
            event_type: params.eventType,
            jwt_kid: params.jwtKid,
            signature_valid: params.signatureValid,
            detail: params.detail.slice(0, 390),
          })
          .select("*")
          .single();

        if (data) {
          onPartnerEventLogged?.(data as PartnerTokenEventRow);
        }
      } finally {
        setIsLogging(false);
      }
    },
    [
      connectionMode,
      onPartnerEventLogged,
      partner.name,
      postgresRole,
      scope,
      sessionCode,
      supabase,
    ]
  );

  const mintFreshToken = useCallback(
    (
      key: Es256SigningKeyPair,
      p: PartnerPreset,
      sc: "database_token_access:read" | "database_token_access:write",
      gen: number
    ) => {
      const now = Math.floor(Date.now() / 1000);
      const roleName = `${p.rolePrefix}_${p.clientId.slice(0, 8)}`;
      const rand = new Uint8Array(6);
      globalThis.crypto.getRandomValues(rand);
      const hexRand = Array.from(rand)
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");

      const minted = signPartnerJwtEs256(key, {
        iss: "https://api.supabase.com",
        sub: `org_grant_${p.id}`,
        aud: "postgres-jit",
        partner: p.name,
        client_id: p.clientId,
        role: roleName,
        scope: sc,
        project_refs: [DEMO_PROJECT_REF],
        jti: `sbp_oauth_${hexRand}`,
        refresh_generation: gen,
        iat: now,
        exp: now + 86400, // 24-hour TTL per Supabase docs
      });

      const rt = `sbr_v${gen}_${hexRand}`;
      return { minted, rt, roleName };
    },
    []
  );

  // Initialize P-256 signing keypair & first real ES256 token on client mount
  useEffect(() => {
    const key = generateEs256SigningKeyPair();
    setSigningKey(key);
    const { minted, rt } = mintFreshToken(key, partner, scope, 1);
    setSignedJwt(minted);
    setActiveTokenStr(minted.token);
    setActiveRefreshToken(rt);
    setRefreshGen(1);
    setRetiredRefreshTokens([]);
    setIsRevoked(false);
    setIsTampered(false);
    setActiveSessionPid(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-mint token cleanly when partner or scope changes
  const handleReauthorize = async (
    nextPartner = partner,
    nextScope = scope
  ) => {
    const key = signingKey ?? generateEs256SigningKeyPair();
    if (!signingKey) setSigningKey(key);

    const { minted, rt, roleName } = mintFreshToken(key, nextPartner, nextScope, 1);
    setPartner(nextPartner);
    setScope(nextScope);
    setSignedJwt(minted);
    setActiveTokenStr(minted.token);
    setActiveRefreshToken(rt);
    setRefreshGen(1);
    setRetiredRefreshTokens([]);
    setIsRevoked(false);
    setIsTampered(false);
    setSslVerifyFull(true);
    setIncludeJitFlag(true);
    setActiveSessionPid(null);
    setHandshakeChecks([]);
    setLastCheckBanner({
      ok: true,
      title: `Authorized ${nextPartner.name} & signed fresh 24h ES256 token`,
      detail: `Provisioned passwordless Postgres role "${roleName}" via POST /partners/database-access/projects/${DEMO_PROJECT_REF} and enforced SSL.`,
      verifyMs: minted.signElapsedMs,
    });

    await logEventToSupabase({
      eventType: "token_minted",
      jwtKid: key.kid,
      signatureValid: true,
      detail: `OAuth authorized (${nextScope}) · ES256 signed in ${minted.signElapsedMs}ms · role ${roleName}`,
      overridePartner: nextPartner.name,
      overrideRole: roleName,
      overrideScope: nextScope,
    });
  };

  // Run the full cryptographic verification handshake (TLS -> Supavisor JIT -> ES256 -> Postgres Role)
  const runCryptographicHandshake = async (overrides?: {
    tokenOverride?: string;
    sslOverride?: boolean;
    jitOverride?: boolean;
    revokedOverride?: boolean;
    tamperedOverride?: boolean;
  }) => {
    if (!signingKey || !activeTokenStr) return;

    const tokenToTest = overrides?.tokenOverride ?? activeTokenStr;
    const useSsl = overrides?.sslOverride ?? sslVerifyFull;
    const useJit = overrides?.jitOverride ?? includeJitFlag;
    const revokedNow = overrides?.revokedOverride ?? isRevoked;
    const tamperedNow = overrides?.tamperedOverride ?? isTampered;

    const checks: HandshakeCheck[] = [];

    // 1. Mandatory TLS / SSL verify-full check
    if (!useSsl) {
      checks.push({
        label: "1. TLS 1.3 + X.509 Certificate Pinning",
        cryptoPrimitive: "ECDHE + RSA/ECDSA CA (prod-ca-2021.crt)",
        status: "fail",
        detail:
          "REJECTED: `SSL connection is required for user`. Without sslmode=verify-full, a network attacker could steal PGPASSWORD=$ACCESS_TOKEN in transit.",
      });
      checks.push({
        label: "2. Supavisor / Postgres JIT Auth Provider",
        cryptoPrimitive: "Token-auth routing (no stored DB password)",
        status: "idle",
        detail: "Skipped — connection closed before authentication.",
      });
      checks.push({
        label: "3. ES256 (P-256 ECDSA) JWT Verification",
        cryptoPrimitive: "ECDSA P-256 + SHA-256 against JWKS",
        status: "idle",
        detail: "Skipped — TLS required first.",
      });
      setHandshakeChecks(checks);
      setActiveSessionPid(null);
      setLastCheckBanner({
        ok: false,
        title: "Blocked: SSL connection is required for user",
        detail:
          "Database Token Access automatically turns on SSL enforcement so OAuth bearer tokens never travel unencrypted. Connect with sslmode=verify-full&sslrootcert=prod-ca-2021.crt.",
      });
      await logEventToSupabase({
        eventType: "ssl_enforced_reject",
        jwtKid: signingKey.kid,
        signatureValid: false,
        detail: "Connection refused: SSL enforcement rejected non-TLS client before token exchange.",
      });
      return;
    }

    checks.push({
      label: "1. TLS 1.3 + X.509 Certificate Pinning",
      cryptoPrimitive: "ECDHE + prod-ca-2021.crt (sslmode=verify-full)",
      status: "pass",
      detail:
        "Server identity verified against Supabase root CA; encrypted TLS tunnel established before sending Bearer token.",
    });

    // 2. Supavisor jit=true routing check
    if (connectionMode === "supavisor_jit" && !useJit) {
      checks.push({
        label: "2. Supavisor Shared Pooler Routing",
        cryptoPrimitive: "options=-c jit=true",
        status: "fail",
        detail:
          "REJECTED: `unsupported or invalid secret format (EAUTHQUERY)`. Without jit=true, Supavisor looks for a SCRAM password hash that this passwordless role does not have!",
      });
      checks.push({
        label: "3. ES256 (P-256 ECDSA) JWT Verification",
        cryptoPrimitive: "ECDSA P-256 + SHA-256",
        status: "idle",
        detail: "Not reached — pooler did not invoke JIT auth provider.",
      });
      setHandshakeChecks(checks);
      setActiveSessionPid(null);
      setLastCheckBanner({
        ok: false,
        title: "Blocked: unsupported or invalid secret format (EAUTHQUERY)",
        detail:
          "Partner roles have NO Postgres password stored. On the shared pooler (Supavisor), pass options=-c%20jit%3Dtrue so it validates the OAuth token via Supabase's JIT provider.",
      });
      await logEventToSupabase({
        eventType: "jit_flag_missing",
        jwtKid: signingKey.kid,
        signatureValid: false,
        detail: "Supavisor rejected connection: missing options=-c jit=true for passwordless role.",
      });
      return;
    }

    checks.push({
      label:
        connectionMode === "supavisor_jit"
          ? "2. Supavisor Pooler JIT Routing"
          : "2. Direct Postgres 17.6+ JIT Hook",
      cryptoPrimitive:
        connectionMode === "supavisor_jit"
          ? "options=-c jit=true (no DB connection held while checking)"
          : "Direct Postgres 17.6+ JIT auth validation",
      status: "pass",
      detail:
        connectionMode === "supavisor_jit"
          ? "Supavisor intercepts jit=true, strips it before Postgres, and validates PGPASSWORD against Supabase's JIT auth provider."
          : "Postgres 17.6+ invokes JIT token verification directly for the passwordless partner role.",
    });

    // 3. REAL P-256 ECDSA (ES256) Cryptographic Verification!
    const jwtResult: JwtVerificationResult = verifyPartnerJwtEs256(
      tokenToTest,
      signingKey.publicKeyHex,
      {
        expectedProjectRef: DEMO_PROJECT_REF,
        revoked: revokedNow,
      }
    );

    if (!jwtResult.valid) {
      checks.push({
        label: "3. ES256 (P-256 ECDSA) Signature & Grant Check",
        cryptoPrimitive: `p256.verify(sig, sha256(header.payload), ${signingKey.kid})`,
        status: "fail",
        detail: jwtResult.reason,
      });
      setHandshakeChecks(checks);
      setActiveSessionPid(null);
      setLastCheckBanner({
        ok: false,
        title: revokedNow
          ? "Connection Refused: OAuth Authorization Revoked"
          : "Attack Blocked: Real P-256 ECDSA Signature Mismatch!",
        detail: jwtResult.reason,
        verifyMs: jwtResult.verifyElapsedMs,
      });
      await logEventToSupabase({
        eventType: revokedNow ? "access_revoked" : "tamper_blocked",
        jwtKid: signingKey.kid,
        signatureValid: false,
        detail: tamperedNow
          ? `Tampered scope claim rejected by real P-256 ES256 verification (${jwtResult.verifyElapsedMs}ms)`
          : jwtResult.reason,
      });
      return;
    }

    checks.push({
      label: "3. ES256 (P-256 ECDSA) Signature & Scope Check",
      cryptoPrimitive: `Real p256.verify() in ${jwtResult.verifyElapsedMs}ms · kid ${signingKey.kid}`,
      status: "pass",
      detail: `Verified cryptographic signature, 24h TTL, and project scope (${DEMO_PROJECT_REF}). No raw master DB password ever existed in the partner's vault!`,
    });

    const pid = 14000 + Math.floor(Math.random() * 9000);
    checks.push({
      label: "4. Dedicated Postgres Role Session Active",
      cryptoPrimitive:
        scope === "database_token_access:read"
          ? `${postgresRole} → supabase_read_only_user + pg_monitor`
          : `${postgresRole} → postgres role + pg_monitor`,
      status: "pass",
      detail: `Auditable in pg_stat_activity (pid=${pid}, usename='${postgresRole}'). Instant revocation kills this PID immediately.`,
    });

    setHandshakeChecks(checks);
    setActiveSessionPid(pid);
    setLastCheckBanner({
      ok: true,
      title: `Postgres Session Authenticated as ${postgresRole}`,
      detail: `Real P-256 ES256 signature verified in ${jwtResult.verifyElapsedMs}ms over TLS verify-full. Master database password was never shared.`,
      verifyMs: jwtResult.verifyElapsedMs,
    });

    await logEventToSupabase({
      eventType: "handshake_verified",
      jwtKid: signingKey.kid,
      signatureValid: true,
      detail: `TLS verify-full + ES256 (${jwtResult.verifyElapsedMs}ms) verified → active session pid=${pid}`,
    });
  };

  // Attack: Tamper with JWT scope (read -> write) without private signing key!
  const handleToggleTamperJwt = async () => {
    if (!signedJwt) return;
    if (!isTampered) {
      const forged = tamperPartnerJwtScope(signedJwt.token);
      setActiveTokenStr(forged);
      setIsTampered(true);
      await runCryptographicHandshake({
        tokenOverride: forged,
        tamperedOverride: true,
      });
    } else {
      setActiveTokenStr(signedJwt.token);
      setIsTampered(false);
      await runCryptographicHandshake({
        tokenOverride: signedJwt.token,
        tamperedOverride: false,
      });
    }
  };

  // Single-use refresh token rotation!
  const handleRotateRefreshToken = async () => {
    if (!signingKey) return;
    if (isRevoked) {
      setLastCheckBanner({
        ok: false,
        title: "Refresh Rejected: 404 No such refresh token found",
        detail:
          "Because this partner was revoked in Organization Settings, all refresh tokens were purged immediately.",
      });
      return;
    }

    const oldRt = activeRefreshToken;
    const nextGen = refreshGen + 1;
    const { minted, rt } = mintFreshToken(signingKey, partner, scope, nextGen);

    setRetiredRefreshTokens((prev) => [oldRt, ...prev].slice(0, 5));
    setActiveRefreshToken(rt);
    setRefreshGen(nextGen);
    setSignedJwt(minted);
    setActiveTokenStr(minted.token);
    setIsTampered(false);

    setLastCheckBanner({
      ok: true,
      title: `Rotated Single-Use Refresh Token (Gen #${nextGen})`,
      detail: `Old refresh token "${oldRt}" was invalidated immediately on use. Fresh 24h ES256 access token minted in ${minted.signElapsedMs}ms.`,
      verifyMs: minted.signElapsedMs,
    });

    await logEventToSupabase({
      eventType: "token_rotated",
      jwtKid: signingKey.kid,
      signatureValid: true,
      detail: `Single-use rotation Gen #${nextGen}: invalidated ${oldRt}, minted new 24h ES256 JWT`,
    });
  };

  // Attack: Replay a stolen previously-used refresh token!
  const handleReplayOldRefresh = async () => {
    if (!signingKey || retiredRefreshTokens.length === 0) return;
    const stolen = retiredRefreshTokens[0];
    setLastCheckBanner({
      ok: false,
      title: `Replay Blocked: 404 No such refresh token found (${stolen})`,
      detail:
        "Supabase rotates refresh tokens on every single use and immediately invalidates the old one. If an attacker steals an older refresh token, replay fails instantly!",
    });
    await logEventToSupabase({
      eventType: "replay_blocked",
      jwtKid: signingKey.kid,
      signatureValid: false,
      detail: `Blocked stolen refresh token replay (${stolen}) — single-use token already burned`,
    });
  };

  // Instant Kill Switch: Revoke OAuth App in Org Settings
  const handleRevoke = async () => {
    if (!signingKey) return;
    const prevPid = activeSessionPid;
    setIsRevoked(true);
    setActiveSessionPid(null);
    setRetiredRefreshTokens((prev) =>
      activeRefreshToken ? [activeRefreshToken, ...prev].slice(0, 5) : prev
    );
    setLastCheckBanner({
      ok: false,
      title: `Instant Revocation Executed for ${partner.name}`,
      detail: prevPid
        ? `Closed open Postgres session pid=${prevPid} immediately and rejected all new token logins—your master DB password didn't even need rotating!`
        : "Revoked OAuth grant in org settings—Supabase immediately refuses new connections and purges active tokens without touching your DB password.",
    });
    setHandshakeChecks([
      {
        label: "Organization Revocation Broadcast",
        cryptoPrimitive: "OAuth Grant Revoked + pg_terminate_backend()",
        status: "fail",
        detail: `Role "${postgresRole}" cut off immediately. Other integrations and your primary password remain unaffected.`,
      },
    ]);

    await logEventToSupabase({
      eventType: "access_revoked",
      jwtKid: signingKey.kid,
      signatureValid: false,
      detail: `Instant org revocation: terminated role ${postgresRole} without rotating master DB password`,
    });
  };

  const tokenParts = (activeTokenStr ?? "").split(".");
  const psqlCommand =
    connectionMode === "supavisor_jit"
      ? `PGPASSWORD="$ACCESS_TOKEN" psql \\\n  "postgresql://aws-0-us-east-2.pooler.supabase.com:6543/postgres?user=${postgresRole}.${DEMO_PROJECT_REF}${sslVerifyFull ? "&sslmode=verify-full&sslrootcert=prod-ca-2021.crt" : "&sslmode=disable"}${includeJitFlag ? "&options=-c%20jit%3Dtrue" : ""}"`
      : `PGPASSWORD="$ACCESS_TOKEN" psql \\\n  "postgresql://db.${DEMO_PROJECT_REF}.supabase.co:5432/postgres?user=${postgresRole}${sslVerifyFull ? "&sslmode=verify-full&sslrootcert=prod-ca-2021.crt" : "&sslmode=disable"}"`;

  return (
    <div className="space-y-6">
      {/* Launch Week 16 Spotlight Header */}
      <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/35 via-slate-900/75 to-slate-950 p-5 sm:p-6 backdrop-blur-md">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                <Sparkles className="h-3 w-3" />
                Launch Week 16 · Dec 9, 2026
              </span>
              <span className="rounded-full border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-200">
                Private Alpha · Cryptographic Deep-Dive
              </span>
              <span className="rounded-full border border-violet-500/35 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200">
                Real P-256 ES256 Signatures
              </span>
            </div>

            <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">
              How Supabase&apos;s{" "}
              <span className="text-emerald-300">
                Database Token Access for Trusted Partners
              </span>{" "}
              Works Cryptographically
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">
              Just launched in Launch Week 16 (Day 3), Trusted Partner integrations
              like <strong className="text-white">Stripe</strong>,{" "}
              <strong className="text-white">Grafana</strong>, and{" "}
              <strong className="text-white">Stacksync</strong> no longer ask for
              your master Postgres password. Instead, Supabase combines{" "}
              <span className="text-cyan-300 font-medium">
                project-scoped OAuth
              </span>
              ,{" "}
              <span className="text-emerald-300 font-medium">
                short-lived ES256 (P-256) tokens
              </span>
              ,{" "}
              <span className="text-amber-300 font-medium">
                mandatory TLS verify-full
              </span>
              , and{" "}
              <span className="text-violet-300 font-medium">
                passwordless dedicated Postgres roles
              </span>
              . Test every cryptographic layer live below!
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <a
              href="https://supabase.com/blog/secure-database-access-for-trusted-partners"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-400/50 hover:text-white"
            >
              Read LW16 Blog
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="https://supabase.com/changelog/data-api-faster-jwt-verification"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
            >
              9× Faster ES256 JWTs
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Old Way vs New Way Comparison */}
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-rose-500/25 bg-rose-950/20 p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-rose-300">
              <AlertTriangle className="h-4 w-4" />
              Old Way: Pasting Your Raw DB Password
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
              <li>
                • Static master password lives forever in a third-party database
              </li>
              <li>
                • Full <code className="text-rose-300">postgres</code> blast
                radius—indistinguishable from your own queries in logs
              </li>
              <li>
                • Rotating your password breaks every connected integration at
                once
              </li>
            </ul>
          </div>

          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              New LW16 Way: Database Token Access (Zero Raw Password)
            </div>
            <ul className="mt-2 space-y-1.5 text-xs text-slate-300">
              <li>
                • Short-lived <strong>24h OAuth token</strong> + single-use
                rotating refresh token over mandatory{" "}
                <code className="text-emerald-300">sslmode=verify-full</code>
              </li>
              <li>
                • Dedicated passwordless Postgres role (
                <code className="text-cyan-300">{postgresRole}</code>) isolated
                in <code className="text-slate-200">pg_stat_activity</code>
              </li>
              <li>
                • Project-scoped (up to 10 projects) +{" "}
                <strong>instant revocation</strong> kills active sessions
                without rotating your DB password
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Interactive Configuration Bar */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-5">
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Partner Picker */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              1. Trusted Partner OAuth App
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {LAUNCH_PARTNERS.map((p) => {
                const active = p.id === partner.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void handleReauthorize(p, scope)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-2 text-left text-xs font-semibold transition ${
                      active
                        ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-200"
                        : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-white"
                    }`}
                  >
                    {p.name.split(" ")[0]}
                    <div className="text-[10px] font-normal text-slate-400 truncate">
                      {p.useCase}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scope Picker */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              2. OAuth Consent Scope (Postgres Role Mapping)
            </div>
            <div className="mt-2 space-y-1.5">
              {(
                [
                  {
                    id: "database_token_access:read",
                    label: "Read only",
                    desc: "Maps to supabase_read_only_user + pg_monitor",
                  },
                  {
                    id: "database_token_access:write",
                    label: "Read and write",
                    desc: "Acts as postgres role + pg_monitor (bypasses RLS)",
                  },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleReauthorize(partner, s.id)}
                  className={`w-full cursor-pointer rounded-lg border px-3 py-2 text-left transition ${
                    scope === s.id
                      ? "border-cyan-400/60 bg-cyan-500/15 text-cyan-100"
                      : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>{s.label}</span>
                    <code className="text-[10px] text-cyan-300">{s.id}</code>
                  </div>
                  <div className="text-[10px] text-slate-400">{s.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Transport Path Picker */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              3. Postgres 17.6+ Connection Path
            </div>
            <div className="mt-2 space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setConnectionMode("supavisor_jit");
                  setIncludeJitFlag(true);
                }}
                className={`w-full cursor-pointer rounded-lg border px-3 py-2 text-left transition ${
                  connectionMode === "supavisor_jit"
                    ? "border-violet-400/60 bg-violet-500/15 text-violet-100"
                    : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Supavisor Shared Pooler</span>
                  <code className="text-[10px] text-violet-300">jit=true</code>
                </div>
                <div className="text-[10px] text-slate-400">
                  Port 6543 · validates token before holding a DB connection
                </div>
              </button>
              <button
                type="button"
                onClick={() => setConnectionMode("direct_ssl")}
                className={`w-full cursor-pointer rounded-lg border px-3 py-2 text-left transition ${
                  connectionMode === "direct_ssl"
                    ? "border-violet-400/60 bg-violet-500/15 text-violet-100"
                    : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Direct Postgres 17.6+</span>
                  <code className="text-[10px] text-violet-300">
                    verify-full
                  </code>
                </div>
                <div className="text-[10px] text-slate-400">
                  Port 5432 · direct TLS connection with prod-ca-2021.crt
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Interactive Cryptographic Split: Live Token & Attacks (Left) + Handshake Verification & Session (Right) */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* LEFT: Real ES256 Token Anatomy + API Setup + Attack Triggers */}
        <div className="lg:col-span-6 space-y-4">
          {/* Card 1: Real ES256 JWT Inspector */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">
                  Live ES256 (P-256 ECDSA) OAuth Access Token
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowJwks((v) => !v)}
                className="cursor-pointer rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] text-cyan-300 hover:border-cyan-400/50"
              >
                {showJwks ? "Hide Public JWK" : "View /.well-known/jwks.json"}
              </button>
            </div>

            <p className="mt-1 text-xs text-slate-400">
              Signed right now in your browser using{" "}
              <span className="font-mono text-emerald-300">
                @noble/curves P-256 (ES256)
              </span>
              —the exact elliptic curve family Supabase just sped up{" "}
              <strong className="text-slate-200">9× (-89% latency)</strong> in
              Data API JWT verification!
            </p>

            {/* Color-coded JWT display */}
            <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[10.5px] break-all leading-relaxed">
              <span className="text-cyan-300" title="JWT Header (alg: ES256)">
                {tokenParts[0] || "…"}
              </span>
              <span className="text-slate-600">.</span>
              <span
                className={
                  isTampered
                    ? "bg-rose-500/25 text-rose-200 px-0.5 rounded"
                    : "text-violet-300"
                }
                title="JWT Payload Claims (scope, role, project_refs, 24h exp)"
              >
                {tokenParts[1] || "…"}
              </span>
              <span className="text-slate-600">.</span>
              <span
                className="text-emerald-300"
                title="P-256 ECDSA Signature (64 bytes r||s)"
              >
                {tokenParts[2] || "…"}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap gap-3 text-[10px] font-mono">
              <span className="text-cyan-300">■ Header (ES256 + kid)</span>
              <span className={isTampered ? "text-rose-300" : "text-violet-300"}>
                ■ Payload ({isTampered ? "TAMPERED: write!" : `scope: ${scope.split(":")[1]}`})
              </span>
              <span className="text-emerald-300">
                ■ P-256 ECDSA Signature (immutable)
              </span>
            </div>

            {showJwks && signingKey && (
              <pre className="mt-3 overflow-x-auto rounded-xl border border-cyan-500/30 bg-slate-950 p-3 font-mono text-[10px] text-cyan-200">
                {JSON.stringify({ keys: [signingKey.jwkPublic] }, null, 2)}
              </pre>
            )}

            {/* Real Setup API + psql Command */}
            <div className="mt-4 space-y-2.5">
              <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Terminal className="h-3 w-3 text-emerald-400" />
                    Step A · Role Setup API (Once per project)
                  </span>
                  <span className="font-mono text-emerald-300">200 OK</span>
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[10.5px] text-slate-300">
{`POST https://api.supabase.com/partners/database-access/projects/${DEMO_PROJECT_REF}
Authorization: Bearer $ACCESS_TOKEN
→ { "role": "${postgresRole}" }`}
                </pre>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3">
                <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3 w-3 text-cyan-400" />
                    Step B · Passwordless Postgres Login
                  </span>
                  <span className="font-mono text-cyan-300">
                    {sslVerifyFull ? "TLS verify-full" : "NO SSL!"}
                  </span>
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[10.5px] text-amber-200/90">
                  {psqlCommand}
                </pre>
              </div>
            </div>
          </div>

          {/* Card 2: Refresh Token Rotation & Instant Revocation */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-white">
                Token Lifecycle: Single-Use Rotation &amp; Kill Switch
              </div>
              <span className="rounded-md border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                Refresh Gen #{refreshGen}
              </span>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/80 px-3 py-2 font-mono text-[11px] flex items-center justify-between gap-2">
              <span className="text-slate-500">Active Refresh Token:</span>
              <span
                className={
                  isRevoked
                    ? "text-rose-400 line-through"
                    : "text-emerald-300"
                }
              >
                {activeRefreshToken || "…"}
              </span>
            </div>

            {retiredRefreshTokens.length > 0 && (
              <div className="text-[10.5px] font-mono text-slate-400">
                Burned / Invalidated:{" "}
                <span className="text-rose-300/80">
                  {retiredRefreshTokens.join(", ")}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={isLogging}
                onClick={() => void handleRotateRefreshToken()}
                className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Rotate Token
              </button>

              <button
                type="button"
                disabled={retiredRefreshTokens.length === 0 || isLogging}
                onClick={() => void handleReplayOldRefresh()}
                className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Replay Old RT
              </button>

              {isRevoked ? (
                <button
                  type="button"
                  onClick={() => void handleReauthorize()}
                  className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-300"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Re-Authorize
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isLogging}
                  onClick={() => void handleRevoke()}
                  className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  Revoke Partner
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Live Handshake Runner + Interactive Attack Tests + pg_stat_activity */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white">
                  Interactive Cryptographic Handshake &amp; Attack Lab
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <Radio className="h-3 w-3 animate-pulse" />
                Logs live to Supabase
              </span>
            </div>

            {/* Action Buttons: Happy Path + 3 Real Failure/Attack Simulations */}
            <div className="grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                disabled={isLogging}
                onClick={() =>
                  void runCryptographicHandshake({
                    sslOverride: true,
                    jitOverride: true,
                  })
                }
                className="cursor-pointer sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-300 disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                Connect &amp; Verify Full Cryptographic Handshake
              </button>

              <button
                type="button"
                disabled={isLogging}
                onClick={() => void handleToggleTamperJwt()}
                className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  isTampered
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                    : "border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {isTampered
                  ? "Restore Valid ES256 Token"
                  : "Attack: Forge JWT Scope"}
              </button>

              <button
                type="button"
                disabled={isLogging}
                onClick={() => {
                  const next = !sslVerifyFull;
                  setSslVerifyFull(next);
                  void runCryptographicHandshake({ sslOverride: next });
                }}
                className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                  !sslVerifyFull
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {sslVerifyFull
                  ? "Test: Disable SSL verify-full"
                  : "Re-enable SSL verify-full"}
              </button>

              {connectionMode === "supavisor_jit" && (
                <button
                  type="button"
                  disabled={isLogging}
                  onClick={() => {
                    const next = !includeJitFlag;
                    setIncludeJitFlag(next);
                    void runCryptographicHandshake({ jitOverride: next });
                  }}
                  className="cursor-pointer sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/20"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  {includeJitFlag
                    ? "Test Pooler Trap: Omit `options=-c jit=true` (Triggers EAUTHQUERY)"
                    : "Restore `options=-c jit=true` on Supavisor"}
                </button>
              )}
            </div>

            {/* Result Banner */}
            {lastCheckBanner && (
              <div
                className={`rounded-xl border p-3.5 text-xs ${
                  lastCheckBanner.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                    : "border-rose-500/45 bg-rose-500/10 text-rose-100"
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span className="inline-flex items-center gap-1.5">
                    {lastCheckBanner.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-rose-400" />
                    )}
                    {lastCheckBanner.title}
                  </span>
                  {lastCheckBanner.verifyMs !== undefined && (
                    <span className="font-mono text-[10px] opacity-80">
                      {lastCheckBanner.verifyMs}ms
                    </span>
                  )}
                </div>
                <p className="mt-1 leading-relaxed opacity-90">
                  {lastCheckBanner.detail}
                </p>
              </div>
            )}

            {/* Step-by-step Cryptographic Gate Breakdown */}
            <div className="space-y-2">
              {handshakeChecks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-5 text-center text-xs text-slate-400">
                  Click{" "}
                  <strong className="text-emerald-300">
                    Connect &amp; Verify Full Cryptographic Handshake
                  </strong>{" "}
                  above to step through TLS 1.3 CA pinning, Supavisor JIT
                  routing, real P-256 ES256 verification, and dedicated Postgres
                  role isolation!
                </div>
              ) : (
                handshakeChecks.map((chk) => (
                  <div
                    key={chk.label}
                    className={`rounded-xl border p-3 text-xs ${
                      chk.status === "pass"
                        ? "border-emerald-500/30 bg-emerald-950/20"
                        : chk.status === "fail"
                          ? "border-rose-500/40 bg-rose-950/25"
                          : "border-slate-800 bg-slate-950/60 opacity-60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {chk.label}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          chk.status === "pass"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : chk.status === "fail"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {chk.status}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-cyan-300">
                      {chk.cryptoPrimitive}
                    </div>
                    <p className="mt-1 text-slate-300 leading-relaxed">
                      {chk.detail}
                    </p>
                  </div>
                ))
              )}
            </div>

            {/* Simulated pg_stat_activity Audit Attribution */}
            {activeSessionPid && (
              <div className="rounded-xl border border-cyan-500/30 bg-slate-950 p-3 font-mono text-[10.5px]">
                <div className="text-cyan-300 font-semibold mb-1.5">
                  SELECT pid, usename, ssl, state FROM pg_stat_activity;
                </div>
                <div className="grid grid-cols-4 gap-2 border-b border-slate-800 pb-1 text-slate-500">
                  <span>pid</span>
                  <span>usename</span>
                  <span>ssl</span>
                  <span>state</span>
                </div>
                <div className="grid grid-cols-4 gap-2 pt-1.5 text-emerald-300">
                  <span>{activeSessionPid}</span>
                  <span className="truncate">{postgresRole}</span>
                  <span>true (TLSv1.3)</span>
                  <span>active</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Where All 4 Cryptography Families Power Supabase */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold text-white">
              How Every Cryptography Family Powers Supabase Security
            </h3>
            <p className="text-xs text-slate-400">
              Connecting Launch Week 16 &amp; Postgres encryption directly back
              to the fundamentals in CipherCurve:
            </p>
          </div>
          <button
            type="button"
            onClick={() => onJumpToDemo("p256")}
            className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
          >
            Try P-256 live with Alice &amp; Bob
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              family: "Asymmetric ECC (P-256)",
              accent: "text-cyan-300 border-cyan-500/25",
              role: "ES256 JWTs (9× faster in Data API), TLS 1.3 ECDHE key exchange, and Trusted Partner OAuth verification.",
            },
            {
              family: "Symmetric (AES-256-GCM)",
              accent: "text-emerald-300 border-emerald-500/25",
              role: "Encrypts Postgres disks at rest, protects TLS records in transit, and secures secrets inside Supabase Vault.",
            },
            {
              family: "Hashing (SHA-256)",
              accent: "text-amber-300 border-amber-500/25",
              role: "Digests JWT headers/claims inside ES256, verifies prod-ca-2021.crt chains, and powers OAuth PKCE (S256).",
            },
            {
              family: "KDFs & Zero-Knowledge",
              accent: "text-violet-300 border-violet-500/25",
              role: "HKDF derives TLS session keys; client-side E2EE (like our Alice↔Bob tab) or CipherStash protects sensitive fields even in memory.",
            },
          ].map((card) => (
            <div
              key={card.family}
              className={`rounded-xl border bg-slate-950/75 p-3.5 ${card.accent}`}
            >
              <div className="text-xs font-bold">{card.family}</div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
                {card.role}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Live Supabase Audit Log of Token Handshakes */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Database className="h-4 w-4 text-emerald-400" />
              Live Supabase Token Audit Log (public.partner_token_events)
            </div>
            <p className="text-xs text-slate-400">
              Every simulated handshake, ES256 tamper block, single-use refresh
              rotation, and revocation is recorded live in Postgres via
              Supabase Realtime.
            </p>
          </div>
          <span className="font-mono text-[11px] text-emerald-300">
            {recentPartnerEvents.length} events
          </span>
        </div>

        {recentPartnerEvents.length === 0 ? (
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-500">
            Click &ldquo;Connect &amp; Verify Full Cryptographic Handshake&rdquo;
            above to record the first live audit event in Supabase!
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500">
                  <th className="pb-2 pr-3 font-medium">Event</th>
                  <th className="pb-2 pr-3 font-medium">Partner Role</th>
                  <th className="pb-2 pr-3 font-medium">ES256 Sig</th>
                  <th className="pb-2 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {recentPartnerEvents.slice(0, 8).map((ev) => (
                  <tr key={ev.id} className="text-slate-300">
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          ev.signature_valid
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-rose-500/15 text-rose-300"
                        }`}
                      >
                        {ev.event_type}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-cyan-300">
                      {ev.postgres_role}
                    </td>
                    <td className="py-2 pr-3">
                      {ev.signature_valid ? (
                        <span className="text-emerald-400">VALID ✓</span>
                      ) : (
                        <span className="text-rose-400">REJECTED ✕</span>
                      )}
                    </td>
                    <td className="py-2 text-slate-400">{ev.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
