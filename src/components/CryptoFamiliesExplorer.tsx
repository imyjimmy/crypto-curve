"use client";

import { useMemo, useState } from "react";
import {
  ArrowRight,
  Fingerprint,
  KeyRound,
  Lightbulb,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  CryptoAlgorithm,
  CryptoFamily,
  SupportedDemoCurveId,
} from "@/types/crypto";
import { isSupportedDemoCurve } from "@/lib/ecc-engine";

interface CryptoFamiliesExplorerProps {
  families: CryptoFamily[];
  algorithms: CryptoAlgorithm[];
  onTryCurveInDemo: (curveId: SupportedDemoCurveId) => void;
  onExploreCurves: (curveId?: string) => void;
}

const ACCENT_STYLES: Record<
  string,
  {
    badge: string;
    border: string;
    glow: string;
    iconBg: string;
    pillActive: string;
    text: string;
  }
> = {
  emerald: {
    badge: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    border: "border-emerald-500/25 hover:border-emerald-400/50",
    glow: "from-emerald-500/12 via-transparent to-transparent",
    iconBg: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
    pillActive: "bg-emerald-500/20 text-emerald-200 border-emerald-400/50",
    text: "text-emerald-300",
  },
  cyan: {
    badge: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    border: "border-cyan-500/25 hover:border-cyan-400/50",
    glow: "from-cyan-500/12 via-transparent to-transparent",
    iconBg: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
    pillActive: "bg-cyan-500/20 text-cyan-200 border-cyan-400/50",
    text: "text-cyan-300",
  },
  amber: {
    badge: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    border: "border-amber-500/25 hover:border-amber-400/50",
    glow: "from-amber-500/12 via-transparent to-transparent",
    iconBg: "bg-amber-500/15 text-amber-300 border-amber-500/30",
    pillActive: "bg-amber-500/20 text-amber-200 border-amber-400/50",
    text: "text-amber-300",
  },
  violet: {
    badge: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    border: "border-violet-500/25 hover:border-violet-400/50",
    glow: "from-violet-500/12 via-transparent to-transparent",
    iconBg: "bg-violet-500/15 text-violet-300 border-violet-500/30",
    pillActive: "bg-violet-500/20 text-violet-200 border-violet-400/50",
    text: "text-violet-300",
  },
};

function FamilyIcon({ icon, className }: { icon: string; className?: string }) {
  switch (icon) {
    case "key-round":
      return <KeyRound className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    case "fingerprint":
      return <Fingerprint className={className} />;
    case "shield-check":
      return <ShieldCheck className={className} />;
    default:
      return <ShieldCheck className={className} />;
  }
}

