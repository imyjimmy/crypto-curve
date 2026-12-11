"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Cpu,
  Grid,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Waves,
} from "lucide-react";
import type { EllipticCurveInfo, SupportedDemoCurveId } from "@/types/crypto";
import {
  addWeierstrassPoints,
  computeFiniteFieldPoints,
  isSupportedDemoCurve,
  type Point2D,
} from "@/lib/ecc-engine";

interface EllipticCurveVisualizerProps {
  curves: EllipticCurveInfo[];
  curveStats: Record<string, number>;
  initialCurveId?: string;
  onEncryptOnCurve: (curveId: SupportedDemoCurveId) => void;
}

const CURVE_ACCENTS: Record<
  string,
  { stroke: string; fill: string; chip: string; ring: string; text: string }
> = {
  cyan: {
    stroke: "#38bdf8",
    fill: "rgba(56, 189, 248, 0.16)",
    chip: "border-cyan-500/40 bg-cyan-500/15 text-cyan-200",
    ring: "ring-cyan-400/50 border-cyan-400/60",
    text: "text-cyan-300",
  },
  amber: {
    stroke: "#f59e0b",
    fill: "rgba(245, 158, 11, 0.16)",
    chip: "border-amber-500/40 bg-amber-500/15 text-amber-200",
    ring: "ring-amber-400/50 border-amber-400/60",
    text: "text-amber-300",
  },
  emerald: {
    stroke: "#3ecf8e",
    fill: "rgba(62, 207, 142, 0.16)",
    chip: "border-emerald-500/40 bg-emerald-500/15 text-emerald-200",
    ring: "ring-emerald-400/50 border-emerald-400/60",
    text: "text-emerald-300",
  },
  violet: {
    stroke: "#a78bfa",
    fill: "rgba(167, 139, 250, 0.16)",
    chip: "border-violet-500/40 bg-violet-500/15 text-violet-200",
    ring: "ring-violet-400/50 border-violet-400/60",
    text: "text-violet-300",
  },
  rose: {
    stroke: "#fb7185",
    fill: "rgba(251, 113, 133, 0.16)",
    chip: "border-rose-500/40 bg-rose-500/15 text-rose-200",
    ring: "ring-rose-400/50 border-rose-400/60",
    text: "text-rose-300",
  },
};

// Visual plotting math over ℝ so each curve family displays its authentic shape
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
      // Two-component classic Weierstrass shape (a < 0)
      const a = curve.id === "p384" ? -2.4 : -2.1;
      const b = curve.id === "p384" ? 1.25 : 0.95;
      y2 = x * x * x + a * x + b;
    } else if (curve.plot_type === "koblitz") {
      // secp256k1: y² = x³ + b (a = 0, scaled b = 1.6 for clear visual)
      y2 = x * x * x + 1.6;
    } else if (curve.plot_type === "montgomery") {
      // Montgomery: y² = x³ + Ax² + x (scaled A = 2.4 so loop + right branch are crystal clear)
      y2 = x * x * x + 2.4 * x * x + x;
    } else {
      // Twisted Edwards: -x² + y² = 1 + d*x²*y² with scaled d = -3.2 -> y² = (1 + x²)/(1 + 3.2x²)
      y2 = (1 + x * x) / (1 + 3.2 * x * x);
      // Scale vertically so the arch is bold and dramatic
      y2 = y2 * 4.2;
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

    // Choose a clean generator G on the curve whose multiples 1G..6G stay visually readable
    const gx = curve.plot_type === "koblitz" ? -0.95 : -1.2;
    const gy = Math.sqrt(Math.max(0.05, gx * gx * gx + a * gx + b));
    const G: Point2D = { x: gx, y: gy };

    const steps: HopStep[] = [
      {
        k: 1,
        point: G,
        explanation:
          "Start at the public Generator point G. Everyone in the world knows G!",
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
            ? "To compute 2·G, draw the tangent at G, find where it hits the curve again, and flip vertically across the x-axis."
            : `Draw a straight line through G and ${k - 1}·G, bounce off the third curve intersection, and flip vertically to land at ${k}·G.`,
      });
      current = res.sum;
    }
    return steps;
  }

  // For Montgomery & Twisted Edwards, generate mathematically valid points on the curve to illustrate scalar hopping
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
            ? `Montgomery ladder step ${i + 1}·G — only the x-coordinate is needed for blazing-fast constant-time ECDH!`
            : `Unified Edwards point addition lands cleanly at ${i + 1}·G with zero special edge cases!`,
    };
  });
}

