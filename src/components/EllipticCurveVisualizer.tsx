"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { EllipticCurveInfo, SupportedDemoCurveId } from "@/types/crypto";
import {
  addWeierstrassPoints,
  computeFiniteFieldPoints,
  computeFiniteFieldScalarHops,
  isSupportedDemoCurve,
  type Point2D,
} from "@/lib/ecc-engine";

interface EllipticCurveVisualizerProps {
  curves: EllipticCurveInfo[];
  curveStats: Record<string, number>;
  selectedCurveId: string;
  onSelectCurveId: (curveId: string) => void;
  onEncryptOnCurve: (curveId: SupportedDemoCurveId) => void;
}

const CURVE_PALETTE: Record<
  string,
  { stroke: string; softBg: string; pill: string; activeCard: string; dot: string }
> = {
  cyan: {
    stroke: "#2A6F7B",
    softBg: "rgba(42, 111, 123, 0.14)",
    pill: "bg-[#E6F1F3] text-[#1E5660] border-[#BBD6DB]",
    activeCard: "border-[#2A6F7B] bg-[#FFFDF8] ring-2 ring-[#2A6F7B]/20",
    dot: "#2A6F7B",
  },
  amber: {
    stroke: "#C85A32",
    softBg: "rgba(200, 90, 50, 0.15)",
    pill: "bg-[#FBECE6] text-[#9E3E1B] border-[#ECC4B4]",
    activeCard: "border-[#C85A32] bg-[#FFFDF8] ring-2 ring-[#C85A32]/20",
    dot: "#C85A32",
  },
  emerald: {
    stroke: "#3F6E50",
    softBg: "rgba(63, 110, 80, 0.14)",
    pill: "bg-[#E9F3EC] text-[#2B5239] border-[#BDD6C5]",
    activeCard: "border-[#3F6E50] bg-[#FFFDF8] ring-2 ring-[#3F6E50]/20",
    dot: "#3F6E50",
  },
  violet: {
    stroke: "#7C4D6B",
    softBg: "rgba(124, 77, 107, 0.14)",
    pill: "bg-[#F4EAF0] text-[#5F344F] border-[#D8C0CE]",
    activeCard: "border-[#7C4D6B] bg-[#FFFDF8] ring-2 ring-[#7C4D6B]/20",
    dot: "#7C4D6B",
  },
  rose: {
    stroke: "#A94438",
    softBg: "rgba(169, 68, 56, 0.14)",
    pill: "bg-[#F9EAE8] text-[#842D23] border-[#E3BEBA]",
    activeCard: "border-[#A94438] bg-[#FFFDF8] ring-2 ring-[#A94438]/20",
    dot: "#A94438",
  },
};

const LARRY_QUIPS: Record<string, string> = {
  p256: "“Every browser, every phone, every Passkey uses P-256. It’s the Toyota Camry of elliptic curves—unexciting, totally reliable, never lets you down.”",
  secp256k1:
    "“Just y² = x³ + 7? That’s it? No weird mystery constants? Honestly, I respect a curve that doesn’t try to show off. Bitcoin has taste.”",
  x25519:
    "“Curve25519 only needs the x-coordinate to agree on a secret. Doesn’t even bother with y! That’s the kind of efficiency I’m looking for.”",
  ed25519:
    "“Twisted Edwards curve—sounds like a guy I played golf with at Riviera. Turns out it signs SSH keys and Git commits without a single edge-case snafu.”",
  p384: "“384 bits. Equivalent to a 7,680-bit RSA key. A little overkill for texting your dinner reservation, sure, but who am I to judge?”",
};