export function CryptoFamiliesExplorer({
  families,
  algorithms,
  onTryCurveInDemo,
  onExploreCurves,
}: CryptoFamiliesExplorerProps) {
  const [selectedFamily, setSelectedFamily] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [expandedAlgoId, setExpandedAlgoId] = useState<string | null>("ecdh");

  const filteredFamilies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return families
      .filter((f) => selectedFamily === "all" || f.id === selectedFamily)
      .map((family) => {
        const algos = algorithms.filter((a) => {
          if (a.family_id !== family.id) return false;
          if (!q) return true;
          return (
            a.name.toLowerCase().includes(q) ||
            a.summary.toLowerCase().includes(q) ||
            a.analogy.toLowerCase().includes(q) ||
            a.used_in.some((u) => u.toLowerCase().includes(q)) ||
            family.name.toLowerCase().includes(q)
          );
        });
        return { family, algos };
      })
      .filter((group) => group.algos.length > 0);
  }, [families, algorithms, selectedFamily, search]);

  return (
    <div className="space-y-8">
      {/* Intro & Filter Bar */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-5 backdrop-blur-md">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              Loaded live from Supabase Postgres ({families.length} families ·{" "}
              {algorithms.length} algorithms)
            </div>
            <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-white">
              Cryptography Algorithms by Family
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Every secure app mixes algorithms from these four families. Think
              of them like specialized tools in a toolbox—you use{" "}
              <span className="text-cyan-300">Asymmetric ECC</span> to agree on
              a key, <span className="text-violet-300">HKDF</span> to refine it,
              and <span className="text-emerald-300">AES-GCM</span> to encrypt
              your message.
            </p>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter algorithms or apps (Bitcoin, TLS...)"
              className="w-full rounded-xl border border-slate-700/80 bg-slate-950/80 py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/60 focus:outline-none"
            />
          </div>
        </div>

        {/* Family filter pills */}
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedFamily("all")}
            className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              selectedFamily === "all"
                ? "border-slate-500 bg-slate-800 text-white"
                : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            All Families ({algorithms.length})
          </button>
          {families.map((fam) => {
            const style = ACCENT_STYLES[fam.accent_color] ?? ACCENT_STYLES.emerald;
            const active = selectedFamily === fam.id;
            const count = algorithms.filter((a) => a.family_id === fam.id).length;
            return (
              <button
                key={fam.id}
                type="button"
                onClick={() => setSelectedFamily(fam.id)}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? style.pillActive
                    : "border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                <FamilyIcon icon={fam.icon} className="h-3.5 w-3.5" />
                {fam.name} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped Family Sections */}
      {filteredFamilies.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-10 text-center text-sm text-slate-400">
          No algorithms matched &ldquo;{search}&rdquo;. Try clearing the filter.
        </div>
      ) : (
        <div className="space-y-8">
          {filteredFamilies.map(({ family, algos }) => {
            const style =
              ACCENT_STYLES[family.accent_color] ?? ACCENT_STYLES.emerald;
            return (
              <section
                key={family.id}
                className="rounded-2xl border border-slate-800/80 bg-slate-900/45 p-5 sm:p-6"
              >
                {/* Family Header */}
                <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-5 md:flex-row md:items-start md:justify-between">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${style.iconBg}`}
                    >
                      <FamilyIcon icon={family.icon} className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-white">
                        {family.name}
                      </h3>
                      <p className={`text-sm font-medium ${style.text}`}>
                        {family.tagline}
                      </p>
                      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400">
                        {family.description}
                      </p>
                    </div>
                  </div>

                  {/* Everyday analogy card */}
                  <div className="max-w-md rounded-xl border border-slate-800 bg-slate-950/75 p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Lightbulb className={`h-3.5 w-3.5 ${style.text}`} />
                      Everyday Analogy
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {family.analogy}
                    </p>
                  </div>
                </div>

                {/* Algorithm Cards */}
                <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {algos.map((algo) => {
                    const isExpanded = expandedAlgoId === algo.id;
                    return (
                      <div
                        key={algo.id}
                        className={`group relative flex flex-col justify-between overflow-hidden rounded-xl border bg-gradient-to-br bg-slate-950/80 p-4 transition ${style.border} ${style.glow}`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="font-semibold text-white">
                                {algo.name}
                              </h4>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                    algo.status === "recommended"
                                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                      : algo.status === "emerging"
                                        ? "border-violet-500/30 bg-violet-500/10 text-violet-300"
                                        : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                                  }`}
                                >
                                  {algo.status === "emerging"
                                    ? "Post-Quantum"
                                    : algo.status}
                                </span>
                                <span className="rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[10px] capitalize text-slate-400">
                                  {algo.difficulty}
                                </span>
                              </div>
                            </div>
                            <div className="text-right font-mono text-[11px] text-slate-400">
                              <div className="text-slate-200">
                                {algo.key_size_bits}-bit
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {algo.security_bits}b sec
                              </div>
                            </div>
                          </div>

                          <p className="mt-3 text-xs leading-relaxed text-slate-300">
                            {algo.summary}
                          </p>

                          {/* Analogy callout */}
                          <div className="mt-3 rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs text-slate-300">
                            <span className="font-semibold text-slate-200">
                              Think of it like:{" "}
                            </span>
                            {algo.analogy}
                          </div>

                          {/* Expandable under-the-hood */}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAlgoId(isExpanded ? null : algo.id)
                            }
                            className="mt-2.5 cursor-pointer text-[11px] font-medium text-slate-400 hover:text-white"
                          >
                            {isExpanded
                              ? "Hide how it works ↑"
                              : "How does it work? ↓"}
                          </button>
                          {isExpanded && (
                            <p className="mt-1.5 rounded-lg border border-slate-800/60 bg-slate-950/90 p-2.5 text-xs leading-relaxed text-slate-400">
                              {algo.how_it_works}
                            </p>
                          )}
                        </div>

                        {/* Footer: Used In + Action */}
                        <div className="mt-4 border-t border-slate-800/70 pt-3">
                          <div className="flex flex-wrap gap-1.5">
                            {algo.used_in.map((place) => (
                              <span
                                key={place}
                                className="rounded-md bg-slate-900 px-2 py-0.5 text-[10px] text-slate-400"
                              >
                                {place}
                              </span>
                            ))}
                          </div>

                          {algo.demo_curve_id &&
                            isSupportedDemoCurve(algo.demo_curve_id) && (
                              <button
                                type="button"
                                onClick={() =>
                                  onTryCurveInDemo(
                                    algo.demo_curve_id as SupportedDemoCurveId
                                  )
                                }
                                className={`mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${style.badge} hover:brightness-110`}
                              >
                                Try live with Alice &amp; Bob (
                                {algo.demo_curve_id.toUpperCase()})
                                <ArrowRight className="h-3.5 w-3.5" />
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Why Elliptic Curves Won: Visual Key Size Comparison */}
      <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-cyan-950/30 via-slate-900/70 to-slate-950 p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-lg font-bold text-white">
              Why did Elliptic Curves replace huge RSA keys?
            </h3>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              To reach the exact same{" "}
              <span className="text-cyan-300 font-medium">
                128-bit security level
              </span>{" "}
              (taking longer than the age of the universe to brute-force), RSA
              needs a 3,072-bit key—while an elliptic curve only needs{" "}
              <span className="text-emerald-300 font-medium">256 bits</span>{" "}
              (12× smaller and dramatically faster on phones and servers).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onExploreCurves()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
          >
            Explore Elliptic Curves
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-3 font-mono text-xs">
          {[
            {
              label: "ECC P-256 / X25519 / secp256k1",
              bits: 256,
              max: 7680,
              security: "128-bit security",
              bar: "bg-emerald-400",
            },
            {
              label: "RSA-3072 (same strength as P-256!)",
              bits: 3072,
              max: 7680,
              security: "128-bit security",
              bar: "bg-amber-400/80",
            },
            {
              label: "ECC P-384",
              bits: 384,
              max: 7680,
              security: "192-bit security",
              bar: "bg-cyan-400",
            },
            {
              label: "RSA-7680 (same strength as P-384!)",
              bits: 7680,
              max: 7680,
              security: "192-bit security",
              bar: "bg-rose-400/80",
            },
          ].map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-slate-300">
                <span>{row.label}</span>
                <span className="text-slate-400">
                  {row.bits.toLocaleString()} bits · {row.security}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900">
                <div
                  className={`h-full rounded-full ${row.bar}`}
                  style={{
                    width: `${Math.max(4, (row.bits / row.max) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
