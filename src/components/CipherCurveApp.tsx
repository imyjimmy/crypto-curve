"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Cpu,
  Database,
  ExternalLink,
  Fingerprint,
  KeyRound,
  MessageSquareLock,
  Newspaper,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from "lucide-react";
import type {
  EncryptedMessageRow,
  InitialCatalogData,
  PartnerTokenEventRow,
  SupportedDemoCurveId,
} from "@/types/crypto";
import { isSupportedDemoCurve, truncateHex } from "@/lib/ecc-engine";
import { CRYPTO_STORIES } from "@/lib/crypto-stories";
import { getSupabaseClient } from "@/lib/supabase";
import { CenterCryptoStage } from "@/components/CenterCryptoStage";
import { RightAliceBobPanel } from "@/components/RightAliceBobPanel";
import { TrustedPartnerCryptoLab } from "@/components/TrustedPartnerCryptoLab";

type TopView = "workbench" | "token-access";
type RightTab = "alice-bob" | "technical" | "so-what";

interface CipherCurveAppProps {
  initialData: InitialCatalogData;
  initialRoomCode?: string | null;
  initialRole?: "alice" | "bob" | null;
  initialTab?: string | null;
}

const CURVE_DOT: Record<string, string> = {
  cyan: "bg-[#2A6F7B]",
  amber: "bg-[#C85A32]",
  emerald: "bg-[#3F6E50]",
  violet: "bg-[#7C4D6B]",
  rose: "bg-[#A94438]",
};

function FamilyBadgeIcon({ icon }: { icon: string }) {
  switch (icon) {
    case "key-round":
      return <KeyRound className="h-3 w-3 text-[#3F6E50]" />;
    case "sparkles":
      return <Sparkles className="h-3 w-3 text-[#2A6F7B]" />;
    case "fingerprint":
      return <Fingerprint className="h-3 w-3 text-[#C85A32]" />;
    default:
      return <ShieldCheck className="h-3 w-3 text-[#7C4D6B]" />;
  }
}

