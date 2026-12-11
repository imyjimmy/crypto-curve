"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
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

  const [signingKey, setSigningKey] = useState<Es256SigningKeyPair | null>(null);
  const [signedJwt, setSignedJwt] = useState<SignedPartnerJwt | null>(null);
  const [activeTokenStr, setActiveTokenStr] = useState<string | null>(null);
  const [isTampered, setIsTampered] = useState(false);

  const [refreshGen, setRefreshGen] = useState(1);
  const [activeRefreshToken, setActiveRefreshToken] = useState<string>("");
  const [retiredRefreshTokens, setRetiredRefreshTokens] = useState<string[]>(
    []
  );

  const [isRevoked, setIsRevoked] = useState(false);
  const [sslVerifyFull, setSslVerifyFull] = useState(true);
  const [includeJitFlag, setIncludeJitFlag] = useState(true);
  const [showJwks, setShowJwks] = useState(false);

  const [lastCheckBanner, setLastCheckBanner] = useState<{
    ok: boolean;
    title: string;
    detail: string;
    verifyMs?: number;
    sitcomGag?: boolean;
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
        exp: now + 86400,
      });

      const rt = `sbr_v${gen}_${hexRand}`;
      return { minted, rt, roleName };
    },
    []
  );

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

    if (!useSsl) {
      checks.push({
        label: "1. TLS 1.3 + X.509 Certificate Pinning",
        cryptoPrimitive: "ECDHE + prod-ca-2021.crt",
        status: "fail",
        detail:
          "REJECTED: `SSL connection is required for user`. Without sslmode=verify-full, a snooper could grab PGPASSWORD=$ACCESS_TOKEN in transit.",
      });
      checks.push({
        label: "2. Supavisor / Postgres JIT Auth Provider",
        cryptoPrimitive: "Token-auth routing",
        status: "idle",
        detail: "Skipped — connection closed before authentication.",
      });
      setHandshakeChecks(checks);
      setActiveSessionPid(null);
      setLastCheckBanner({
        ok: false,
        title: "Blocked: SSL connection is required for user",
        detail:
          "Database Token Access automatically enforces SSL so OAuth tokens never travel unencrypted. Connect with sslmode=verify-full&sslrootcert=prod-ca-2021.crt.",
      });
      await logEventToSupabase({
        eventType: "ssl_enforced_reject",
        jwtKid: signingKey.kid,
        signatureValid: false,
        detail: "Connection refused: SSL enforcement rejected non-TLS client.",
      });
      return;
    }

    checks.push({
      label: "1. TLS 1.3 + X.509 Certificate Pinning",
      cryptoPrimitive: "ECDHE + prod-ca-2021.crt (sslmode=verify-full)",
      status: "pass",
      detail:
        "Server verified against Supabase root CA; encrypted tunnel up before sending Bearer token.",
    });

    if (connectionMode === "supavisor_jit" && !useJit) {
      checks.push({
        label: "2. Supavisor Shared Pooler Routing",
        cryptoPrimitive: "options=-c jit=true",
        status: "fail",
        detail:
          "REJECTED: `unsupported or invalid secret format (EAUTHQUERY)`. Without jit=true, Supavisor looks for a SCRAM password hash this role doesn't have!",
      });
      setHandshakeChecks(checks);
      setActiveSessionPid(null);
      setLastCheckBanner({
        ok: false,
        title: "Blocked: unsupported or invalid secret format (EAUTHQUERY)",
        detail:
          "Partner roles have NO stored Postgres password. On Supavisor, pass options=-c%20jit%3Dtrue so it validates via Supabase's JIT provider.",
      });
      await logEventToSupabase({
        eventType: "jit_flag_missing",
        jwtKid: signingKey.kid,
        signatureValid: false,
        detail: "Supavisor rejected connection: missing options=-c jit=true.",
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
          ? "options=-c jit=true"
          : "Direct Postgres 17.6+ JIT auth",
      status: "pass",
      detail:
        connectionMode === "supavisor_jit"
          ? "Supavisor intercepts jit=true and validates PGPASSWORD against Supabase's JIT provider without holding a DB slot."
          : "Postgres 17.6+ invokes JIT token verification directly for the passwordless partner role.",
    });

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
        sitcomGag: tamperedNow,
      });
      await logEventToSupabase({
        eventType: revokedNow ? "access_revoked" : "tamper_blocked",
        jwtKid: signingKey.kid,
        signatureValid: false,
        detail: tamperedNow
          ? `Tampered scope claim rejected by real P-256 ES256 (${jwtResult.verifyElapsedMs}ms)`
          : jwtResult.reason,
      });
      return;
    }

    checks.push({
      label: "3. ES256 (P-256 ECDSA) Signature & Scope Check",
      cryptoPrimitive: `Real p256.verify() in ${jwtResult.verifyElapsedMs}ms · kid ${signingKey.kid}`,
      status: "pass",
      detail: `Verified cryptographic signature, 24h TTL, and project scope (${DEMO_PROJECT_REF}). Zero master DB passwords involved!`,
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
      detail: `TLS verify-full + ES256 (${jwtResult.verifyElapsedMs}ms) verified → pid=${pid}`,
    });
  };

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
      detail: `Old refresh token "${oldRt}" invalidated immediately on use. Fresh 24h ES256 access token minted in ${minted.signElapsedMs}ms.`,
      verifyMs: minted.signElapsedMs,
    });

    await logEventToSupabase({
      eventType: "token_rotated",
      jwtKid: signingKey.kid,
      signatureValid: true,
      detail: `Single-use rotation Gen #${nextGen}: burned ${oldRt}, minted new 24h ES256 JWT`,
    });
  };

  const handleReplayOldRefresh = async () => {
    if (!signingKey || retiredRefreshTokens.length === 0) return;
    const stolen = retiredRefreshTokens[0];
    setLastCheckBanner({
      ok: false,
      title: `Replay Blocked: 404 No such refresh token found (${stolen})`,
      detail:
        "Supabase rotates refresh tokens on every single use and immediately invalidates the old one—blocking stolen token replays!",
      sitcomGag: true,
    });
    await logEventToSupabase({
      eventType: "replay_blocked",
      jwtKid: signingKey.kid,
      signatureValid: false,
      detail: `Blocked stolen refresh token replay (${stolen})`,
    });
  };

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
        ? `Closed open Postgres session pid=${prevPid} immediately and rejected new logins—without touching your master DB password!`
        : "Revoked OAuth grant in org settings—Supabase refuses new connections immediately without rotating your DB password.",
    });
    setHandshakeChecks([
      {
        label: "Organization Revocation Broadcast",
        cryptoPrimitive: "OAuth Grant Revoked + pg_terminate_backend()",
        status: "fail",
        detail: `Role "${postgresRole}" cut off immediately. Other integrations and your primary password keep working.`,
      },
    ]);

    await logEventToSupabase({
      eventType: "access_revoked",
      jwtKid: signingKey.kid,
      signatureValid: false,
      detail: `Instant org revocation: terminated role ${postgresRole}`,
    });
  };

  const tokenParts = (activeTokenStr ?? "").split(".");
  const psqlCommand =
    connectionMode === "supavisor_jit"
      ? `PGPASSWORD="$ACCESS_TOKEN" psql \\\n  "postgresql://aws-0-us-east-2.pooler.supabase.com:6543/postgres?user=${postgresRole}.${DEMO_PROJECT_REF}${sslVerifyFull ? "&sslmode=verify-full&sslrootcert=prod-ca-2021.crt" : "&sslmode=disable"}${includeJitFlag ? "&options=-c%20jit%3Dtrue" : ""}"`
      : `PGPASSWORD="$ACCESS_TOKEN" psql \\\n  "postgresql://db.${DEMO_PROJECT_REF}.supabase.co:5432/postgres?user=${postgresRole}${sslVerifyFull ? "&sslmode=verify-full&sslrootcert=prod-ca-2021.crt" : "&sslmode=disable"}"`;

  return (
    <div className="space-y-5">
      {/* Editorial Intro Header */}
      <div className="editorial-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onJumpToDemo("p256")}
                className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-[#DFD3BF] bg-[#FAF6EE] px-2.5 py-0.5 text-[11px] font-bold text-[#4A4037] hover:border-[#1F1A17]"
              >
                <ArrowLeft className="h-3 w-3" /> Back to Curve Workbench
              </button>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-2.5 py-0.5 text-[11px] font-bold text-[#2B5239]">
                <Sparkles className="h-3 w-3" />
                Supabase Launch Week 16 · Dec 9, 2026
              </span>
              <span className="rounded-full border border-[#ECC4B4] bg-[#FBECE6] px-2.5 py-0.5 text-[11px] font-bold text-[#9E3E1B]">
                Real P-256 ES256 Cryptography
              </span>
            </div>

            <h2 className="mt-3 curb-title text-2xl sm:text-3xl text-[#1F1A17]">
              THE MASTER PASSWORD SNAFU:{" "}
              <span className="text-[#C85A32]">
                DATABASE TOKEN ACCESS FOR TRUSTED PARTNERS
              </span>
            </h2>
            <p className="mt-2 font-serif text-base italic text-[#5C5248]">
              &ldquo;Handing a third-party app your raw Postgres password is
              like handing the restaurant valet your house keys, your safe
              combo, and your golf clubs.&rdquo;
            </p>
            <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[#4A4037]">
              Supabase&apos;s Dec 9 Launch Week 16 release replaces static DB
              passwords with{" "}
              <strong className="text-[#1F1A17]">
                project-scoped OAuth, short-lived 24h ES256 (P-256) tokens,
                mandatory TLS verify-full, passwordless dedicated roles, and
                instant revocation
              </strong>
              . Test every cryptographic layer live below.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap gap-2">
            <a
              href="https://supabase.com/blog/secure-database-access-for-trusted-partners"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8CBB5] bg-[#FAF6EE] px-3 py-2 text-xs font-bold text-[#1F1A17] hover:border-[#1F1A17]"
            >
              Read LW16 Blog <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <a
              href="https://supabase.com/changelog/data-api-faster-jwt-verification"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#BBD6DB] bg-[#E6F1F3] px-3 py-2 text-xs font-bold text-[#1E5660] hover:brightness-95"
            >
              9× Faster ES256 <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Old vs New Comparison */}
        <div className="mt-5 grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-[#E3BEBA] bg-[#F9EAE8]/70 p-4">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#842D23]">
              <AlertTriangle className="h-4 w-4" />
              Old Way: Pasting Your Raw DB Password
            </div>
            <ul className="mt-2 space-y-1 text-xs text-[#4A4037]">
              <li>• Master password sits forever in a vendor&apos;s database</li>
              <li>• Queries blend into <code className="font-bold">postgres</code> logs</li>
              <li>• Rotating your password breaks every integration at once</li>
            </ul>
          </div>

          <div className="rounded-xl border border-[#BDD6C5] bg-[#E9F3EC]/70 p-4">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#2B5239]">
              <ShieldCheck className="h-4 w-4" />
              New LW16 Way: Database Token Access
            </div>
            <ul className="mt-2 space-y-1 text-xs text-[#2B4736]">
              <li>• Short-lived 24h token + single-use rotating refresh token</li>
              <li>• Dedicated passwordless role (<code className="font-bold">{postgresRole}</code>)</li>
              <li>• Enforced TLS <code className="font-bold">verify-full</code> + instant kill switch</li>
            </ul>
          </div>
        </div>
      </div>

      {/* Config Strip */}
      <div className="editorial-card rounded-2xl p-4 sm:p-5">
        <div className="grid gap-4 lg:grid-cols-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6E6256]">
              1. Trusted Partner OAuth App
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {LAUNCH_PARTNERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void handleReauthorize(p, scope)}
                  className={`cursor-pointer rounded-lg border px-2.5 py-2 text-left text-xs font-bold transition ${
                    p.id === partner.id
                      ? "border-[#C85A32] bg-[#C85A32] text-[#FFFDF8]"
                      : "border-[#DFD3BF] bg-[#FAF6EE] text-[#4A4037] hover:border-[#1F1A17]"
                  }`}
                >
                  {p.name.split(" ")[0]}
                  <div
                    className={`text-[10px] font-normal truncate ${
                      p.id === partner.id ? "text-[#FBECE6]" : "text-[#7A6E61]"
                    }`}
                  >
                    {p.useCase}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6E6256]">
              2. OAuth Consent Scope
            </div>
            <div className="mt-2 space-y-1.5">
              {(
                [
                  {
                    id: "database_token_access:read",
                    label: "Read only",
                    desc: "supabase_read_only_user + pg_monitor",
                  },
                  {
                    id: "database_token_access:write",
                    label: "Read and write",
                    desc: "postgres role + pg_monitor (bypasses RLS)",
                  },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void handleReauthorize(partner, s.id)}
                  className={`w-full cursor-pointer rounded-lg border px-3 py-2 text-left transition ${
                    scope === s.id
                      ? "border-[#2A6F7B] bg-[#E6F1F3] text-[#1E5660]"
                      : "border-[#DFD3BF] bg-[#FAF6EE] text-[#5C5248] hover:border-[#1F1A17]"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>{s.label}</span>
                    <code className="text-[10px]">{s.id}</code>
                  </div>
                  <div className="text-[10px] opacity-80">{s.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#6E6256]">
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
                    ? "border-[#7C4D6B] bg-[#F4EAF0] text-[#5F344F]"
                    : "border-[#DFD3BF] bg-[#FAF6EE] text-[#5C5248] hover:border-[#1F1A17]"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Supavisor Shared Pooler</span>
                  <code className="text-[10px]">jit=true</code>
                </div>
                <div className="text-[10px] opacity-80">
                  Port 6543 · validates before holding a DB connection
                </div>
              </button>
              <button
                type="button"
                onClick={() => setConnectionMode("direct_ssl")}
                className={`w-full cursor-pointer rounded-lg border px-3 py-2 text-left transition ${
                  connectionMode === "direct_ssl"
                    ? "border-[#7C4D6B] bg-[#F4EAF0] text-[#5F344F]"
                    : "border-[#DFD3BF] bg-[#FAF6EE] text-[#5C5248] hover:border-[#1F1A17]"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Direct Postgres 17.6+</span>
                  <code className="text-[10px]">verify-full</code>
                </div>
                <div className="text-[10px] opacity-80">
                  Port 5432 · direct TLS with prod-ca-2021.crt
                </div>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Token & Lifecycle (Left) + Live Handshake & Attacks (Right) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-6 space-y-4">
          <div className="editorial-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#C85A32]" />
                <h3 className="text-sm font-black text-[#1F1A17]">
                  Live ES256 (P-256 ECDSA) OAuth Token
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowJwks((v) => !v)}
                className="cursor-pointer rounded-md border border-[#DFD3BF] bg-[#FAF6EE] px-2 py-1 font-mono text-[10px] font-bold text-[#1E5660] hover:border-[#1F1A17]"
              >
                {showJwks ? "Hide JWK" : "/.well-known/jwks.json"}
              </button>
            </div>

            <div className="mt-3 rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] p-3 font-mono text-[10.5px] break-all leading-relaxed">
              <span className="font-bold text-[#1E5660]">{tokenParts[0] || "…"}</span>
              <span className="text-[#8A7E71]">.</span>
              <span
                className={
                  isTampered
                    ? "rounded bg-[#F9EAE8] px-0.5 font-bold text-[#842D23]"
                    : "font-bold text-[#5F344F]"
                }
              >
                {tokenParts[1] || "…"}
              </span>
              <span className="text-[#8A7E71]">.</span>
              <span className="font-bold text-[#2B5239]">{tokenParts[2] || "…"}</span>
            </div>

            <div className="mt-2 flex flex-wrap gap-3 font-mono text-[10px] font-bold">
              <span className="text-[#1E5660]">■ Header (ES256)</span>
              <span className={isTampered ? "text-[#842D23]" : "text-[#5F344F]"}>
                ■ Payload ({isTampered ? "FORGED: write!" : scope.split(":")[1]})
              </span>
              <span className="text-[#2B5239]">■ P-256 ECDSA Signature</span>
            </div>

            {showJwks && signingKey && (
              <pre className="mt-3 overflow-x-auto rounded-xl border border-[#BBD6DB] bg-[#E6F1F3]/50 p-3 font-mono text-[10px] text-[#1E5660]">
                {JSON.stringify({ keys: [signingKey.jwkPublic] }, null, 2)}
              </pre>
            )}

            <div className="mt-4 space-y-2.5">
              <div className="rounded-xl border border-[#DFD3BF] bg-[#1F1A17] p-3 text-[#FAF6EE]">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#D4962A]">
                  <span className="inline-flex items-center gap-1">
                    <Terminal className="h-3 w-3" /> Step A · Role Setup API
                  </span>
                  <span className="font-mono text-[#7DD3A8]">200 OK</span>
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[10.5px] text-[#E9E2D4]">
{`POST https://api.supabase.com/partners/database-access/projects/${DEMO_PROJECT_REF}
Authorization: Bearer $ACCESS_TOKEN
→ { "role": "${postgresRole}" }`}
                </pre>
              </div>

              <div className="rounded-xl border border-[#DFD3BF] bg-[#1F1A17] p-3 text-[#FAF6EE]">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#7DC6D2]">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3 w-3" /> Step B · Passwordless psql Login
                  </span>
                  <span className="font-mono">
                    {sslVerifyFull ? "TLS verify-full" : "NO SSL!"}
                  </span>
                </div>
                <pre className="mt-1.5 overflow-x-auto font-mono text-[10.5px] text-[#F5D89A]">
                  {psqlCommand}
                </pre>
              </div>
            </div>
          </div>

          {/* Refresh Rotation & Revocation */}
          <div className="editorial-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-sm font-black text-[#1F1A17]">
                Single-Use Refresh Rotation &amp; Kill Switch
              </div>
              <span className="rounded-md bg-[#FAF6EE] border border-[#DFD3BF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#4A4037]">
                Refresh Gen #{refreshGen}
              </span>
            </div>

            <div className="rounded-lg border border-[#E5D9C4] bg-[#FAF6EE] px-3 py-2 font-mono text-[11px] flex items-center justify-between gap-2">
              <span className="text-[#7A6E61]">Active Refresh Token:</span>
              <span
                className={
                  isRevoked
                    ? "font-bold text-[#842D23] line-through"
                    : "font-bold text-[#2B5239]"
                }
              >
                {activeRefreshToken || "…"}
              </span>
            </div>

            {retiredRefreshTokens.length > 0 && (
              <div className="font-mono text-[10.5px] text-[#7A6E61]">
                Burned:{" "}
                <span className="text-[#A94438]">
                  {retiredRefreshTokens.join(", ")}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                disabled={isLogging}
                onClick={() => void handleRotateRefreshToken()}
                className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#BBD6DB] bg-[#E6F1F3] px-3 py-2 text-xs font-extrabold text-[#1E5660] hover:brightness-95 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Rotate Token
              </button>

              <button
                type="button"
                disabled={retiredRefreshTokens.length === 0 || isLogging}
                onClick={() => void handleReplayOldRefresh()}
                className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E7CE99] bg-[#FBF1DC] px-3 py-2 text-xs font-extrabold text-[#8E5F0E] hover:brightness-95 disabled:opacity-40"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Replay Old RT
              </button>

              {isRevoked ? (
                <button
                  type="button"
                  onClick={() => void handleReauthorize()}
                  className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#3F6E50] px-3 py-2 text-xs font-extrabold text-[#FFFDF8] hover:bg-[#31583F]"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Re-Authorize
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isLogging}
                  onClick={() => void handleRevoke()}
                  className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E3BEBA] bg-[#F9EAE8] px-3 py-2 text-xs font-extrabold text-[#842D23] hover:bg-[#F3D8D5] disabled:opacity-50"
                >
                  <Ban className="h-3.5 w-3.5" />
                  Revoke Partner
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT: Handshake & Attack Runner */}
        <div className="lg:col-span-6 space-y-4">
          <div className="editorial-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-[#2A6F7B]" />
                <h3 className="text-sm font-black text-[#1F1A17]">
                  Interactive Handshake &amp; Attack Lab
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-2 py-0.5 text-[10px] font-bold text-[#2B5239]">
                <Radio className="h-3 w-3 animate-pulse" />
                Logs live to Supabase
              </span>
            </div>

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
                className="cursor-pointer sm:col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-[#C85A32] px-4 py-2.5 text-sm font-extrabold text-[#FFFDF8] shadow-[0_3px_0_#943B1B] transition hover:bg-[#B44D27] disabled:opacity-50"
              >
                <ShieldCheck className="h-4 w-4" />
                Connect &amp; Verify Full Cryptographic Handshake
              </button>

              <button
                type="button"
                disabled={isLogging}
                onClick={() => void handleToggleTamperJwt()}
                className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                  isTampered
                    ? "border-[#3F6E50] bg-[#3F6E50] text-[#FFFDF8]"
                    : "border-[#E3BEBA] bg-[#F9EAE8] text-[#842D23] hover:bg-[#F3D8D5]"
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
                className={`cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                  !sslVerifyFull
                    ? "border-[#3F6E50] bg-[#3F6E50] text-[#FFFDF8]"
                    : "border-[#E7CE99] bg-[#FBF1DC] text-[#8E5F0E] hover:brightness-95"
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
                  className="cursor-pointer sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D8C0CE] bg-[#F4EAF0] px-3 py-2 text-xs font-extrabold text-[#5F344F] hover:brightness-95"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  {includeJitFlag
                    ? "Test Pooler Trap: Omit `options=-c jit=true` (Triggers EAUTHQUERY)"
                    : "Restore `options=-c jit=true` on Supavisor"}
                </button>
              )}
            </div>

            {lastCheckBanner && (
              <div
                className={`rounded-xl border p-3.5 text-xs ${
                  lastCheckBanner.sitcomGag
                    ? "sitcom-credit-card"
                    : lastCheckBanner.ok
                      ? "border-[#BDD6C5] bg-[#E9F3EC] text-[#23442F]"
                      : "border-[#E3BEBA] bg-[#F9EAE8] text-[#842D23]"
                }`}
              >
                {lastCheckBanner.sitcomGag && (
                  <div className="mb-1 font-mono text-[9.5px] uppercase tracking-[0.2em] text-[#D4962A]">
                    ♪ Cue Tuba Music · Caught Red-Handed ♪
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 font-extrabold">
                  <span className="inline-flex items-center gap-1.5">
                    {lastCheckBanner.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-[#3F6E50]" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-[#C85A32]" />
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

            <div className="space-y-2">
              {handshakeChecks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D8CBB5] bg-[#FAF6EE]/60 p-5 text-center text-xs text-[#6E6256]">
                  Click <strong>Connect &amp; Verify Full Cryptographic Handshake</strong>{" "}
                  to watch TLS CA pinning, Supavisor JIT, real P-256 ES256
                  verification, and role attribution in action!
                </div>
              ) : (
                handshakeChecks.map((chk) => (
                  <div
                    key={chk.label}
                    className={`rounded-xl border p-3 text-xs ${
                      chk.status === "pass"
                        ? "border-[#BDD6C5] bg-[#E9F3EC]/50"
                        : chk.status === "fail"
                          ? "border-[#E3BEBA] bg-[#F9EAE8]/75"
                          : "border-[#E5D9C4] bg-[#FAF6EE] opacity-60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-[#1F1A17]">
                        {chk.label}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          chk.status === "pass"
                            ? "bg-[#3F6E50] text-[#FFFDF8]"
                            : chk.status === "fail"
                              ? "bg-[#A94438] text-[#FFFDF8]"
                              : "bg-[#DFD3BF] text-[#5C5248]"
                        }`}
                      >
                        {chk.status}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] font-semibold text-[#1E5660]">
                      {chk.cryptoPrimitive}
                    </div>
                    <p className="mt-1 text-[#4A4037] leading-relaxed">
                      {chk.detail}
                    </p>
                  </div>
                ))
              )}
            </div>

            {activeSessionPid && (
              <div className="rounded-xl border border-[#DFD3BF] bg-[#1F1A17] p-3 font-mono text-[10.5px] text-[#FAF6EE]">
                <div className="text-[#7DC6D2] font-bold mb-1.5">
                  SELECT pid, usename, ssl, state FROM pg_stat_activity;
                </div>
                <div className="grid grid-cols-4 gap-2 border-b border-[#38302A] pb-1 text-[#A9997F]">
                  <span>pid</span>
                  <span>usename</span>
                  <span>ssl</span>
                  <span>state</span>
                </div>
                <div className="grid grid-cols-4 gap-2 pt-1.5 text-[#7DD3A8]">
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

      {/* Live Supabase Audit Log */}
      <div className="editorial-card rounded-2xl p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 text-sm font-black text-[#1F1A17]">
              <Database className="h-4 w-4 text-[#3F6E50]" />
              Live Supabase Audit Log (public.partner_token_events)
            </div>
            <p className="text-xs text-[#6E6256]">
              Every handshake, ES256 tamper block, refresh rotation, and
              revocation streams live from Postgres via Realtime.
            </p>
          </div>
          <span className="font-mono text-[11px] font-bold text-[#2B5239]">
            {recentPartnerEvents.length} events
          </span>
        </div>

        {recentPartnerEvents.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-[#E5D9C4] text-[#7A6E61]">
                  <th className="pb-2 pr-3 font-semibold">Event</th>
                  <th className="pb-2 pr-3 font-semibold">Partner Role</th>
                  <th className="pb-2 pr-3 font-semibold">ES256</th>
                  <th className="pb-2 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7D8]">
                {recentPartnerEvents.slice(0, 6).map((ev) => (
                  <tr key={ev.id} className="text-[#38302A]">
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          ev.signature_valid
                            ? "bg-[#E9F3EC] text-[#2B5239]"
                            : "bg-[#F9EAE8] text-[#842D23]"
                        }`}
                      >
                        {ev.event_type}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-[#1E5660]">
                      {ev.postgres_role}
                    </td>
                    <td className="py-2 pr-3 font-bold">
                      {ev.signature_valid ? (
                        <span className="text-[#3F6E50]">VALID ✓</span>
                      ) : (
                        <span className="text-[#A94438]">REJECTED ✕</span>
                      )}
                    </td>
                    <td className="py-2 text-[#5C5248]">{ev.detail}</td>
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