function sampleCurvePaths(
  curve: EllipticCurveInfo,
  xMin: number,
  xMax: number,
  steps = 420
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
      curve.plot_type === "koblitz"
        ? 0
        : curve.id === "p384"
          ? -2.4
          : -2.1;
    const b =
      curve.plot_type === "koblitz"
        ? 1.6
        : curve.id === "p384"
          ? 1.25
          : 0.95;

    const gx = curve.plot_type === "koblitz" ? -0.95 : -1.2;
    const gy = Math.sqrt(Math.max(0.05, gx * gx * gx + a * gx + b));
    const G: Point2D = { x: gx, y: gy };

    const steps: HopStep[] = [
      {
        k: 1,
        point: G,
        explanation:
          "Start at the shared Generator dot G. Everyone in the room gets to see G.",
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
            ? "To get 2·G, draw the tangent at G, see where it smacks the curve, and flip straight across the x-axis."
            : `Draw a straight line through G and ${k - 1}·G, bounce off the third dot, and flip vertically to land at ${k}·G.`,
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
    const point = { x, y };
    return {
      k: i + 1,
      point,
      explanation:
        i === 0
          ? `Base generator point G on ${curve.name}.`
          : curve.plot_type === "montgomery"
            ? `Montgomery ladder hop ${i + 1}·G — calculates fast in constant time using only x-coordinates!`
            : `Unified Edwards addition lands cleanly at ${i + 1}·G with zero awkward vertical-line edge cases!`,
    };
  });
}

