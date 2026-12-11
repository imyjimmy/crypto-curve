"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Grid,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Waves,
} from "lucide-react";
import type {
  CryptoAlgorithm,
  EllipticCurveInfo,
  SupportedDemoCurveId,
} from "@/types/crypto";
import {
  addWeierstrassPoints,
  computeFiniteFieldPoints,
  computeFiniteFieldScalarHops,
  type Point2D,
} from "@/lib/ecc-engine";

interface CenterCryptoStageProps {
  selectedKind: "curve" | "algo";
  curve: EllipticCurveInfo;
  algorithm: CryptoAlgorithm | null;
  activeDemoCurve: SupportedDemoCurveId;
  hasSharedSecret: boolean;
  lastMessagePulse: number;
  onSyncCurveToDemo: (curveId: SupportedDemoCurveId) => void;
}

const CURVE_COLORS: Record<string, { stroke: string; dot: string; badge: string }> = {
  cyan: {
    stroke: "#2A6F7B",
    dot: "#2A6F7B",
    badge: "bg-[#E6F1F3] text-[#1E5660] border-[#BBD6DB]",
  },
  amber: {
    stroke: "#C85A32",
    dot: "#C85A32",
    badge: "bg-[#FBECE6] text-[#9E3E1B] border-[#ECC4B4]",
  },
  emerald: {
    stroke: "#3F6E50",
    dot: "#3F6E50",
    badge: "bg-[#E9F3EC] text-[#2B5239] border-[#BDD6C5]",
  },
  violet: {
    stroke: "#7C4D6B",
    dot: "#7C4D6B",
    badge: "bg-[#F4EAF0] text-[#5F344F] border-[#D8C0CE]",
  },
  rose: {
    stroke: "#A94438",
    dot: "#A94438",
    badge: "bg-[#F9EAE8] text-[#842D23] border-[#E3BEBA]",
  },
};

function sampleCurvePaths(
  curve: EllipticCurveInfo,
  xMin: number,
  xMax: number,
  steps = 400
): { upper: Point2D[][]; lower: Point2D[][] } {
  const upper: Point2D[][] = [];
  const lower: Point2D[][] = [];
  let curUp: Point2D[] = [];
  let curLow: Point2D[] = [];

  const flush = () => {
    if (curUp.length > 1) upper.push(curUp);
    if (curLow.length > 1) lower.push(curLow);
    curUp = [];
    curLow = [];
  };

  for (let i = 0; i <= steps; i++) {
    const x = xMin + (i / steps) * (xMax - xMin);
    let y2: number;

    if (curve.plot_type === "weierstrass") {
      const a = curve.id === "p384" ? -2.4 : -2.1;
      const b = curve.id === "p384" ? 1.25 : 0.95;
      y2 = x * x * x + a * x + b;
    } else if (curve.plot_type === "koblitz") {
      y2 = x * x * x + 1.6;
    } else if (curve.plot_type === "montgomery") {
      y2 = x * x * x + 2.4 * x * x + x;
    } else {
      y2 = ((1 + x * x) / (1 + 3.2 * x * x)) * 4.2;
    }

    if (y2 >= 0 && y2 < 20) {
      const y = Math.sqrt(y2);
      curUp.push({ x, y });
      curLow.push({ x, y: -y });
    } else {
      flush();
    }
  }
  flush();
  return { upper, lower };
}

interface HopStep {
  k: number;
  point: Point2D;
  prevPoint?: Point2D;
  intersection?: Point2D;
  explanation: string;
}