export function EllipticCurveVisualizer({
  curves,
  curveStats,
  initialCurveId,
  onEncryptOnCurve,
}: EllipticCurveVisualizerProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialCurveId && curves.some((c) => c.id === initialCurveId)
      ? initialCurveId
      : curves[0]?.id ?? "p256"
  );
  const [viewMode, setViewMode] = useState<"smooth" | "finite">("smooth");
  const [scalarK, setScalarK] = useState<number>(3);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const curve = useMemo(
    () => curves.find((c) => c.id === selectedId) ?? curves[0],
    [curves, selectedId]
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
    }, 1350);
    return () => clearInterval(timer);
  }, [isPlaying, steps.length]);

  const finitePoints = useMemo(() => {
    if (!curve) return [];
    const a = curve.plot_type === "koblitz" ? 0 : -3;
    const b = curve.plot_type === "koblitz" ? 7 : curve.id === "p384" ? 11 : 5;
    return computeFiniteFieldPoints(a, b, 73);
  }, [curve]);

  if (!curve) return null;

  const accent = CURVE_ACCENTS[curve.accent_color] ?? CURVE_ACCENTS.cyan;

  // Dynamic coordinate bounds so every step point fits comfortably in the 560x360 SVG
  const allPoints = steps.flatMap((s) =>
    s.intersection ? [s.point, s.intersection] : [s.point]
  );
  const maxAbsX = Math.max(
    3.2,
    ...allPoints.map((p) => Math.abs(p.x) + 0.5)
  );
  const maxAbsY = Math.max(
    3.2,
    ...allPoints.map((p) => Math.abs(p.y) + 0.5)
  );
  const xMin = -Math.min(4.8, maxAbsX);
  const xMax = Math.min(4.8, maxAbsX);
  const yMax = Math.min(5.2, maxAbsY);
  const yMin = -yMax;

  const W = 560;
  const H = 360;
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

  const demoCurveTarget: SupportedDemoCurveId = isSupportedDemoCurve(curve.id)
    ? curve.id
    : "x25519";

  return (
    <div className="space-y-6">
      {/* Top Curve Selector Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {curves.map((c) => {
          const isSelected = c.id === curve.id;
          const cAccent = CURVE_ACCENTS[c.accent_color] ?? CURVE_ACCENTS.cyan;
          const usage = curveStats[c.id] ?? 0;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setSelectedId(c.id);
                setScalarK(3);
                setIsPlaying(false);
              }}
              className={`cursor-pointer rounded-xl border p-3.5 text-left transition ${
                isSelected
                  ? `bg-slate-900/90 ring-1 ${cAccent.ring}`
                  : "border-slate-800/80 bg-slate-900/40 hover:border-slate-700 hover:bg-slate-900/70"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm text-white">
                  {c.name}
                </span>
                <span className="font-mono text-[10px] text-slate-400">
                  {c.key_bits}b
                </span>
              </div>
              <div className={`mt-1 text-[11px] font-medium ${cAccent.text}`}>
                {c.form}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                <span className="truncate">{c.used_in[0]}</span>
                {usage > 0 && (
                  <span className="ml-1 shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-emerald-300">
                    {usage} sent
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Interactive SVG Plot + Curve Anatomy */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Interactive Canvas */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-800/80 bg-slate-900/55 p-5 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold text-white">{curve.name}</h3>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${accent.chip}`}
                >
                  {curve.form}
                </span>
              </div>
              <p className="mt-0.5 font-mono text-xs text-slate-400">
                {curve.equation_display}
              </p>
            </div>

            {/* Smooth vs Finite Field Toggle */}
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("smooth")}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  viewMode === "smooth"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Waves className="h-3.5 w-3.5" />
                Smooth (ℝ)
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode("finite");
                  setIsPlaying(false);
                }}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  viewMode === "finite"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Grid className="h-3.5 w-3.5" />
                Finite Field (mod 73)
              </button>
            </div>
          </div>

          {/* SVG Plot Area */}
          <div className="relative mt-4 overflow-hidden rounded-xl border border-slate-800/90 bg-[#060a12]">
            {viewMode === "smooth" ? (
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label={`${curve.name} elliptic curve plot`}
              >
                {/* Subtle coordinate grid */}
                {[-3, -2, -1, 1, 2, 3].map((v) => (
                  <g key={`grid-${v}`}>
                    <line
                      x1={toSvgX(v)}
                      y1={0}
                      x2={toSvgX(v)}
                      y2={H}
                      stroke="rgba(148,163,184,0.08)"
                      strokeWidth={1}
                    />
                    <line
                      x1={0}
                      y1={toSvgY(v)}
                      x2={W}
                      y2={toSvgY(v)}
                      stroke="rgba(148,163,184,0.08)"
                      strokeWidth={1}
                    />
                  </g>
                ))}
                {/* Axes */}
                <line
                  x1={0}
                  y1={toSvgY(0)}
                  x2={W}
                  y2={toSvgY(0)}
                  stroke="rgba(148,163,184,0.28)"
                  strokeWidth={1.2}
                />
                <line
                  x1={toSvgX(0)}
                  y1={0}
                  x2={toSvgX(0)}
                  y2={H}
                  stroke="rgba(148,163,184,0.28)"
                  strokeWidth={1.2}
                />

                {/* Glow & Curve paths */}
                {[...paths.upper, ...paths.lower].map((seg, i) => (
                  <g key={`seg-${i}`}>
                    <path
                      d={polylineToD(seg)}
                      fill="none"
                      stroke={accent.stroke}
                      strokeOpacity={0.22}
                      strokeWidth={8}
                      strokeLinecap="round"
                    />
                    <path
                      d={polylineToD(seg)}
                      fill="none"
                      stroke={accent.stroke}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                  </g>
                ))}

                {/* Geometric chord/tangent + reflection for Weierstrass/Koblitz */}
                {activeStep &&
                  activeStep.prevPoint &&
                  activeStep.intersection &&
                  steps[0] && (
                    <g>
                      {/* Line connecting G, prevPoint, and intersection */}
                      <line
                        x1={toSvgX(steps[0].point.x)}
                        y1={toSvgY(steps[0].point.y)}
                        x2={toSvgX(activeStep.intersection.x)}
                        y2={toSvgY(activeStep.intersection.y)}
                        stroke="#fbbf24"
                        strokeWidth={1.6}
                        strokeDasharray="5 4"
                      />
                      <line
                        x1={toSvgX(activeStep.prevPoint.x)}
                        y1={toSvgY(activeStep.prevPoint.y)}
                        x2={toSvgX(activeStep.intersection.x)}
                        y2={toSvgY(activeStep.intersection.y)}
                        stroke="#fbbf24"
                        strokeWidth={1.6}
                        strokeDasharray="5 4"
                      />
                      {/* Vertical reflection across x-axis */}
                      <line
                        x1={toSvgX(activeStep.intersection.x)}
                        y1={toSvgY(activeStep.intersection.y)}
                        x2={toSvgX(activeStep.point.x)}
                        y2={toSvgY(activeStep.point.y)}
                        stroke="#3ecf8e"
                        strokeWidth={1.6}
                        strokeDasharray="3 3"
                      />
                      {/* Intersection point (before flip) */}
                      <circle
                        cx={toSvgX(activeStep.intersection.x)}
                        cy={toSvgY(activeStep.intersection.y)}
                        r={4.5}
                        fill="#0f172a"
                        stroke="#fbbf24"
                        strokeWidth={2}
                      />
                    </g>
                  )}

                {/* Trace of previous hops */}
                {steps.slice(0, scalarK).map((st, idx) => {
                  const isGenerator = idx === 0;
                  const isCurrent = st.k === activeStep?.k;
                  return (
                    <g key={`pt-${st.k}`}>
                      {isCurrent && (
                        <circle
                          cx={toSvgX(st.point.x)}
                          cy={toSvgY(st.point.y)}
                          r={12}
                          fill={accent.fill}
                        />
                      )}
                      <circle
                        cx={toSvgX(st.point.x)}
                        cy={toSvgY(st.point.y)}
                        r={isCurrent ? 6.5 : isGenerator ? 5.5 : 4}
                        fill={
                          isCurrent
                            ? "#3ecf8e"
                            : isGenerator
                              ? "#38bdf8"
                              : "#94a3b8"
                        }
                        stroke="#070b14"
                        strokeWidth={1.8}
                      />
                      <text
                        x={toSvgX(st.point.x) + 9}
                        y={toSvgY(st.point.y) - 8}
                        fill={
                          isCurrent
                            ? "#6ee7b7"
                            : isGenerator
                              ? "#7dd3fc"
                              : "#94a3b8"
                        }
                        fontSize={isCurrent ? "12" : "10.5"}
                        fontFamily="monospace"
                        fontWeight={isCurrent || isGenerator ? "700" : "500"}
                      >
                        {st.k === 1 ? "G" : `${st.k}G`}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              /* Finite Field mod 73 Scatter Plot */
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label={`${curve.name} finite field scatter plot mod 73`}
              >
                {/* Symmetry midline y = p/2 */}
                <line
                  x1={40}
                  y1={H / 2}
                  x2={W - 20}
                  y2={H / 2}
                  stroke="rgba(245, 158, 11, 0.35)"
                  strokeDasharray="4 4"
                  strokeWidth={1.2}
                />
                <text
                  x={W - 145}
                  y={H / 2 - 6}
                  fill="#fbbf24"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  mirror line y = p/2
                </text>

                {/* Grid frame */}
                <rect
                  x={40}
                  y={20}
                  width={W - 60}
                  height={H - 50}
                  fill="none"
                  stroke="rgba(148,163,184,0.2)"
                />
                <text
                  x={44}
                  y={H - 12}
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  x ∈ [0, 72] mod 73 · {finitePoints.length} discrete curve
                  points (real curves have ~2²⁵⁶ points!)
                </text>

                {finitePoints.map((pt, idx) => {
                  const sx = 40 + (pt.x / 72) * (W - 60);
                  const sy = H - 30 - (pt.y / 72) * (H - 50);
                  const isHighlighted = idx === (scalarK * 7) % finitePoints.length;
                  return (
                    <circle
                      key={`${pt.x}-${pt.y}`}
                      cx={sx}
                      cy={sy}
                      r={isHighlighted ? 5.5 : 3.2}
                      fill={isHighlighted ? "#3ecf8e" : accent.stroke}
                      fillOpacity={isHighlighted ? 1 : 0.85}
                    />
                  );
                })}
              </svg>
            )}
          </div>

          {/* Interactive k·G Stepper Controls */}
          <div className="mt-4 rounded-xl border border-slate-800/80 bg-slate-950/75 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Secret Scalar
                </span>
                <span className="rounded-md bg-emerald-500/15 px-2.5 py-0.5 font-mono text-sm font-bold text-emerald-300">
                  k = {scalarK}
                </span>
                <span className="font-mono text-xs text-slate-400">
                  → Public Key = {scalarK}·G
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-400/50 hover:text-white"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" /> Animate Hops
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setScalarK(1);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
                  title="Reset to 1·G"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <input
              type="range"
              min={1}
              max={steps.length}
              value={scalarK}
              onChange={(e) => {
                setIsPlaying(false);
                setScalarK(Number(e.target.value));
              }}
              className="mt-3 w-full accent-emerald-400 cursor-pointer"
            />

            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              {viewMode === "smooth"
                ? activeStep?.explanation
                : "Notice the horizontal mirror symmetry! In real cryptography, curves wrap around a massive prime modulus p (around 77 digits long), turning the smooth line into a cosmic starfield of points—making reversing k·G back to k practically impossible."}
            </p>
          </div>
        </div>

        {/* Right: Beginner Breakdown & Curve Specs */}
        <div className="lg:col-span-5 flex flex-col justify-between gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/55 p-5 backdrop-blur-md">
          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Curve Spotlight
              </div>
              <h4 className="mt-1 text-xl font-bold text-white">
                {curve.tagline}
              </h4>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {curve.beginner_explanation}
              </p>
            </div>

            {/* Key Specs Grid */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <div className="text-[11px] text-slate-400">Key Size</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-white">
                  {curve.key_bits} bits
                </div>
                <div className="text-[11px] text-emerald-400">
                  ≈ RSA-{curve.rsa_equivalent_bits}
                </div>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                <div className="text-[11px] text-slate-400">
                  Classical Security
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-white">
                  {curve.security_bits} bits
                </div>
                <div className="text-[11px] text-slate-400">
                  2^{curve.security_bits} operations
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 space-y-2 text-xs">
              <div>
                <span className="text-slate-500">Prime Field Modulus: </span>
                <span className="font-mono text-slate-200">
                  {curve.field_prime_display}
                </span>
              </div>
              <div>
                <span className="text-slate-500">Primary Job: </span>
                <span className="text-slate-200">{curve.primary_use}</span>
              </div>
              {curve.aliases.length > 0 && (
                <div>
                  <span className="text-slate-500">Also known as: </span>
                  <span className="font-mono text-slate-300">
                    {curve.aliases.join(", ")}
                  </span>
                </div>
              )}
            </div>

            {/* Real-World Usage Chips */}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                <Cpu className="h-3.5 w-3.5" />
                Where You Encounter {curve.name}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {curve.used_in.map((u) => (
                  <span
                    key={u}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${accent.chip}`}
                  >
                    {u}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* CTA into Alice & Bob Demo */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
              <Sparkles className="h-4 w-4" />
              {curve.supports_demo_ecdh
                ? `Ready for live ECDH encryption on ${curve.name}`
                : "Ed25519 is for signatures — its ECDH twin is X25519!"}
            </div>
            <p className="mt-1 text-xs text-slate-300">
              {curve.supports_demo_ecdh
                ? "Generate real Alice & Bob keypairs on this curve, encrypt a custom message, and watch the ciphertext stream live over Supabase Realtime."
                : "Ed25519 shares the exact same underlying math as Curve25519/X25519. Launch X25519 in the Alice & Bob lab to encrypt a message!"}
            </p>
            <button
              type="button"
              onClick={() => onEncryptOnCurve(demoCurveTarget)}
              className="mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-300"
            >
              Encrypt a message on {demoCurveTarget.toUpperCase()} with Alice
              &amp; Bob
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