export function EllipticCurveVisualizer({
  curves,
  curveStats,
  selectedCurveId,
  onSelectCurveId,
  onEncryptOnCurve,
}: EllipticCurveVisualizerProps) {
  const [scalarK, setScalarK] = useState<number>(3);
  const [primeP, setPrimeP] = useState<29 | 73 | 131>(73);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const curve = useMemo(
    () => curves.find((c) => c.id === selectedCurveId) ?? curves[0],
    [curves, selectedCurveId]
  );

  const steps = useMemo(
    () => (curve ? buildScalarSteps(curve, 6) : []),
    [curve]
  );

  const activeStep = steps[Math.min(scalarK - 1, steps.length - 1)] ?? steps[0];

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setScalarK((prev) => (prev >= steps.length ? 1 : prev + 1));
    }, 1250);
    return () => clearInterval(timer);
  }, [isPlaying, steps.length]);

  const { finitePoints, finiteHops } = useMemo(() => {
    if (!curve) return { finitePoints: [], finiteHops: [] };
    const a = curve.plot_type === "koblitz" ? 0 : -3;
    const b = curve.plot_type === "koblitz" ? 7 : curve.id === "p384" ? 11 : 5;
    return {
      finitePoints: computeFiniteFieldPoints(a, b, primeP),
      finiteHops: computeFiniteFieldScalarHops(a, b, primeP, 6),
    };
  }, [curve, primeP]);

  if (!curve) return null;

  const palette = CURVE_PALETTE[curve.accent_color] ?? CURVE_PALETTE.cyan;

  // Dynamic smooth-curve bounds
  const allPoints = steps.flatMap((s) =>
    s.intersection ? [s.point, s.intersection] : [s.point]
  );
  const maxAbsX = Math.max(
    3.2,
    ...allPoints.map((p) => Math.abs(p.x) + 0.55)
  );
  const maxAbsY = Math.max(
    3.2,
    ...allPoints.map((p) => Math.abs(p.y) + 0.55)
  );
  const xMin = -Math.min(4.8, maxAbsX);
  const xMax = Math.min(4.8, maxAbsX);
  const yMax = Math.min(5.2, maxAbsY);
  const yMin = -yMax;

  const W = 540;
  const H = 370;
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

  // Finite field SVG coordinate helpers
  const padL = 42;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const toFfX = (x: number) => padL + (x / (primeP - 1)) * (W - padL - padR);
  const toFfY = (y: number) =>
    H - padB - (y / (primeP - 1)) * (H - padT - padB);

  const visibleFiniteHops = finiteHops.slice(
    0,
    Math.min(scalarK, finiteHops.length)
  );
  const currentFiniteHop = visibleFiniteHops[visibleFiniteHops.length - 1];

  const demoCurveTarget: SupportedDemoCurveId = isSupportedDemoCurve(curve.id)
    ? curve.id
    : "x25519";

  return (
    <div className="space-y-5">
      {/* 5-Curve Showcase Selector */}
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {curves.map((c) => {
          const isSelected = c.id === curve.id;
          const cPal = CURVE_PALETTE[c.accent_color] ?? CURVE_PALETTE.cyan;
          const usage = curveStats[c.id] ?? 0;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                onSelectCurveId(c.id);
                setScalarK(3);
                setIsPlaying(false);
              }}
              className={`cursor-pointer rounded-xl border-[1.5px] p-3.5 text-left transition ${
                isSelected
                  ? `${cPal.activeCard} shadow-[0_3px_0_#DFD3BF]`
                  : "border-[#E2D7C5] bg-[#FFFDF8]/75 hover:border-[#C5B59B] hover:bg-[#FFFDF8]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-sm tracking-tight text-[#1F1A17]">
                  {c.name}
                </span>
                <span className="rounded bg-[#F2EADD] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5C5248]">
                  {c.key_bits}b
                </span>
              </div>
              <div className="mt-1 text-[11px] font-semibold text-[#6E6256]">
                {c.form}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] text-[#7D7164]">
                <span className="truncate">{c.used_in[0]}</span>
                {usage > 0 && (
                  <span className="ml-1 shrink-0 rounded-full bg-[#E9F3EC] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#2B5239]">
                    {usage} sent
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* CENTER-STAGE DUAL GRAPHICS PANEL: Smooth Curve (Left) + Actual Finite Field (Right) */}
      <div className="editorial-card rounded-2xl p-4 sm:p-6">
        {/* Stage Header & Controls */}
        <div className="flex flex-col gap-4 border-b border-[#EAE0CF] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#1F1A17] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#FAF6EE]">
                Live Geometry
              </span>
              <h3 className="text-xl font-black tracking-tight text-[#1F1A17]">
                {curve.name}
              </h3>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${palette.pill}`}
              >
                {curve.form}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-[#5C5248]">
              Equation: <strong className="text-[#1F1A17]">{curve.equation_display}</strong>{" "}
              <span className="mx-1.5 text-[#C7B9A3]">|</span>
              Real prime: <span className="text-[#7A6E61]">{curve.field_prime_display}</span>
            </p>
          </div>

          {/* Interactive k·G Stepper Controls right at the top of the stage */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] px-3 py-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#6E6256]">
                Secret k =
              </span>
              <span className="font-mono text-base font-black text-[#C85A32]">
                {scalarK}
              </span>
              <input
                type="range"
                min={1}
                max={steps.length}
                value={scalarK}
                aria-label="Secret scalar k"
                onChange={(e) => {
                  setIsPlaying(false);
                  setScalarK(Number(e.target.value));
                }}
                className="w-24 sm:w-28 accent-[#C85A32] cursor-pointer"
              />
            </div>

            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1F1A17] px-3.5 py-2 text-xs font-bold text-[#FAF6EE] transition hover:bg-[#38302A]"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" /> Pause Hops
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" /> Animate k·G
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setScalarK(1);
              }}
              className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-[#DFD3BF] bg-[#FFFDF8] p-2 text-[#5C5248] transition hover:border-[#1F1A17] hover:text-[#1F1A17]"
              title="Reset to 1·G"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* TWIN SIDE-BY-SIDE CANVASES */}
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {/* GRAPH 1: Smooth Continuous Curve (The Intuition) */}
          <div className="flex flex-col">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#1F1A17]">
                  1. The Smooth Curve (How Humans Picture It)
                </div>
                <div className="text-[11px] text-[#6E6256]">
                  Draw a line, bounce off the curve, flip across x →{" "}
                  <span className="font-mono font-bold text-[#C85A32]">
                    {scalarK}·G
                  </span>
                </div>
              </div>
              <span className="rounded-md bg-[#F2EADD] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#5C5248]">
                ℝ (Real Numbers)
              </span>
            </div>

            <div className="relative overflow-hidden rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA]">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label={`${curve.name} continuous elliptic curve plot`}
              >
                {/* Warm graph paper grid */}
                {[-4, -3, -2, -1, 1, 2, 3, 4].map((v) => (
                  <g key={`grid-${v}`}>
                    <line
                      x1={toSvgX(v)}
                      y1={0}
                      x2={toSvgX(v)}
                      y2={H}
                      stroke="rgba(31, 26, 23, 0.065)"
                      strokeWidth={1}
                    />
                    <line
                      x1={0}
                      y1={toSvgY(v)}
                      x2={W}
                      y2={toSvgY(v)}
                      stroke="rgba(31, 26, 23, 0.065)"
                      strokeWidth={1}
                    />
                  </g>
                ))}

                {/* Crisp ink axes */}
                <line
                  x1={0}
                  y1={toSvgY(0)}
                  x2={W}
                  y2={toSvgY(0)}
                  stroke="rgba(31, 26, 23, 0.35)"
                  strokeWidth={1.3}
                />
                <line
                  x1={toSvgX(0)}
                  y1={0}
                  x2={toSvgX(0)}
                  y2={H}
                  stroke="rgba(31, 26, 23, 0.35)"
                  strokeWidth={1.3}
                />
                <text
                  x={W - 18}
                  y={toSvgY(0) - 7}
                  fill="#6E6256"
                  fontSize="11"
                  fontFamily="monospace"
                >
                  x
                </text>
                <text
                  x={toSvgX(0) + 8}
                  y={16}
                  fill="#6E6256"
                  fontSize="11"
                  fontFamily="monospace"
                >
                  y
                </text>

                {/* Curve ribbon + ink stroke */}
                {[...paths.upper, ...paths.lower].map((seg, i) => (
                  <g key={`seg-${i}`}>
                    <path
                      d={polylineToD(seg)}
                      fill="none"
                      stroke={palette.stroke}
                      strokeOpacity={0.18}
                      strokeWidth={10}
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

                {/* Chord/tangent bounce & reflection */}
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
                        r={5}
                        fill="#FFFDF8"
                        stroke="#C98A1B"
                        strokeWidth={2.4}
                      />
                    </g>
                  )}

                {/* Labeled Hops G..kG */}
                {steps.slice(0, scalarK).map((st, idx) => {
                  const isGenerator = idx === 0;
                  const isCurrent = st.k === activeStep?.k;
                  return (
                    <g key={`pt-${st.k}`}>
                      {isCurrent && (
                        <circle
                          cx={toSvgX(st.point.x)}
                          cy={toSvgY(st.point.y)}
                          r={13}
                          fill="rgba(200, 90, 50, 0.2)"
                        />
                      )}
                      <circle
                        cx={toSvgX(st.point.x)}
                        cy={toSvgY(st.point.y)}
                        r={isCurrent ? 6.8 : isGenerator ? 5.8 : 4.2}
                        fill={
                          isCurrent
                            ? "#C85A32"
                            : isGenerator
                              ? "#2A6F7B"
                              : "#7A6E61"
                        }
                        stroke="#FFFDF8"
                        strokeWidth={2}
                      />
                      <text
                        x={toSvgX(st.point.x) + 10}
                        y={toSvgY(st.point.y) - 8}
                        fill={
                          isCurrent
                            ? "#9E3E1B"
                            : isGenerator
                              ? "#1E5660"
                              : "#5C5248"
                        }
                        fontSize={isCurrent ? "12.5" : "11"}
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
            <p className="mt-2 text-xs leading-relaxed text-[#5C5248]">
              {activeStep?.explanation}
            </p>
          </div>

          {/* GRAPH 2: Actual Finite Field mod p (How Computers Really Do It!) */}
          <div className="flex flex-col">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#1F1A17]">
                  2. The Actual Finite Field (mod {primeP} Starfield)
                </div>
                <div className="text-[11px] text-[#6E6256]">
                  {finitePoints.length} discrete integer points · Watch{" "}
                  <span className="font-mono font-bold text-[#C85A32]">
                    1G → {scalarK}G
                  </span>{" "}
                  scramble!
                </div>
              </div>

              {/* Prime p Selector */}
              <div className="inline-flex rounded-lg border border-[#DFD3BF] bg-[#FAF6EE] p-0.5 font-mono text-[10px]">
                {([29, 73, 131] as const).map((pVal) => (
                  <button
                    key={pVal}
                    type="button"
                    onClick={() => setPrimeP(pVal)}
                    className={`cursor-pointer rounded-md px-2 py-1 font-bold transition ${
                      primeP === pVal
                        ? "bg-[#1F1A17] text-[#FAF6EE]"
                        : "text-[#6E6256] hover:text-[#1F1A17]"
                    }`}
                  >
                    p={pVal}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border-[1.5px] border-[#DDD0BC] bg-[#FAF5EA]">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label={`${curve.name} finite field scatter plot mod ${primeP}`}
              >
                {/* Frame */}
                <rect
                  x={padL}
                  y={padT}
                  width={W - padL - padR}
                  height={H - padT - padB}
                  fill="#FFFDF8"
                  stroke="#D8CBB5"
                  strokeWidth={1.2}
                />

                {/* Symmetry horizontal mirror line y = p/2 */}
                <line
                  x1={padL}
                  y1={toFfY((primeP - 1) / 2)}
                  x2={W - padR}
                  y2={toFfY((primeP - 1) / 2)}
                  stroke="#C98A1B"
                  strokeOpacity={0.55}
                  strokeDasharray="5 4"
                  strokeWidth={1.4}
                />
                <text
                  x={W - padR - 118}
                  y={toFfY((primeP - 1) / 2) - 6}
                  fill="#9E6A10"
                  fontSize="10"
                  fontFamily="monospace"
                  fontWeight="600"
                >
                  mirror line y = p/2
                </text>

                {/* Axis labels */}
                <text
                  x={padL}
                  y={H - 12}
                  fill="#6E6256"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  0
                </text>
                <text
                  x={W - padR - 26}
                  y={H - 12}
                  fill="#6E6256"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  x={primeP - 1}
                </text>
                <text
                  x={10}
                  y={padT + 8}
                  fill="#6E6256"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {primeP - 1}
                </text>
                <text
                  x={padL + (W - padL - padR) / 2 - 58}
                  y={H - 12}
                  fill="#5C5248"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  {currentFiniteHop
                    ? `Current ${currentFiniteHop.k}·G = (${currentFiniteHop.x}, ${currentFiniteHop.y})`
                    : `mod ${primeP}`}
                </text>

                {/* All valid discrete curve points in F_p */}
                {finitePoints.map((pt) => (
                  <circle
                    key={`${pt.x}-${pt.y}`}
                    cx={toFfX(pt.x)}
                    cy={toFfY(pt.y)}
                    r={primeP === 131 ? 2.4 : primeP === 73 ? 3.2 : 4.2}
                    fill={palette.dot}
                    fillOpacity={0.42}
                  />
                ))}

                {/* Real modular hop trajectory lines 1G -> 2G -> ... -> kG */}
                {visibleFiniteHops.map((hop, idx) => {
                  if (idx === 0) return null;
                  const prev = visibleFiniteHops[idx - 1];
                  return (
                    <line
                      key={`hop-line-${hop.k}`}
                      x1={toFfX(prev.x)}
                      y1={toFfY(prev.y)}
                      x2={toFfX(hop.x)}
                      y2={toFfY(hop.y)}
                      stroke="#C85A32"
                      strokeOpacity={idx === visibleFiniteHops.length - 1 ? 0.9 : 0.4}
                      strokeWidth={idx === visibleFiniteHops.length - 1 ? 2.2 : 1.4}
                      strokeDasharray="4 3"
                    />
                  );
                })}

                {/* Highlighted modular scalar hop dots */}
                {visibleFiniteHops.map((hop, idx) => {
                  const isGen = idx === 0;
                  const isCur = idx === visibleFiniteHops.length - 1;
                  return (
                    <g key={`fhop-${hop.k}`}>
                      {isCur && (
                        <circle
                          cx={toFfX(hop.x)}
                          cy={toFfY(hop.y)}
                          r={12}
                          fill="rgba(200, 90, 50, 0.22)"
                        />
                      )}
                      <circle
                        cx={toFfX(hop.x)}
                        cy={toFfY(hop.y)}
                        r={isCur ? 6.2 : isGen ? 5.2 : 4}
                        fill={
                          isCur ? "#C85A32" : isGen ? "#2A6F7B" : "#1F1A17"
                        }
                        stroke="#FFFDF8"
                        strokeWidth={1.8}
                      />
                      <text
                        x={Math.min(W - 44, toFfX(hop.x) + 8)}
                        y={Math.max(padT + 14, toFfY(hop.y) - 7)}
                        fill={isCur ? "#9E3E1B" : isGen ? "#1E5660" : "#38302A"}
                        fontSize={isCur ? "11.5" : "10"}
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
            <p className="mt-2 text-xs leading-relaxed text-[#5C5248]">
              Look at how{" "}
              <strong className="text-[#1F1A17]">
                {scalarK}·G jumps wildly across the grid
              </strong>{" "}
              modulo {primeP}. Real curves use a 77-digit prime—jumping forward
              takes 1 millisecond, while figuring out{" "}
              <code className="font-bold text-[#C85A32]">k</code> backward takes
              longer than the age of the universe!
            </p>
          </div>
        </div>

        {/* Bottom Curve Fact Strip + Larry Commentary + Next Step Button */}
        <div className="mt-5 grid gap-4 border-t border-[#EAE0CF] pt-5 lg:grid-cols-12 lg:items-center">
          {/* Deadpan Larry Commentary */}
          <div className="lg:col-span-6 rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-4">
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#C85A32]">
              <Sparkles className="h-3.5 w-3.5" />
              Larry&apos;s Take on {curve.name}
            </div>
            <p className="mt-1.5 font-serif text-base italic leading-snug text-[#1F1A17]">
              {LARRY_QUIPS[curve.id] ?? curve.tagline}
            </p>
            <p className="mt-1.5 text-xs text-[#5C5248]">
              {curve.beginner_explanation}
            </p>
          </div>

          {/* Compact Specs + CTA */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-3">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#7A6E61]">
                  Key Size
                </div>
                <div className="mt-0.5 font-mono text-base font-bold text-[#1F1A17]">
                  {curve.key_bits}b
                </div>
                <div className="text-[10px] font-medium text-[#3F6E50]">
                  ≈ RSA-{curve.rsa_equivalent_bits}
                </div>
              </div>
              <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#7A6E61]">
                  Security
                </div>
                <div className="mt-0.5 font-mono text-base font-bold text-[#1F1A17]">
                  {curve.security_bits}-bit
                </div>
                <div className="text-[10px] text-[#7A6E61]">
                  2^{curve.security_bits} ops
                </div>
              </div>
              <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-[#7A6E61]">
                  Everyday Use
                </div>
                <div className="mt-0.5 truncate text-xs font-bold text-[#1F1A17]">
                  {curve.used_in[0]}
                </div>
                <div className="truncate text-[10px] text-[#7A6E61]">
                  {curve.used_in[1] ?? curve.primary_use}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onEncryptOnCurve(demoCurveTarget)}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#C85A32] px-4 py-3 text-sm font-extrabold text-[#FFFDF8] shadow-[0_3px_0_#943B1B] transition hover:bg-[#B44D27] active:translate-y-0.5"
            >
              Encrypt a Message on {demoCurveTarget.toUpperCase()} with Alice
              &amp; Bob Below
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
