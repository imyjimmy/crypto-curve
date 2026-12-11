"use client";

import { useMemo, useState } from "react";
import {
  ArrowUp,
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
    iconBg: string;
    pillActive: string;
    text: string;
  }
> = {
  emerald: {
    badge: "bg-[#E9F3EC] text-[#2B5239] border-[#BDD6C5]",
    border: "border-[#DDD0BC] hover:border-[#3F6E50]",
    iconBg: "bg-[#E9F3EC] text-[#2B5239] border-[#BDD6C5]",
    pillActive: "bg-[#3F6E50] text-[#FFFDF8] border-[#3F6E50]",
    text: "text-[#2B5239]",
  },
  cyan: {
    badge: "bg-[#E6F1F3] text-[#1E5660] border-[#BBD6DB]",
    border: "border-[#DDD0BC] hover:border-[#2A6F7B]",
    iconBg: "bg-[#E6F1F3] text-[#1E5660] border-[#BBD6DB]",
    pillActive: "bg-[#2A6F7B] text-[#FFFDF8] border-[#2A6F7B]",
    text: "text-[#1E5660]",
  },
  amber: {
    badge: "bg-[#FBF1DC] text-[#8E5F0E] border-[#E7CE99]",
    border: "border-[#DDD0BC] hover:border-[#C98A1B]",
    iconBg: "bg-[#FBF1DC] text-[#8E5F0E] border-[#E7CE99]",
    pillActive: "bg-[#C85A32] text-[#FFFDF8] border-[#C85A32]",
    text: "text-[#9E3E1B]",
  },
  violet: {
    badge: "bg-[#F4EAF0] text-[#5F344F] border-[#D8C0CE]",
    border: "border-[#DDD0BC] hover:border-[#7C4D6B]",
    iconBg: "bg-[#F4EAF0] text-[#5F344F] border-[#D8C0CE]",
    pillActive: "bg-[#7C4D6B] text-[#FFFDF8] border-[#7C4D6B]",
    text: "text-[#5F344F]",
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
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="editorial-card rounded-2xl p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-3 py-0.5 text-[11px] font-bold text-[#2B5239]">
              <Sparkles className="h-3.5 w-3.5" />
              Live from Supabase Postgres · {families.length} families ·{" "}
              {algorithms.length} algorithms
            </div>
            <h3 className="mt-2 text-xl font-black tracking-tight text-[#1F1A17]">
              Wait—why are there so many algorithms?
            </h3>
            <p className="mt-1 max-w-2xl text-sm text-[#5C5248]">
              You don&apos;t use a butter knife to slice a bagel, and you
              don&apos;t use an elliptic curve to encrypt a 4K movie. Every app
              combines these four everyday families.
            </p>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7E71]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search (Bitcoin, WhatsApp, AES...)"
              className="w-full rounded-xl border border-[#D8CBB5] bg-[#FAF6EE] py-2.5 pl-9 pr-3 text-sm text-[#1F1A17] placeholder:text-[#8A7E71] focus:border-[#C85A32] focus:bg-[#FFFDF8] focus:outline-none"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedFamily("all")}
            className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
              selectedFamily === "all"
                ? "border-[#1F1A17] bg-[#1F1A17] text-[#FAF6EE]"
                : "border-[#DFD3BF] bg-[#FAF6EE] text-[#5C5248] hover:border-[#1F1A17] hover:text-[#1F1A17]"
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
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? style.pillActive
                    : "border-[#DFD3BF] bg-[#FAF6EE] text-[#5C5248] hover:border-[#1F1A17] hover:text-[#1F1A17]"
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
        <div className="editorial-card rounded-2xl p-10 text-center text-sm text-[#6E6256]">
          Nothing matched &ldquo;{search}&rdquo;. Try clearing the search box.
        </div>
      ) : (
        <div className="space-y-6">
          {filteredFamilies.map(({ family, algos }) => {
            const style =
              ACCENT_STYLES[family.accent_color] ?? ACCENT_STYLES.emerald;
            return (
              <section
                key={family.id}
                className="editorial-card rounded-2xl p-5 sm:p-6"
              >
                <div className="flex flex-col gap-4 border-b border-[#EAE0CF] pb-5 md:flex-row md:items-start md:justify-between">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${style.iconBg}`}
                    >
                      <FamilyIcon icon={family.icon} className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-lg font-black tracking-tight text-[#1F1A17]">
                        {family.name}
                      </h4>
                      <p className={`text-sm font-bold ${style.text}`}>
                        {family.tagline}
                      </p>
                      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#5C5248]">
                        {family.description}
                      </p>
                    </div>
                  </div>

                  <div className="max-w-md rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#6E6256]">
                      <Lightbulb className={`h-3.5 w-3.5 ${style.text}`} />
                      Everyday Analogy
                    </div>
                    <p className="mt-1 font-serif text-[13px] italic leading-relaxed text-[#38302A]">
                      {family.analogy}
                    </p>
                  </div>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {algos.map((algo) => {
                    const isExpanded = expandedAlgoId === algo.id;
                    return (
                      <div
                        key={algo.id}
                        className={`flex flex-col justify-between rounded-xl border-[1.5px] bg-[#FAF6EE]/70 p-4 transition ${style.border}`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h5 className="font-extrabold text-[#1F1A17]">
                                {algo.name}
                              </h5>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                    algo.status === "recommended"
                                      ? "border-[#BDD6C5] bg-[#E9F3EC] text-[#2B5239]"
                                      : algo.status === "emerging"
                                        ? "border-[#D8C0CE] bg-[#F4EAF0] text-[#5F344F]"
                                        : "border-[#E7CE99] bg-[#FBF1DC] text-[#8E5F0E]"
                                  }`}
                                >
                                  {algo.status === "emerging"
                                    ? "Post-Quantum"
                                    : algo.status}
                                </span>
                                <span className="rounded-md border border-[#DFD3BF] bg-[#FFFDF8] px-2 py-0.5 text-[10px] font-medium capitalize text-[#6E6256]">
                                  {algo.difficulty}
                                </span>
                              </div>
                            </div>
                            <div className="text-right font-mono text-[11px]">
                              <div className="font-bold text-[#1F1A17]">
                                {algo.key_size_bits}-bit
                              </div>
                              <div className="text-[10px] text-[#7A6E61]">
                                {algo.security_bits}b sec
                              </div>
                            </div>
                          </div>

                          <p className="mt-3 text-xs leading-relaxed text-[#38302A]">
                            {algo.summary}
                          </p>

                          <div className="mt-3 rounded-lg border border-[#E5D9C4] bg-[#FFFDF8] p-2.5 text-xs text-[#4A4037]">
                            <span className="font-bold text-[#1F1A17]">
                              Think of it like:{" "}
                            </span>
                            {algo.analogy}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAlgoId(isExpanded ? null : algo.id)
                            }
                            className="mt-2.5 cursor-pointer text-[11px] font-bold text-[#C85A32] hover:underline"
                          >
                            {isExpanded
                              ? "Hide the math details ↑"
                              : "How does it actually work? ↓"}
                          </button>
                          {isExpanded && (
                            <p className="mt-1.5 rounded-lg border border-[#E5D9C4] bg-[#FFFDF8] p-2.5 text-xs leading-relaxed text-[#5C5248]">
                              {algo.how_it_works}
                            </p>
                          )}
                        </div>

                        <div className="mt-4 border-t border-[#E5D9C4] pt-3">
                          <div className="flex flex-wrap gap-1.5">
                            {algo.used_in.map((place) => (
                              <span
                                key={place}
                                className="rounded-md border border-[#E5D9C4] bg-[#FFFDF8] px-2 py-0.5 text-[10px] font-medium text-[#5C5248]"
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
                                className={`mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition hover:brightness-95 ${style.badge}`}
                              >
                                Try {algo.demo_curve_id.toUpperCase()} with
                                Alice &amp; Bob
                                <ArrowUp className="h-3.5 w-3.5" />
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

      {/* Why Elliptic Curves Beat Giant RSA Keys */}
      <div className="editorial-card rounded-2xl p-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h4 className="text-lg font-black tracking-tight text-[#1F1A17]">
              Why did Elliptic Curves retire those giant 3,072-bit RSA keys?
            </h4>
            <p className="mt-1 max-w-2xl text-sm text-[#5C5248]">
              To reach the exact same{" "}
              <strong className="text-[#1F1A17]">128-bit security level</strong>,
              classic RSA needs a key 12× larger than an elliptic curve. Shorter
              keys mean faster phone handshakes and less battery drain.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onExploreCurves()}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#2A6F7B] px-4 py-2.5 text-xs font-extrabold text-[#FFFDF8] shadow-[0_2px_0_#1A4B54] transition hover:bg-[#225C66]"
          >
            Back to Curve Stage
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-5 space-y-3 font-mono text-xs">
          {[
            {
              label: "ECC P-256 / X25519 / secp256k1",
              bits: 256,
              max: 7680,
              security: "128-bit security",
              bar: "bg-[#3F6E50]",
            },
            {
              label: "RSA-3072 (exact same strength as 256-bit ECC!)",
              bits: 3072,
              max: 7680,
              security: "128-bit security",
              bar: "bg-[#C98A1B]",
            },
            {
              label: "ECC P-384",
              bits: 384,
              max: 7680,
              security: "192-bit security",
              bar: "bg-[#2A6F7B]",
            },
            {
              label: "RSA-7680 (exact same strength as 384-bit ECC!)",
              bits: 7680,
              max: 7680,
              security: "192-bit security",
              bar: "bg-[#C85A32]",
            },
          ].map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between text-[#38302A]">
                <span className="font-semibold">{row.label}</span>
                <span className="text-[#6E6256]">
                  {row.bits.toLocaleString()} bits · {row.security}
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-[#EAE0CF]">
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