function buildScalarSteps(curve: EllipticCurveInfo, maxK = 6): HopStep[] {
  if (curve.plot_type === "weierstrass" || curve.plot_type === "koblitz") {
    const a =
      curve.plot_type === "koblitz" ? 0 : curve.id === "p384" ? -2.4 : -2.1;
    const b =
      curve.plot_type === "koblitz" ? 1.6 : curve.id === "p384" ? 1.25 : 0.95;

    const gx = curve.plot_type === "koblitz" ? -0.95 : -1.2;
    const gy = Math.sqrt(Math.max(0.05, gx * gx * gx + a * gx + b));
    const G: Point2D = { x: gx, y: gy };

    const steps: HopStep[] = [
      {
        k: 1,
        point: G,
        explanation:
          "Start at the shared Generator dot G. Everyone in the coffee shop knows G.",
      },
    ];

    let current = G;
    for (let k = 2; k <= maxK; k++) {
      const res = addWeierstrassPoints(G, current, a);
      if (!res) break;
      steps.push({
        k,
        point: res.sum,
        prevPoint: current,
        intersection: res.intersection,
        explanation:
          k === 2
            ? "Double G: draw the tangent at G, hit the curve, flip across x → 2·G."
            : `Draw a straight line through G and ${k - 1}·G, bounce off the 3rd dot, flip across x → ${k}·G.`,
      });
      current = res.sum;
    }
    return steps;
  }

  const xs =
    curve.plot_type === "montgomery"
      ? [-1.45, 0.35, -0.78, 1.15, -1.65, 0.72]
      : [-1.4, 0.3, 1.6, -0.5, 1.1, -1.9];
  const signs = [1, -1, 1, 1, -1, -1];

  return xs.slice(0, maxK).map((x, i) => {
    const y2 =
      curve.plot_type === "montgomery"
        ? Math.max(0.02, x * x * x + 2.4 * x * x + x)
        : ((1 + x * x) / (1 + 3.2 * x * x)) * 4.2;
    const y = Math.sqrt(y2) * signs[i];
    return {
      k: i + 1,
      point: { x, y },
      explanation:
        i === 0
          ? `Base generator point G on ${curve.name}.`
          : curve.plot_type === "montgomery"
            ? `Montgomery ladder hop ${i + 1}·G — computed using only x-coordinates!`
            : `Twisted Edwards unified addition lands cleanly at ${i + 1}·G.`,
    };
  });
}

/** Interactive SHA-256 live avalanche visualizer for the Center Stage when Hashing is selected */
function HashAvalancheBoard({ algorithm }: { algorithm: CryptoAlgorithm }) {
  const [inputA, setInputA] = useState("Hello Bob! The deli is out of whitefish.");
  const [inputB, setInputB] = useState("Hello Bob! The deli is out of whitefish!");
  const [bitsA, setBitsA] = useState<number[]>([]);
  const [bitsB, setBitsB] = useState<number[]>([]);
  const [hexA, setHexA] = useState("");
  const [hexB, setHexB] = useState("");

  useEffect(() => {
    let active = true;
    async function compute() {
      const enc = new TextEncoder();
      const [bufA, bufB] = await Promise.all([
        globalThis.crypto.subtle.digest("SHA-256", enc.encode(inputA)),
        globalThis.crypto.subtle.digest("SHA-256", enc.encode(inputB)),
      ]);
      if (!active) return;
      const bytesA = new Uint8Array(bufA);
      const bytesB = new Uint8Array(bufB);
      const toBits = (arr: Uint8Array) => {
        const res: number[] = [];
        for (const byte of arr) {
          for (let b = 7; b >= 0; b--) res.push((byte >> b) & 1);
        }
        return res;
      };
      const toHex = (arr: Uint8Array) =>
        Array.from(arr)
          .map((x) => x.toString(16).padStart(2, "0"))
          .join("");
      setBitsA(toBits(bytesA));
      setBitsB(toBits(bytesB));
      setHexA(toHex(bytesA));
      setHexB(toHex(bytesB));
    }
    void compute();
    return () => {
      active = false;
    };
  }, [inputA, inputB]);

  const diffCount = bitsA.reduce(
    (acc, bit, idx) => acc + (bit !== bitsB[idx] ? 1 : 0),
    0
  );
  const diffPct = bitsA.length ? Math.round((diffCount / bitsA.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0CF] pb-3">
        <div>
          <span className="rounded bg-[#1F1A17] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#FAF6EE]">
            Live Avalanche Effect
          </span>
          <h2 className="mt-1 text-xl font-black tracking-tight text-[#1F1A17]">
            {algorithm.name} — Change 1 Punctuation Mark, Scramble Half the Bits
          </h2>
        </div>
        <div className="rounded-xl border border-[#ECC4B4] bg-[#FBECE6] px-3 py-1.5 text-center">
          <div className="font-mono text-lg font-black text-[#C85A32]">
            {diffCount}/256 ({diffPct}%)
          </div>
          <div className="text-[10px] font-bold text-[#9E3E1B]">
            bits flipped!
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#1E5660]">
            Message A (ends with period &ldquo;.&rdquo;)
          </label>
          <input
            type="text"
            value={inputA}
            onChange={(e) => setInputA(e.target.value)}
            className="w-full rounded-xl border border-[#D8CBB5] bg-[#FAF6EE] px-3 py-2 text-xs font-medium text-[#1F1A17] focus:border-[#2A6F7B] focus:bg-[#FFFDF8] focus:outline-none"
          />
          <div className="rounded-lg border border-[#E5D9C4] bg-[#FAF6EE] p-2 font-mono text-[10px] break-all text-[#1E5660]">
            {hexA || "…"}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#9E3E1B]">
            Message B (ends with exclamation &ldquo;!&rdquo;)
          </label>
          <input
            type="text"
            value={inputB}
            onChange={(e) => setInputB(e.target.value)}
            className="w-full rounded-xl border border-[#D8CBB5] bg-[#FAF6EE] px-3 py-2 text-xs font-medium text-[#1F1A17] focus:border-[#C85A32] focus:bg-[#FFFDF8] focus:outline-none"
          />
          <div className="rounded-lg border border-[#E5D9C4] bg-[#FAF6EE] p-2 font-mono text-[10px] break-all text-[#9E3E1B]">
            {hexB || "…"}
          </div>
        </div>
      </div>

      {/* 256-Bit Visual Diff Quilt */}
      <div className="rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA] p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-bold text-[#1F1A17]">
            256-Bit Fingerprint Comparison Grid (16 × 16 bits)
          </span>
          <div className="flex items-center gap-3 text-[10px] font-semibold">
            <span className="inline-flex items-center gap-1 text-[#C85A32]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#C85A32]" /> Flipped bit
            </span>
            <span className="inline-flex items-center gap-1 text-[#2A6F7B]">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#D8E7E9]" /> Unchanged bit
            </span>
          </div>
        </div>
        <div className="grid grid-cols-16 gap-1">
          {bitsA.map((bit, idx) => {
            const flipped = bit !== bitsB[idx];
            return (
              <div
                key={idx}
                title={`Bit #${idx}: ${bit} → ${bitsB[idx]}`}
                className={`aspect-square rounded-[3px] transition-colors ${
                  flipped ? "bg-[#C85A32]" : "bg-[#D8E7E9]"
                }`}
              />
            );
          })}
        </div>
        <p className="mt-3 text-xs text-[#5C5248]">
          Changing a single character alters roughly 50% of all 256 bits in a
          completely unpredictable pattern—making tampering obvious and reversing
          a hash impossible.
        </p>
      </div>
    </div>
  );
}