export function CipherCurveApp({
  initialData,
  initialRoomCode,
  initialRole,
  initialTab,
}: CipherCurveAppProps) {
  const [topView, setTopView] = useState<TopView>(
    initialTab === "token-access" ? "token-access" : "workbench"
  );
  const [rightTab, setRightTab] = useState<RightTab>(
    initialTab === "technical"
      ? "technical"
      : initialTab === "so-what"
        ? "so-what"
        : "alice-bob"
  );

  // Left-sidebar active selection: either an Elliptic Curve or another Crypto Algorithm
  const [selectedKind, setSelectedKind] = useState<"curve" | "algo">("curve");
  const [selectedCurveId, setSelectedCurveId] = useState<string>("p256");
  const [selectedAlgoId, setSelectedAlgoId] = useState<string | null>(null);
  const [demoCurveId, setDemoCurveId] = useState<SupportedDemoCurveId>("p256");
  const [roomCodeParam, setRoomCodeParam] = useState<string | null>(
    initialRoomCode ?? null
  );

  // Live center-stage signal when Alice & Bob share keys / send messages
  const [hasSharedSecret, setHasSharedSecret] = useState(false);
  const [lastMessagePulse, setLastMessagePulse] = useState(0);

  // Live Supabase Postgres Realtime feeds
  const [recentMessages, setRecentMessages] = useState<EncryptedMessageRow[]>(
    initialData.recentMessages
  );
  const [curveStats, setCurveStats] = useState<Record<string, number>>(
    initialData.curveStats
  );
  const [recentPartnerEvents, setRecentPartnerEvents] = useState<
    PartnerTokenEventRow[]
  >(initialData.recentPartnerEvents);

  const supabase = useMemo(() => getSupabaseClient(), []);

  const recordGlobalMessage = useCallback((msg: EncryptedMessageRow) => {
    setRecentMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [msg, ...prev].slice(0, 20);
    });
    setCurveStats((prev) => ({
      ...prev,
      [msg.curve_id]: (prev[msg.curve_id] ?? 0) + 1,
    }));
  }, []);

  const recordPartnerEvent = useCallback((ev: PartnerTokenEventRow) => {
    setRecentPartnerEvents((prev) => {
      if (prev.some((e) => e.id === ev.id)) return prev;
      return [ev, ...prev].slice(0, 15);
    });
  }, []);

  useEffect(() => {
    const channel = supabase
      .channel("curb-global-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "encrypted_messages" },
        (payload) => recordGlobalMessage(payload.new as EncryptedMessageRow)
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "partner_token_events" },
        (payload) => recordPartnerEvent(payload.new as PartnerTokenEventRow)
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [recordGlobalMessage, recordPartnerEvent, supabase]);

  const activeCurve = useMemo(
    () =>
      initialData.curves.find((c) => c.id === selectedCurveId) ??
      initialData.curves[0],
    [initialData.curves, selectedCurveId]
  );

  const activeAlgo = useMemo(
    () =>
      selectedAlgoId
        ? (initialData.algorithms.find((a) => a.id === selectedAlgoId) ?? null)
        : null,
    [initialData.algorithms, selectedAlgoId]
  );

  const activeStoryKey =
    selectedKind === "algo" && activeAlgo ? activeAlgo.id : activeCurve?.id ?? "p256";
  const activeStory = CRYPTO_STORIES[activeStoryKey] ?? CRYPTO_STORIES.p256;

  const handlePickCurve = useCallback((curveId: string) => {
    setTopView("workbench");
    setSelectedKind("curve");
    setSelectedCurveId(curveId);
    setSelectedAlgoId(null);
    if (isSupportedDemoCurve(curveId)) {
      setDemoCurveId(curveId);
    } else if (curveId === "ed25519") {
      setDemoCurveId("x25519");
    }
  }, []);

  const handlePickAlgo = useCallback((algoId: string, demoCurve: string | null) => {
    setTopView("workbench");
    setSelectedKind("algo");
    setSelectedAlgoId(algoId);
    if (demoCurve && isSupportedDemoCurve(demoCurve)) {
      setSelectedCurveId(demoCurve);
      setDemoCurveId(demoCurve);
    }
  }, []);

  const handleSyncDemoCurve = useCallback((curveId: SupportedDemoCurveId) => {
    setTopView("workbench");
    setSelectedKind("curve");
    setSelectedCurveId(curveId);
    setSelectedAlgoId(null);
    setDemoCurveId(curveId);
    setRoomCodeParam(null);
  }, []);

  const totalLiveCiphertexts = useMemo(
    () =>
      Object.values(curveStats).reduce((acc, n) => acc + n, 0) ||
      recentMessages.length,
    [curveStats, recentMessages.length]
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* LICHESS-INSPIRED SLIM TOP BAR IN WARM CURB EDITORIAL PALETTE */}
      <header className="sticky top-0 z-40 border-b-[1.5px] border-[#DDD0BC] bg-[#FAF6EE]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
          {/* Left: Curb Your Cryptography Title Logo */}
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setTopView("workbench")}
              className="cursor-pointer flex items-center gap-2.5 text-left"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/icon.svg"
                alt="Curve Your Cryptography"
                className="h-8 w-8 rounded-lg shadow-[0_2px_0_#1F1A17]"
              />
              <div>
                <div className="curb-title text-[17px] sm:text-[19px] text-[#1F1A17]">
                  CURVE YOUR{" "}
                  <span className="text-[#C85A32]">CRYPTOGRAPHY</span>
                </div>
                <div className="hidden sm:block font-serif text-[11px] italic text-[#6E6256] leading-none mt-0.5">
                  Pretty, pretty, pretty secure.
                </div>
              </div>
            </button>

            {/* Lichess-style crisp horizontal text nav */}
            <nav
              aria-label="Top navigation"
              className="flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider"
            >
              <button
                type="button"
                onClick={() => setTopView("workbench")}
                className={`cursor-pointer rounded-lg px-2.5 py-1.5 transition ${
                  topView === "workbench"
                    ? "bg-[#1F1A17] text-[#FAF6EE]"
                    : "text-[#5C5248] hover:bg-[#EFE7D8] hover:text-[#1F1A17]"
                }`}
              >
                Workbench
              </button>
              <button
                type="button"
                onClick={() => setTopView("token-access")}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition ${
                  topView === "token-access"
                    ? "bg-[#C85A32] text-[#FFFDF8]"
                    : "text-[#9E3E1B] hover:bg-[#FBECE6]"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                LW16 Token Access
                <span className="rounded bg-[#E9F3EC] px-1 py-0.5 text-[9px] font-black text-[#2B5239]">
                  NEW
                </span>
              </button>
            </nav>
          </div>

          {/* Right: Supabase Live Telemetry */}
          <div className="hidden md:flex items-center gap-2.5 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-2.5 py-1 text-[11px] font-bold text-[#2B5239]">
              <Database className="h-3 w-3" />
              Supabase Builder Day · Austin
            </span>
            <span className="rounded-full border border-[#DFD3BF] bg-[#FFFDF8] px-2.5 py-1 font-mono text-[11px] font-bold text-[#4A4037]">
              {totalLiveCiphertexts} live packets
            </span>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      {topView === "token-access" ? (
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6">
          <TrustedPartnerCryptoLab
            recentPartnerEvents={recentPartnerEvents}
            onPartnerEventLogged={recordPartnerEvent}
            onJumpToDemo={handleSyncDemoCurve}
          />
        </main>
      ) : (
        /* LICHESS 3-COLUMN WORKBENCH: [Left: Algo Families] | [Center: Big Crypto Graph] | [Right: Tab 1 | Tab 2 | Tab 3] */
        <main className="mx-auto w-full max-w-[1520px] flex-1 px-3 py-4 sm:px-5">
          <div className="grid gap-4 lg:grid-cols-12 lg:items-start">
            {/* ==============================================================
                LEFT COLUMN (~23% / 3 cols): List of Algo Families & Curves
                ============================================================== */}
            <aside className="lg:col-span-3 space-y-3">
              <div className="editorial-card rounded-2xl p-3.5 space-y-4">
                {/* Elliptic Curves Section (Primary!) */}
                <div>
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-[#EAE0CF]">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#1F1A17]">
                      <Waypoints className="h-3.5 w-3.5 text-[#C85A32]" />
                      Elliptic Curves ({initialData.curves.length})
                    </span>
                    <span className="font-mono text-[9.5px] text-[#7A6E61]">
                      Explore
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    {initialData.curves.map((c) => {
                      const active =
                        selectedKind === "curve" && selectedCurveId === c.id;
                      const count = curveStats[c.id] ?? 0;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handlePickCurve(c.id)}
                          className={`w-full cursor-pointer flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition ${
                            active
                              ? "bg-[#1F1A17] text-[#FAF6EE] shadow-sm"
                              : "bg-transparent text-[#38302A] hover:bg-[#F3ECE0]"
                          }`}
                        >
                          <div className="min-w-0 flex items-center gap-2">
                            <span
                              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                CURVE_DOT[c.accent_color] ?? "bg-[#2A6F7B]"
                              }`}
                            />
                            <div className="truncate">
                              <div className="text-xs font-extrabold leading-tight truncate">
                                {c.name}
                              </div>
                              <div
                                className={`text-[10px] truncate ${
                                  active ? "text-[#D7CEC0]" : "text-[#7A6E61]"
                                }`}
                              >
                                {c.form} · {c.used_in[0]}
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-right font-mono text-[10px]">
                            <div
                              className={
                                active
                                  ? "font-bold text-[#F5D89A]"
                                  : "font-semibold text-[#6E6256]"
                              }
                            >
                              {c.key_bits}b
                            </div>
                            {count > 0 && (
                              <div
                                className={`text-[9px] ${
                                  active ? "text-[#7DD3A8]" : "text-[#3F6E50]"
                                }`}
                              >
                                {count}×
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Algorithm Families Grouped Tree (from Supabase Postgres!) */}
                <div className="space-y-3 pt-1 border-t border-[#EAE0CF]">
                  <div className="px-1 text-[11px] font-black uppercase tracking-wider text-[#1F1A17]">
                    Crypto Families ({initialData.families.length})
                  </div>

                  {initialData.families.map((fam) => {
                    const algos = initialData.algorithms.filter(
                      (a) => a.family_id === fam.id
                    );
                    return (
                      <div key={fam.id} className="space-y-1">
                        <div className="flex items-center gap-1.5 px-1 text-[10.5px] font-extrabold text-[#5C5248]">
                          <FamilyBadgeIcon icon={fam.icon} />
                          {fam.name}
                        </div>
                        <div className="space-y-0.5 pl-1">
                          {algos.map((algo) => {
                            const active =
                              selectedKind === "algo" &&
                              selectedAlgoId === algo.id;
                            return (
                              <button
                                key={algo.id}
                                type="button"
                                onClick={() =>
                                  handlePickAlgo(algo.id, algo.demo_curve_id)
                                }
                                className={`w-full cursor-pointer flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                                  active
                                    ? "bg-[#C85A32] font-bold text-[#FFFDF8]"
                                    : "text-[#4A4037] hover:bg-[#F3ECE0] hover:text-[#1F1A17]"
                                }`}
                              >
                                <span className="truncate font-semibold">
                                  {algo.short_name}
                                </span>
                                <span
                                  className={`shrink-0 font-mono text-[9.5px] ${
                                    active ? "text-[#FBECE6]" : "text-[#8A7E71]"
                                  }`}
                                >
                                  {algo.key_size_bits}b
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Curb Your Cryptography Larry Snafu Editorial Card */}
              <div className="editorial-card overflow-hidden rounded-2xl">
                <div className="bg-[#FAF6EE] px-3 pt-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/editorial/larry-snafu.jpg`}
                    alt="Befuddled older gentleman squinting at an elliptic curve"
                    className="w-full h-auto rounded-xl border border-[#EAE0CF]"
                  />
                </div>
                <div className="p-3.5">
                  <div className="text-[10px] font-black uppercase tracking-wider text-[#C85A32]">
                    Larry&apos;s Cryptography Snafu
                  </div>
                  <p className="mt-1 font-serif text-[13px] italic leading-snug text-[#1F1A17]">
                    {activeStory.larryQuip}
                  </p>
                </div>
              </div>
            </aside>

            {/* ==============================================================
                CENTER COLUMN (~45% / 5 cols): BIG Visual Area for Crypto Graph
                ============================================================== */}
            <section className="lg:col-span-5 space-y-4">
              {activeCurve && (
                <CenterCryptoStage
                  selectedKind={selectedKind}
                  curve={activeCurve}
                  algorithm={activeAlgo}
                  activeDemoCurve={demoCurveId}
                  hasSharedSecret={hasSharedSecret}
                  lastMessagePulse={lastMessagePulse}
                  onSyncCurveToDemo={handleSyncDemoCurve}
                />
              )}

              {/* Compact Live Supabase Ledger right below the board */}
              <div className="editorial-card rounded-2xl p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#1F1A17]">
                    <Database className="h-3.5 w-3.5 text-[#3F6E50]" />
                    Live Supabase Postgres Ciphertexts
                  </span>
                  <span className="font-mono text-[10px] font-bold text-[#2B5239]">
                    Zero plaintext stored
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-[10.5px]">
                    <thead>
                      <tr className="border-b border-[#EAE0CF] text-[#7A6E61]">
                        <th className="pb-1.5 pr-2">Room</th>
                        <th className="pb-1.5 pr-2">Curve</th>
                        <th className="pb-1.5 pr-2">Ciphertext (hex)</th>
                        <th className="pb-1.5 text-right">Bytes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2EADD]">
                      {recentMessages.slice(0, 4).map((m) => (
                        <tr key={m.id} className="text-[#4A4037]">
                          <td className="py-1.5 pr-2 text-[#6E6256]">
                            {m.room_code}
                          </td>
                          <td className="py-1.5 pr-2">
                            <span className="rounded bg-[#E9F3EC] px-1.5 py-0.5 text-[9.5px] font-bold text-[#2B5239]">
                              {m.curve_id.toUpperCase()}
                            </span>
                          </td>
                          <td className="py-1.5 pr-2 text-[#9E3E1B]">
                            {truncateHex(m.ciphertext_hex, 14, 8)}
                          </td>
                          <td className="py-1.5 text-right text-[#6E6256]">
                            {m.plaintext_length}B
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* ==============================================================
                RIGHT COLUMN (~32% / 4 cols): Tab 1 | Tab 2 | Tab 3
                ============================================================== */}
            <section className="lg:col-span-4 editorial-card rounded-2xl overflow-hidden flex flex-col">
              {/* Lichess-style Right Panel Tab Header */}
              <div className="grid grid-cols-3 border-b-[1.5px] border-[#DFD3BF] bg-[#FAF6EE] text-xs font-extrabold">
                <button
                  type="button"
                  onClick={() => setRightTab("alice-bob")}
                  className={`cursor-pointer inline-flex items-center justify-center gap-1.5 py-3 px-2 border-b-2 transition ${
                    rightTab === "alice-bob"
                      ? "border-[#C85A32] bg-[#FFFDF8] text-[#1F1A17]"
                      : "border-transparent text-[#6E6256] hover:text-[#1F1A17]"
                  }`}
                >
                  <MessageSquareLock className="h-3.5 w-3.5 text-[#C85A32]" />
                  Alice &amp; Bob
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("technical")}
                  className={`cursor-pointer inline-flex items-center justify-center gap-1.5 py-3 px-2 border-b-2 transition ${
                    rightTab === "technical"
                      ? "border-[#2A6F7B] bg-[#FFFDF8] text-[#1F1A17]"
                      : "border-transparent text-[#6E6256] hover:text-[#1F1A17]"
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5 text-[#2A6F7B]" />
                  Technical
                </button>
                <button
                  type="button"
                  onClick={() => setRightTab("so-what")}
                  className={`cursor-pointer inline-flex items-center justify-center gap-1.5 py-3 px-2 border-b-2 transition ${
                    rightTab === "so-what"
                      ? "border-[#3F6E50] bg-[#FFFDF8] text-[#1F1A17]"
                      : "border-transparent text-[#6E6256] hover:text-[#1F1A17]"
                  }`}
                >
                  <Newspaper className="h-3.5 w-3.5 text-[#3F6E50]" />
                  So What?
                </button>
              </div>

              {/* Tab Body */}
              <div className="p-4 flex-1 bg-[#FFFDF8]">
                {/* TAB 1: ALICE & BOB LIVE ENCRYPTION GAME */}
                {rightTab === "alice-bob" && (
                  <RightAliceBobPanel
                    selectedCurveId={demoCurveId}
                    onSelectCurve={(c) => {
                      setDemoCurveId(c);
                      setSelectedCurveId(c);
                    }}
                    initialRoomCode={roomCodeParam}
                    initialRole={initialRole}
                    onGlobalMessageSent={recordGlobalMessage}
                    onSharedSecretStateChange={setHasSharedSecret}
                    onMessageActivity={() => setLastMessagePulse((n) => n + 1)}
                  />
                )}

                {/* TAB 2: TECHNICAL EXPLAINER */}
                {rightTab === "technical" && (
                  <div className="space-y-4">
                    {selectedKind === "algo" && activeAlgo ? (
                      <>
                        <div>
                          <span className="rounded bg-[#E6F1F3] px-2 py-0.5 font-mono text-[10px] font-bold text-[#1E5660]">
                            Technical Spec
                          </span>
                          <h3 className="mt-1.5 text-lg font-black text-[#1F1A17]">
                            {activeAlgo.name}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-[#4A4037]">
                            {activeAlgo.summary}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3">
                            <div className="text-[10px] font-bold uppercase text-[#7A6E61]">
                              Key / Digest Size
                            </div>
                            <div className="mt-0.5 font-mono text-base font-black text-[#1F1A17]">
                              {activeAlgo.key_size_bits} bits
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3">
                            <div className="text-[10px] font-bold uppercase text-[#7A6E61]">
                              Security Margin
                            </div>
                            <div className="mt-0.5 font-mono text-base font-black text-[#2B5239]">
                              {activeAlgo.security_bits}-bit
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3.5 space-y-1.5">
                          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#C85A32]">
                            Plain-English Analogy
                          </div>
                          <p className="font-serif text-sm italic text-[#1F1A17]">
                            {activeAlgo.analogy}
                          </p>
                        </div>

                        <div className="rounded-xl border border-[#E5D9C4] bg-[#FFFDF8] p-3.5 space-y-1.5">
                          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1E5660]">
                            Under the Hood
                          </div>
                          <p className="text-xs leading-relaxed text-[#4A4037]">
                            {activeAlgo.how_it_works}
                          </p>
                        </div>
                      </>
                    ) : (
                      activeCurve && (
                        <>
                          <div>
                            <span className="rounded bg-[#E6F1F3] px-2 py-0.5 font-mono text-[10px] font-bold text-[#1E5660]">
                              {activeCurve.form}
                            </span>
                            <h3 className="mt-1.5 text-lg font-black text-[#1F1A17]">
                              {activeCurve.name}
                            </h3>
                            <p className="mt-1 text-xs leading-relaxed text-[#4A4037]">
                              {activeCurve.beginner_explanation}
                            </p>
                          </div>

                          <div className="rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] p-3.5 space-y-2 font-mono text-[11px]">
                            <div>
                              <span className="text-[#7A6E61]">Equation: </span>
                              <strong className="text-[#1F1A17]">
                                {activeCurve.equation_display}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[#7A6E61]">Prime p: </span>
                              <span className="text-[#1E5660]">
                                {activeCurve.field_prime_display}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#7A6E61]">Aliases: </span>
                              <span className="text-[#4A4037]">
                                {activeCurve.aliases.join(", ")}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3">
                              <div className="text-[10px] font-bold uppercase text-[#7A6E61]">
                                Key Size
                              </div>
                              <div className="mt-0.5 font-mono text-base font-black text-[#1F1A17]">
                                {activeCurve.key_bits} bits
                              </div>
                              <div className="text-[10px] font-bold text-[#2B5239]">
                                ≈ RSA-{activeCurve.rsa_equivalent_bits}
                              </div>
                            </div>
                            <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3">
                              <div className="text-[10px] font-bold uppercase text-[#7A6E61]">
                                Security Level
                              </div>
                              <div className="mt-0.5 font-mono text-base font-black text-[#1F1A17]">
                                {activeCurve.security_bits}-bit
                              </div>
                              <div className="text-[10px] text-[#7A6E61]">
                                2^{activeCurve.security_bits} work
                              </div>
                            </div>
                          </div>

                          <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3.5 space-y-2 text-xs">
                            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1F1A17]">
                              Why ECDH Works on This Curve
                            </div>
                            <p className="text-[#4A4037] leading-relaxed">
                              Point addition is associative: jumping{" "}
                              <code className="font-bold text-[#1E5660]">a</code>{" "}
                              times from{" "}
                              <code className="font-bold text-[#5F344F]">
                                B = b·G
                              </code>{" "}
                              lands on the exact same finite-field dot as
                              jumping{" "}
                              <code className="font-bold text-[#5F344F]">b</code>{" "}
                              times from{" "}
                              <code className="font-bold text-[#1E5660]">
                                A = a·G
                              </code>
                              . An eavesdropper sees only{" "}
                              <code className="font-bold">G, A, B</code> and
                              cannot divide points to recover{" "}
                              <code className="font-bold">a</code> or{" "}
                              <code className="font-bold">b</code>.
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setRightTab("alice-bob")}
                            className="w-full cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#C85A32] px-3 py-2.5 text-xs font-extrabold text-[#FFFDF8] shadow-[0_2px_0_#943B1B] hover:bg-[#B44D27]"
                          >
                            Play Alice &amp; Bob on {demoCurveId.toUpperCase()}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )
                    )}
                  </div>
                )}

                {/* TAB 3: SO WHAT? (Hacks, Real Companies, Related News & LW16) */}
                {rightTab === "so-what" && (
                  <div className="space-y-4">
                    {/* Was It Hacked? Card */}
                    <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-black uppercase tracking-wider text-[#1F1A17]">
                          Was It Ever Hacked?
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            activeStory.wasItHacked.verdict === "Unbroken"
                              ? "bg-[#E9F3EC] text-[#2B5239] border border-[#BDD6C5]"
                              : activeStory.wasItHacked.verdict ===
                                  "Implementation Snafus"
                                ? "bg-[#FBF1DC] text-[#8E5F0E] border border-[#E7CE99]"
                                : "bg-[#F9EAE8] text-[#842D23] border border-[#E3BEBA]"
                          }`}
                        >
                          {activeStory.wasItHacked.verdict}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#38302A]">
                        {activeStory.wasItHacked.summary}
                      </p>
                      <div className="rounded-lg border border-[#E5D9C4] bg-[#FFFDF8] p-2.5">
                        <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#9E3E1B]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {activeStory.wasItHacked.famousIncidentTitle}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#5C5248]">
                          {activeStory.wasItHacked.famousIncidentStory}
                        </p>
                      </div>
                    </div>

                    {/* Who Uses It Every Day? */}
                    <div>
                      <div className="flex items-center gap-1.5 text-[10.5px] font-black uppercase tracking-wider text-[#1F1A17]">
                        <Cpu className="h-3.5 w-3.5 text-[#2A6F7B]" />
                        Popular Companies &amp; Tools Using It
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {activeStory.companiesUsingIt.map((co) => (
                          <span
                            key={co}
                            className="rounded-lg border border-[#DFD3BF] bg-[#FAF6EE] px-2.5 py-1 text-[11px] font-bold text-[#38302A]"
                          >
                            {co}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* The "So What?" Takeaway */}
                    <div className="rounded-xl border border-[#BDD6C5] bg-[#E9F3EC]/70 p-3.5">
                      <div className="text-[10.5px] font-black uppercase tracking-wider text-[#2B5239]">
                        The &ldquo;So What?&rdquo; Takeaway
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#23442F]">
                        {activeStory.soWhatTakeaway}
                      </p>
                    </div>

                    {/* Related News & Supabase Launch Week 16 Callout */}
                    <div className="space-y-2">
                      <div className="text-[10.5px] font-black uppercase tracking-wider text-[#1F1A17]">
                        Related News &amp; Recent Releases
                      </div>
                      {activeStory.newsItems.map((news) => (
                        <div
                          key={news.headline}
                          className={`rounded-xl border p-3 text-xs ${
                            news.isSupabaseLw16
                              ? "border-[#ECC4B4] bg-[#FBECE6]/70"
                              : "border-[#E5D9C4] bg-[#FAF6EE]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-mono font-bold text-[#6E6256]">
                              {news.date}
                            </span>
                            {news.isSupabaseLw16 && (
                              <span className="rounded bg-[#C85A32] px-1.5 py-0.5 text-[9px] font-black text-[#FFFDF8]">
                                SUPABASE LW16
                              </span>
                            )}
                          </div>
                          <div className="mt-1 font-extrabold text-[#1F1A17]">
                            {news.headline}
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#5C5248]">
                            {news.blurb}
                          </p>
                          {news.url && (
                            <a
                              href={news.url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#1E5660] hover:underline"
                            >
                              Read official post{" "}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      ))}

                      {/* Always-accessible jump to our LW16 Database Token Access Lab */}
                      <button
                        type="button"
                        onClick={() => setTopView("token-access")}
                        className="w-full cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1F1A17] px-3 py-2.5 text-xs font-extrabold text-[#FAF6EE] transition hover:bg-[#38302A]"
                      >
                        <KeyRound className="h-3.5 w-3.5 text-[#D4962A]" />
                        Open LW16 Database Token Access Lab
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        </main>
      )}

      {/* Minimal Deadpan Editorial Footer */}
      <footer className="border-t border-[#E2D7C5] bg-[#FAF6EE] py-3">
        <div className="mx-auto flex max-w-[1520px] flex-col items-center justify-between gap-1.5 px-5 text-[11px] text-[#6E6256] sm:flex-row">
          <div>
            <strong className="text-[#1F1A17]">Curve Your Cryptography</strong>{" "}
            · Built from scratch for{" "}
            <span className="font-bold text-[#2B5239]">
              Supabase Builder Day Austin
            </span>{" "}
            · Postgres, RLS &amp; Realtime
          </div>
          <div className="font-mono text-[10.5px] text-[#7A6E61]">
            @noble/curves (P-256 · ES256 · secp256k1 · X25519 · P-384) + Web
            Crypto AES-256-GCM
          </div>
        </div>
      </footer>
    </div>
  );
}
