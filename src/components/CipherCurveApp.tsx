"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BookOpen,
  Database,
  Lock,
  MessageSquareLock,
  Sparkles,
  Waypoints,
} from "lucide-react";
import type {
  EncryptedMessageRow,
  InitialCatalogData,
  SupportedDemoCurveId,
} from "@/types/crypto";
import { isSupportedDemoCurve } from "@/lib/ecc-engine";
import { getSupabaseClient } from "@/lib/supabase";
import { AliceBobDemo } from "@/components/AliceBobDemo";
import { EllipticCurveVisualizer } from "@/components/EllipticCurveVisualizer";
import { CryptoFamiliesExplorer } from "@/components/CryptoFamiliesExplorer";

type ActiveTab = "demo" | "curves" | "families";

interface CipherCurveAppProps {
  initialData: InitialCatalogData;
  initialRoomCode?: string | null;
  initialRole?: "alice" | "bob" | null;
  initialTab?: string | null;
}

export function CipherCurveApp({
  initialData,
  initialRoomCode,
  initialRole,
  initialTab,
}: CipherCurveAppProps) {
  const resolveStartTab = (): ActiveTab => {
    if (initialRoomCode) return "demo";
    if (initialTab === "curves" || initialTab === "families" || initialTab === "demo") {
      return initialTab;
    }
    return "demo";
  };

  const [activeTab, setActiveTab] = useState<ActiveTab>(resolveStartTab);
  const [selectedDemoCurve, setSelectedDemoCurve] =
    useState<SupportedDemoCurveId>("p256");
  const [selectedVisualizerCurve, setSelectedVisualizerCurve] =
    useState<string>("p256");
  const [roomCodeParam, setRoomCodeParam] = useState<string | null>(
    initialRoomCode ?? null
  );

  const [recentMessages, setRecentMessages] = useState<EncryptedMessageRow[]>(
    initialData.recentMessages
  );
  const [curveStats, setCurveStats] = useState<Record<string, number>>(
    initialData.curveStats
  );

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

  // Live global Supabase Realtime feed so ciphertexts from any Austin demo appear live
  useEffect(() => {
    const channel = supabase
      .channel("global-ciphertext-feed")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "encrypted_messages",
        },
        (payload) => {
          const msg = payload.new as EncryptedMessageRow;
          recordGlobalMessage(msg);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [recordGlobalMessage, supabase]);

  const handleJumpToDemoWithCurve = useCallback(
    (curveId: SupportedDemoCurveId) => {
      setRoomCodeParam(null);
      setSelectedDemoCurve(curveId);
      setActiveTab("demo");
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("room");
        url.searchParams.delete("role");
        window.history.replaceState({}, "", url.pathname);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    []
  );

  const handleJumpToCurves = useCallback((curveId?: string) => {
    if (curveId) {
      setSelectedVisualizerCurve(curveId);
    }
    setActiveTab("curves");
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const handleSelectCurveFromDemo = useCallback((curveId: SupportedDemoCurveId) => {
    setSelectedDemoCurve(curveId);
    setSelectedVisualizerCurve(curveId);
  }, []);

  const totalLiveCiphertexts = useMemo(
    () =>
      Object.values(curveStats).reduce((acc, n) => acc + n, 0) ||
      recentMessages.length,
    [curveStats, recentMessages.length]
  );

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#070b14]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/15 text-emerald-300 shadow-sm shadow-emerald-500/20">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">
                  CipherCurve
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Supabase Builder Day · Austin
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Interactive Cryptography &amp; Elliptic Curve Lab
              </p>
            </div>
          </div>

          {/* Primary 3-Tab Switcher */}
          <nav
            aria-label="Primary lab sections"
            className="order-3 flex w-full items-center gap-1 rounded-xl border border-slate-800/90 bg-slate-900/90 p-1 sm:order-2 sm:w-auto"
          >
            <button
              type="button"
              onClick={() => setActiveTab("demo")}
              className={`flex-1 sm:flex-initial cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "demo"
                  ? "bg-emerald-400 text-slate-950 shadow-sm"
                  : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
              }`}
            >
              <MessageSquareLock className="h-3.5 w-3.5" />
              Alice ↔ Bob Demo
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("curves")}
              className={`flex-1 sm:flex-initial cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "curves"
                  ? "bg-cyan-400 text-slate-950 shadow-sm"
                  : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
              }`}
            >
              <Waypoints className="h-3.5 w-3.5" />
              Elliptic Curves ({initialData.curves.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("families")}
              className={`flex-1 sm:flex-initial cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "families"
                  ? "bg-violet-400 text-slate-950 shadow-sm"
                  : "text-slate-300 hover:bg-slate-800/70 hover:text-white"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              Crypto Families ({initialData.families.length})
            </button>
          </nav>

          {/* Live Supabase Telemetry Pill */}
          <div className="order-2 hidden items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1.5 text-[11px] text-slate-300 lg:flex sm:order-3">
            <Database className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono text-emerald-300">
              {totalLiveCiphertexts}
            </span>
            <span className="text-slate-400">ciphertexts stored</span>
          </div>
        </div>
      </header>

      {/* Compact Educational Hero Banner */}
      <div className="border-b border-slate-800/60 bg-slate-950/40">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              {activeTab === "demo"
                ? "Hello World: Real End-to-End Elliptic Curve Encryption over Supabase Realtime"
                : activeTab === "curves"
                  ? "Visual Guide: Compare Short Weierstrass, Koblitz, Montgomery & Edwards Curves"
                  : "Beginner's Map: How Symmetric, Asymmetric, Hashing & Post-Quantum Work Together"}
            </div>
            <p className="mt-0.5 text-sm text-slate-300">
              {activeTab === "demo"
                ? "Type a message as Alice, watch it travel through Supabase Postgres as unreadable ciphertext, and see Bob decrypt it live—or let Eve flip 1 bit."
                : activeTab === "curves"
                  ? "Step through scalar multiplication k·G, compare real curves like P-256, secp256k1, and Curve25519, and toggle mod-p finite field view."
                  : "Every cryptography algorithm grouped by family with plain-English analogies, real-world apps, and key-size comparisons."}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-slate-300">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Zero private keys ever leave your browser
            </span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {activeTab === "demo" && (
          <AliceBobDemo
            curves={initialData.curves}
            selectedCurveId={
              isSupportedDemoCurve(selectedDemoCurve)
                ? selectedDemoCurve
                : "p256"
            }
            onSelectCurve={handleSelectCurveFromDemo}
            initialRoomCode={roomCodeParam}
            initialRole={initialRole}
            recentGlobalMessages={recentMessages}
            onGlobalMessageSent={recordGlobalMessage}
            onJumpToCurves={(curveId) => handleJumpToCurves(curveId)}
            onJumpToFamilies={() => setActiveTab("families")}
          />
        )}

        {activeTab === "curves" && (
          <EllipticCurveVisualizer
            curves={initialData.curves}
            curveStats={curveStats}
            initialCurveId={selectedVisualizerCurve}
            onEncryptOnCurve={handleJumpToDemoWithCurve}
          />
        )}

        {activeTab === "families" && (
          <CryptoFamiliesExplorer
            families={initialData.families}
            algorithms={initialData.algorithms}
            onTryCurveInDemo={handleJumpToDemoWithCurve}
            onExploreCurves={(curveId) => handleJumpToCurves(curveId)}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/70 bg-slate-950/60 py-4">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <div>
            Built from scratch for{" "}
            <span className="text-emerald-400 font-medium">
              Supabase Builder Day Austin
            </span>{" "}
            · Powered by Supabase Postgres, Row Level Security &amp; Realtime
          </div>
          <div className="font-mono text-[11px] text-slate-500">
            @noble/curves (P-256 · secp256k1 · X25519 · P-384) + Web Crypto
            AES-256-GCM
          </div>
        </div>
      </footer>
    </div>
  );
}