/** Interactive visual board for Symmetric / RSA / KDF / Post-Quantum algos */
function AlgorithmDiagramBoard({ algorithm }: { algorithm: CryptoAlgorithm }) {
  const isRsa = algorithm.id === "rsa-2048";
  const isSymmetric = algorithm.family_id === "symmetric";
  const isPqc = algorithm.id === "ml-kem";

  if (algorithm.family_id === "hashing") {
    return <HashAvalancheBoard algorithm={algorithm} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0CF] pb-3">
        <div>
          <span className="rounded bg-[#1F1A17] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#FAF6EE]">
            Algorithm Blueprint
          </span>
          <h2 className="mt-1 text-xl font-black tracking-tight text-[#1F1A17]">
            {algorithm.name}
          </h2>
          <p className="text-xs text-[#5C5248]">{algorithm.summary}</p>
        </div>
        <span className="rounded-lg border border-[#DFD3BF] bg-[#FAF6EE] px-3 py-1.5 font-mono text-xs font-bold text-[#1F1A17]">
          {algorithm.key_size_bits}-bit key · {algorithm.security_bits}b sec
        </span>
      </div>

      {isRsa ? (
        <div className="rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA] p-5 space-y-4">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#1F1A17]">
            Proportional Key-Size Comparison: Why Elliptic Curves Replaced RSA
          </div>
          <div className="space-y-3.5 font-mono text-xs">
            {[
              { label: "ECC P-256 / X25519 (128-bit security)", bits: 256, max: 7680, color: "bg-[#3F6E50]" },
              { label: "RSA-3072 (exact same 128-bit security!)", bits: 3072, max: 7680, color: "bg-[#C98A1B]" },
              { label: "ECC P-384 (192-bit security)", bits: 384, max: 7680, color: "bg-[#2A6F7B]" },
              { label: "RSA-7680 (exact same 192-bit security!)", bits: 7680, max: 7680, color: "bg-[#C85A32]" },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex justify-between text-[#38302A]">
                  <span className="font-semibold">{row.label}</span>
                  <span>{row.bits.toLocaleString()} bits</span>
                </div>
                <div className="h-4 w-full overflow-hidden rounded-full bg-[#E8DEC9]">
                  <div
                    className={`h-full rounded-full ${row.color}`}
                    style={{ width: `${Math.max(4, (row.bits / row.max) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-[#5C5248] leading-relaxed">
            RSA relies on multiplying two huge prime numbers (easy) vs. factoring
            them apart (hard). Because clever factoring algorithms exist, RSA
            needs keys 12×–20× larger than an Elliptic Curve for identical safety.
          </p>
        </div>
      ) : isSymmetric ? (
        <div className="rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA] p-5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#1F1A17] mb-3">
            Authenticated Encryption Flow (AEAD)
          </div>
          <svg viewBox="0 0 560 240" className="w-full h-auto">
            <rect x="15" y="25" width="135" height="58" rx="10" fill="#E6F1F3" stroke="#2A6F7B" strokeWidth="2" />
            <text x="82" y="50" textAnchor="middle" fill="#1E5660" fontSize="11" fontWeight="700">256-bit Secret Key</text>
            <text x="82" y="67" textAnchor="middle" fill="#5C5248" fontSize="9.5" fontFamily="monospace">from ECDH + HKDF</text>

            <rect x="15" y="102" width="135" height="52" rx="10" fill="#FBF1DC" stroke="#C98A1B" strokeWidth="2" />
            <text x="82" y="124" textAnchor="middle" fill="#8E5F0E" fontSize="11" fontWeight="700">96-bit Random IV</text>
            <text x="82" y="140" textAnchor="middle" fill="#5C5248" fontSize="9.5" fontFamily="monospace">fresh per message!</text>

            <rect x="15" y="172" width="135" height="52" rx="10" fill="#FFFDF8" stroke="#1F1A17" strokeWidth="2" />
            <text x="82" y="195" textAnchor="middle" fill="#1F1A17" fontSize="11" fontWeight="700">Your Plaintext</text>
            <text x="82" y="211" textAnchor="middle" fill="#5C5248" fontSize="9.5">&ldquo;Out of whitefish!&rdquo;</text>

            <line x1="150" y1="54" x2="215" y2="112" stroke="#2A6F7B" strokeWidth="2" strokeDasharray="4 3" />
            <line x1="150" y1="128" x2="215" y2="128" stroke="#C98A1B" strokeWidth="2" strokeDasharray="4 3" />
            <line x1="150" y1="198" x2="215" y2="144" stroke="#1F1A17" strokeWidth="2" strokeDasharray="4 3" />

            <rect x="215" y="72" width="145" height="112" rx="14" fill="#1F1A17" />
            <text x="287" y="114" textAnchor="middle" fill="#FAF6EE" fontSize="13" fontWeight="900">{algorithm.short_name}</text>
            <text x="287" y="134" textAnchor="middle" fill="#D4962A" fontSize="10" fontFamily="monospace">Encrypt + Auth MAC</text>
            <text x="287" y="156" textAnchor="middle" fill="#D7CEC0" fontSize="9.5">Hardware-accelerated</text>

            <line x1="360" y1="108" x2="412" y2="85" stroke="#C85A32" strokeWidth="2.5" />
            <line x1="360" y1="148" x2="412" y2="170" stroke="#3F6E50" strokeWidth="2.5" />

            <rect x="412" y="46" width="135" height="72" rx="10" fill="#FBECE6" stroke="#C85A32" strokeWidth="2" />
            <text x="479" y="75" textAnchor="middle" fill="#9E3E1B" fontSize="11" fontWeight="800">Ciphertext</text>
            <text x="479" y="94" textAnchor="middle" fill="#5C5248" fontSize="9.5" fontFamily="monospace">7fd9a3ea…6cd5</text>

            <rect x="412" y="136" width="135" height="72" rx="10" fill="#E9F3EC" stroke="#3F6E50" strokeWidth="2" />
            <text x="479" y="165" textAnchor="middle" fill="#2B5239" fontSize="11" fontWeight="800">128-bit Auth Tag</text>
            <text x="479" y="184" textAnchor="middle" fill="#5C5248" fontSize="9.5">Catches 1-bit tamper!</text>
          </svg>
        </div>
      ) : isPqc ? (
        <div className="rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA] p-5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#1F1A17] mb-2">
            Post-Quantum Lattice Intuition (Learning With Errors)
          </div>
          <svg viewBox="0 0 540 240" className="w-full h-auto">
            {Array.from({ length: 9 }).map((_, gx) =>
              Array.from({ length: 5 }).map((__, gy) => {
                const cx = 48 + gx * 55 + gy * 10;
                const cy = 36 + gy * 44;
                const isTarget = gx === 5 && gy === 2;
                return (
                  <g key={`${gx}-${gy}`}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isTarget ? 6 : 3.5}
                      fill={isTarget ? "#2A6F7B" : "#C5B59B"}
                    />
                    {isTarget && (
                      <>
                        <line x1={cx} y1={cy} x2={cx + 21} y2={cy - 14} stroke="#C85A32" strokeWidth="2" strokeDasharray="3 2" />
                        <circle cx={cx + 21} cy={cy - 14} r="6.5" fill="#C85A32" stroke="#FFFDF8" strokeWidth="2" />
                        <text x={cx + 31} y={cy - 12} fill="#9E3E1B" fontSize="10.5" fontFamily="monospace" fontWeight="700">
                          Noisy point (A·s + e)
                        </text>
                        <text x={cx - 48} y={cy + 20} fill="#1E5660" fontSize="10" fontFamily="monospace" fontWeight="700">
                          True lattice point
                        </text>
                      </>
                    )}
                  </g>
                );
              })
            )}
          </svg>
          <p className="mt-2 text-xs text-[#5C5248]">
            In 2D, snapping the orange noisy point back to the nearest grid dot
            looks easy. In <strong>768 dimensions</strong> (ML-KEM-768), finding
            the closest lattice point defeats even a quantum computer!
          </p>
        </div>
      ) : (
        <div className="rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA] p-5 space-y-3">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[#1F1A17]">
            Everyday Analogy
          </div>
          <p className="font-serif text-lg italic text-[#1F1A17] leading-snug">
            &ldquo;{algorithm.analogy}&rdquo;
          </p>
          <p className="text-xs text-[#5C5248] leading-relaxed">
            {algorithm.how_it_works}
          </p>
        </div>
      )}
    </div>
  );
}

export function CenterCryptoStage({
  selectedKind,
  curve,
  algorithm,
  activeDemoCurve,
  hasSharedSecret,
  lastMessagePulse,
  onSyncCurveToDemo,
}: CenterCryptoStageProps) {
  const [viewLayout, setViewLayout] = useState<"both" | "smooth" | "finite">("both");
  const [scalarK, setScalarK] = useState<number>(3);
  const [primeP, setPrimeP] = useState<29 | 73 | 131>(73);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const steps = useMemo(() => buildScalarSteps(curve, 6), [curve]);
  const activeStep = steps[Math.min(scalarK - 1, steps.length - 1)] ?? steps[0];

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setScalarK((prev) => (prev >= steps.length ? 1 : prev + 1));
    }, 1200);
    return () => clearInterval(timer);
  }, [isPlaying, steps.length]);

  const { finitePoints, finiteHops } = useMemo(() => {
    const a = curve.plot_type === "koblitz" ? 0 : -3;
    const b = curve.plot_type === "koblitz" ? 7 : curve.id === "p384" ? 11 : 5;
    return {
      finitePoints: computeFiniteFieldPoints(a, b, primeP),
      finiteHops: computeFiniteFieldScalarHops(a, b, primeP, 6),
    };
  }, [curve, primeP]);

  if (selectedKind === "algo" && algorithm && algorithm.id !== "ecdh") {
    return (
      <div className="editorial-card rounded-2xl p-4 sm:p-5 h-full flex flex-col justify-between">
        <AlgorithmDiagramBoard algorithm={algorithm} />
        <div className="mt-4 flex items-center justify-between border-t border-[#EAE0CF] pt-3 text-xs text-[#6E6256]">
          <span>
            Switch to any elliptic curve on the left to watch live curve &amp;
            finite-field geometry.
          </span>
          <button
            type="button"
            onClick={() => onSyncCurveToDemo(activeDemoCurve)}
            className="cursor-pointer font-bold text-[#C85A32] hover:underline"
          >
            Back to {activeDemoCurve.toUpperCase()} Curve →
          </button>
        </div>
      </div>
    );
  }

  const palette = CURVE_COLORS[curve.accent_color] ?? CURVE_COLORS.cyan;

  const allPoints = steps.flatMap((s) =>
    s.intersection ? [s.point, s.intersection] : [s.point]
  );
  const maxAbsX = Math.max(3.1, ...allPoints.map((p) => Math.abs(p.x) + 0.5));
  const maxAbsY = Math.max(3.1, ...allPoints.map((p) => Math.abs(p.y) + 0.5));
  const xMin = -Math.min(4.7, maxAbsX);
  const xMax = Math.min(4.7, maxAbsX);
  const yMax = Math.min(5.0, maxAbsY);
  const yMin = -yMax;

  const W = 540;
  const H = viewLayout === "both" ? 310 : 410;
  const toSvgX = (x: number) => ((x - xMin) / (xMax - xMin)) * W;
  const toSvgY = (y: number) => H - ((y - yMin) / (yMax - yMin)) * H;

  const paths = sampleCurvePaths(curve, xMin, xMax);
  const polylineToD = (pts: Point2D[]) =>
    pts
      .map(
        (p, idx) =>
          `${idx === 0 ? "M" : "L"}${toSvgX(p.x).toFixed(1)},${toSvgY(p.y).toFixed(1)}`
      )
      .join(" ");

  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const toFfX = (x: number) => padL + (x / (primeP - 1)) * (W - padL - padR);
  const toFfY = (y: number) =>
    H - padB - (y / (primeP - 1)) * (H - padT - padB);

  const visibleFiniteHops = finiteHops.slice(
    0,
    Math.min(scalarK, finiteHops.length)
  );
  const currentFiniteHop = visibleFiniteHops[visibleFiniteHops.length - 1];

  return (
    <div className="editorial-card rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
      {/* Top Graph Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EAE0CF] pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg sm:text-xl font-black tracking-tight text-[#1F1A17]">
              {curve.name}
            </h2>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${palette.badge}`}
            >
              {curve.form}
            </span>
            {hasSharedSecret && (
              <span
                key={lastMessagePulse}
                className="rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-2 py-0.5 font-mono text-[10px] font-bold text-[#2B5239]"
              >
                ● Alice &amp; Bob Key Active
              </span>
            )}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#5C5248]">
            {curve.equation_display}
          </div>
        </div>

        {/* View Toggle: Split (Both) | Smooth | Finite Field */}
        <div className="inline-flex rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] p-0.5 text-[11px]">
          {(
            [
              { id: "both", label: "Both", icon: Layers },
              { id: "smooth", label: "Curve (ℝ)", icon: Waves },
              { id: "finite", label: `mod ${primeP}`, icon: Grid },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = viewLayout === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setViewLayout(item.id)}
                className={`cursor-pointer inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold transition ${
                  active
                    ? "bg-[#1F1A17] text-[#FAF6EE]"
                    : "text-[#5C5248] hover:text-[#1F1A17]"
                }`}
              >
                <Icon className="h-3 w-3" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* INTERACTIVE CONTROLS BAR: Secret k Slider + Animate + Prime p */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#5C5248]">
            Private Scalar:
          </span>
          <span className="rounded-md bg-[#C85A32] px-2 py-0.5 font-mono text-xs font-black text-[#FFFDF8]">
            k = {scalarK}
          </span>
          <input
            type="range"
            min={1}
            max={steps.length}
            value={scalarK}
            aria-label="Private scalar k"
            onChange={(e) => {
              setIsPlaying(false);
              setScalarK(Number(e.target.value));
            }}
            className="w-24 sm:w-32 accent-[#C85A32] cursor-pointer"
          />
          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-[#1F1A17] px-2.5 py-1 text-[11px] font-bold text-[#FAF6EE] hover:bg-[#38302A]"
          >
            {isPlaying ? (
              <>
                <Pause className="h-3 w-3" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3 w-3" /> Play Hops
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setScalarK(1);
            }}
            className="cursor-pointer rounded-lg border border-[#DFD3BF] bg-[#FFFDF8] p-1 text-[#5C5248] hover:text-[#1F1A17]"
            title="Reset to 1·G"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Prime Modulus Picker */}
        <div className="flex items-center gap-1 font-mono text-[10px]">
          <span className="text-[#7A6E61] mr-1">Field prime:</span>
          {([29, 73, 131] as const).map((pVal) => (
            <button
              key={pVal}
              type="button"
              onClick={() => setPrimeP(pVal)}
              className={`cursor-pointer rounded px-1.5 py-0.5 font-bold transition ${
                primeP === pVal
                  ? "bg-[#2A6F7B] text-[#FFFDF8]"
                  : "bg-[#FFFDF8] text-[#5C5248] border border-[#E2D7C5] hover:text-[#1F1A17]"
              }`}
            >
              p={pVal}
            </button>
          ))}
        </div>
      </div>

      {/* GRAPH AREA: BOTH SMOOTH CURVE + ACTUAL FINITE FIELD PROMINENTLY SHOWN */}
      <div className="space-y-3.5">
        {(viewLayout === "both" || viewLayout === "smooth") && (
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-extrabold uppercase tracking-wider text-[#1F1A17]">
                Continuous Curve (ℝ) — Geometric Point Addition
              </span>
              <span className="font-mono text-[#6E6256]">
                G → {scalarK}·G
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA]">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label={`${curve.name} continuous elliptic curve graph`}
              >
                {[-4, -3, -2, -1, 1, 2, 3, 4].map((v) => (
                  <g key={`g-${v}`}>
                    <line
                      x1={toSvgX(v)}
                      y1={0}
                      x2={toSvgX(v)}
                      y2={H}
                      stroke="rgba(31, 26, 23, 0.06)"
                    />
                    <line
                      x1={0}
                      y1={toSvgY(v)}
                      x2={W}
                      y2={toSvgY(v)}
                      stroke="rgba(31, 26, 23, 0.06)"
                    />
                  </g>
                ))}
                <line
                  x1={0}
                  y1={toSvgY(0)}
                  x2={W}
                  y2={toSvgY(0)}
                  stroke="rgba(31, 26, 23, 0.34)"
                  strokeWidth={1.2}
                />
                <line
                  x1={toSvgX(0)}
                  y1={0}
                  x2={toSvgX(0)}
                  y2={H}
                  stroke="rgba(31, 26, 23, 0.34)"
                  strokeWidth={1.2}
                />

                {[...paths.upper, ...paths.lower].map((seg, i) => (
                  <g key={`seg-${i}`}>
                    <path
                      d={polylineToD(seg)}
                      fill="none"
                      stroke={palette.stroke}
                      strokeOpacity={0.18}
                      strokeWidth={9}
                      strokeLinecap="round"
                    />
                    <path
                      d={polylineToD(seg)}
                      fill="none"
                      stroke={palette.stroke}
                      strokeWidth={3}
                      strokeLinecap="round"
                    />
                  </g>
                ))}

                {activeStep &&
                  activeStep.prevPoint &&
                  activeStep.intersection &&
                  steps[0] && (
                    <g>
                      <line
                        x1={toSvgX(steps[0].point.x)}
                        y1={toSvgY(steps[0].point.y)}
                        x2={toSvgX(activeStep.intersection.x)}
                        y2={toSvgY(activeStep.intersection.y)}
                        stroke="#C98A1B"
                        strokeWidth={2}
                        strokeDasharray="6 4"
                      />
                      <line
                        x1={toSvgX(activeStep.prevPoint.x)}
                        y1={toSvgY(activeStep.prevPoint.y)}
                        x2={toSvgX(activeStep.intersection.x)}
                        y2={toSvgY(activeStep.intersection.y)}
                        stroke="#C98A1B"
                        strokeWidth={2}
                        strokeDasharray="6 4"
                      />
                      <line
                        x1={toSvgX(activeStep.intersection.x)}
                        y1={toSvgY(activeStep.intersection.y)}
                        x2={toSvgX(activeStep.point.x)}
                        y2={toSvgY(activeStep.point.y)}
                        stroke="#C85A32"
                        strokeWidth={2}
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={toSvgX(activeStep.intersection.x)}
                        cy={toSvgY(activeStep.intersection.y)}
                        r={4.5}
                        fill="#FFFDF8"
                        stroke="#C98A1B"
                        strokeWidth={2.2}
                      />
                    </g>
                  )}

                {steps.slice(0, scalarK).map((st, idx) => {
                  const isGen = idx === 0;
                  const isCur = st.k === activeStep?.k;
                  return (
                    <g key={`pt-${st.k}`}>
                      {isCur && (
                        <circle
                          cx={toSvgX(st.point.x)}
                          cy={toSvgY(st.point.y)}
                          r={12}
                          fill="rgba(200, 90, 50, 0.22)"
                        />
                      )}
                      <circle
                        cx={toSvgX(st.point.x)}
                        cy={toSvgY(st.point.y)}
                        r={isCur ? 6.5 : isGen ? 5.5 : 4}
                        fill={
                          isCur ? "#C85A32" : isGen ? "#2A6F7B" : "#7A6E61"
                        }
                        stroke="#FFFDF8"
                        strokeWidth={2}
                      />
                      <text
                        x={toSvgX(st.point.x) + 9}
                        y={toSvgY(st.point.y) - 7}
                        fill={
                          isCur ? "#9E3E1B" : isGen ? "#1E5660" : "#5C5248"
                        }
                        fontSize={isCur ? "12" : "10.5"}
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {st.k === 1 ? "G" : `${st.k}G`}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <p className="mt-1.5 text-[11.5px] text-[#5C5248]">
              {activeStep?.explanation}
            </p>
          </div>
        )}

        {(viewLayout === "both" || viewLayout === "finite") && (
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-extrabold uppercase tracking-wider text-[#1F1A17]">
                Finite Field (mod {primeP}) — Real Discrete Point Cloud
              </span>
              <span className="font-mono text-[#6E6256]">
                {finitePoints.length} points
                {currentFiniteHop
                  ? ` · ${currentFiniteHop.k}G = (${currentFiniteHop.x}, ${currentFiniteHop.y})`
                  : ""}
              </span>
            </div>
            <div className="overflow-hidden rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA]">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label={`${curve.name} finite field scatter plot mod ${primeP}`}
              >
                <rect
                  x={padL}
                  y={padT}
                  width={W - padL - padR}
                  height={H - padT - padB}
                  fill="#FFFDF8"
                  stroke="#D8CBB5"
                  strokeWidth={1.2}
                />
                <line
                  x1={padL}
                  y1={toFfY((primeP - 1) / 2)}
                  x2={W - padR}
                  y2={toFfY((primeP - 1) / 2)}
                  stroke="#C98A1B"
                  strokeOpacity={0.55}
                  strokeDasharray="5 4"
                  strokeWidth={1.3}
                />
                <text
                  x={W - padR - 110}
                  y={toFfY((primeP - 1) / 2) - 5}
                  fill="#9E6A10"
                  fontSize="9.5"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  mirror line y = p/2
                </text>

                <text x={padL} y={H - 9} fill="#7A6E61" fontSize="9.5" fontFamily="monospace">
                  0
                </text>
                <text x={W - padR - 26} y={H - 9} fill="#7A6E61" fontSize="9.5" fontFamily="monospace">
                  x={primeP - 1}
                </text>
                <text x={8} y={padT + 8} fill="#7A6E61" fontSize="9.5" fontFamily="monospace">
                  {primeP - 1}
                </text>

                {finitePoints.map((pt) => (
                  <circle
                    key={`${pt.x}-${pt.y}`}
                    cx={toFfX(pt.x)}
                    cy={toFfY(pt.y)}
                    r={primeP === 131 ? 2.3 : primeP === 73 ? 3.1 : 4}
                    fill={palette.dot}
                    fillOpacity={0.42}
                  />
                ))}

                {visibleFiniteHops.map((hop, idx) => {
                  if (idx === 0) return null;
                  const prev = visibleFiniteHops[idx - 1];
                  return (
                    <line
                      key={`hl-${hop.k}`}
                      x1={toFfX(prev.x)}
                      y1={toFfY(prev.y)}
                      x2={toFfX(hop.x)}
                      y2={toFfY(hop.y)}
                      stroke="#C85A32"
                      strokeOpacity={idx === visibleFiniteHops.length - 1 ? 0.92 : 0.4}
                      strokeWidth={idx === visibleFiniteHops.length - 1 ? 2.2 : 1.3}
                      strokeDasharray="4 3"
                    />
                  );
                })}

                {visibleFiniteHops.map((hop, idx) => {
                  const isGen = idx === 0;
                  const isCur = idx === visibleFiniteHops.length - 1;
                  return (
                    <g key={`fh-${hop.k}`}>
                      {isCur && (
                        <circle
                          cx={toFfX(hop.x)}
                          cy={toFfY(hop.y)}
                          r={11}
                          fill="rgba(200, 90, 50, 0.22)"
                        />
                      )}
                      <circle
                        cx={toFfX(hop.x)}
                        cy={toFfY(hop.y)}
                        r={isCur ? 6 : isGen ? 5 : 3.8}
                        fill={isCur ? "#C85A32" : isGen ? "#2A6F7B" : "#1F1A17"}
                        stroke="#FFFDF8"
                        strokeWidth={1.8}
                      />
                      <text
                        x={Math.min(W - 42, toFfX(hop.x) + 8)}
                        y={Math.max(padT + 13, toFfY(hop.y) - 6)}
                        fill={isCur ? "#9E3E1B" : isGen ? "#1E5660" : "#38302A"}
                        fontSize={isCur ? "11" : "9.5"}
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        {hop.k === 1 ? "G" : `${hop.k}G`}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <p className="mt-1.5 text-[11.5px] text-[#5C5248]">
              Computers wrap the curve modulo a giant 77-digit prime—making{" "}
              <strong className="text-[#1F1A17]">G → {scalarK}G</strong> hop
              chaotically so nobody can reverse-engineer your secret{" "}
              <code className="font-bold text-[#C85A32]">k</code>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
