"use client";

/* ------------------------------------------------------------------ */
/*  IspHubScreen — Step 3: ISP Intelligence Hub                        */
/*                                                                     */
/*  3A  Light-mode 3D leaderboard podium ranking the three carriers    */
/*      (MTN / Airtel / Glo) by live download+stability score.         */
/*  3B  Expandable wave telemetry + 24h peak/off-peak analyzer for     */
/*      the selected carrier (see IspWaveCard).                        */
/*  Bottom feed — rolling 5-minute carrier intervals combined with     */
/*      real indoor scans / dead-spot logs from localStorage.          */
/*                                                                     */
/*  Honesty rules carried over from Steps 1–2: any carrier the user     */
/*  measured in Step 1 is bound VERBATIM (badge "Live SIM" when it's    */
/*  the active SIM, "Measured" for an earlier SIM swap; fresh 24 h).   */
/*  Untested carriers are structural model estimates (badge "Model")   */
/*  — never presented as measurements. The 5-second probe targets the  */
/*  same Cloudflare edge as Step 1 (the real ISP path — loopback may   */
/*  never feed displayed numbers) and only adds measured jitter into   */
/*  the MODEL carriers' oscillation.                                   */
/* ------------------------------------------------------------------ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw, Trophy, Medal, Zap, AlertTriangle } from "lucide-react";
import {
  CARRIER_ORDER,
  CARRIER_PROFILES,
  attenuationFactor,
  bandForHour,
  estimateCarrier,
  hourlySpeedCurve,
  isFreshBenchmark,
  loadActiveIsp,
  loadBenchmarks,
  loadDeadspotLedger,
  loadIndoorMaps,
  mapProviderToCarrier,
  noise,
  type BandInfo,
  type CarrierBenchmark,
  type CarrierKey,
  type DeadspotEntry,
  type IndoorMapRecord,
  type LiveEstimate,
} from "@/lib/isp/carriers";
import { IspWaveCard, type WaveMode } from "./IspWaveCard";
import { CF_LATENCY_URL } from "@/lib/speedTest";

/* ----------------------------- engine ------------------------------- */

type LiveMap = Record<CarrierKey, LiveEstimate>;
type SampleMap = Record<CarrierKey, number[]>;
type BenchMap = Partial<Record<CarrierKey, CarrierBenchmark>>;

/** Deterministic constants keep the SSR/first client render identical;
 *  the mount effect replaces them with device-local truth. */
const INITIAL_ATT = 0.78;
const INITIAL_HOUR = 12;
const INITIAL_AMP = 0.09;
const SAMPLE_COUNT = 16; // rolling live wave points, one per 5 s probe
const SEED_TICK = 15; // oscillator slot at boot: slots 0..15 fill the wave

function bandAt(hour: number): BandInfo {
  return bandForHour(hour);
}

/** Engine context: everything the per-carrier evaluators read. ANY carrier
 *  the user actually measured (benchmark from localStorage, still within
 *  its freshness window) is returned VERBATIM — the SIM-swap case keeps
 *  its real result. ctx.bench is pre-filtered to fresh benchmarks in the
 *  boot effect; the time-of-day curve, attenuation and oscillation never
 *  touch a bound figure. Untested carriers use the structural model. */
interface EngineCtx {
  bench: BenchMap;
  active: CarrierKey | null;
  att: number;
}

function liveFor(ctx: EngineCtx, k: CarrierKey, band: BandInfo, tick: number, amp: number): LiveEstimate {
  const bound = ctx.bench[k];
  if (bound) {
    return {
      down: bound.downloadMbps,
      up: bound.uploadMbps,
      pingMs: bound.latencyMs,
      jitterMs: bound.jitterMs,
    };
  }
  return estimateCarrier(k, ctx.att, band, tick, amp);
}

function sampleFor(ctx: EngineCtx, k: CarrierKey, band: BandInfo, tick: number, amp: number): number {
  const bound = ctx.bench[k];
  if (bound) {
    // Display motion AROUND the verbatim anchor — sinusoid drift mixed
    // with live-jitter noise, held between ±18% and ±25% so the zoomed
    // wave draws pronounced hills & valleys like Step 1's sparkline.
    const dispAmp = Math.min(0.25, Math.max(0.18, amp));
    const phase = tick * 0.55 + CARRIER_ORDER.indexOf(k) * 2.4;
    const salt = k.charCodeAt(0) * 31 + k.charCodeAt(1) * 7;
    const osc = 0.55 * Math.sin(phase) + 0.45 * noise(tick, salt);
    return Math.max(0.2, bound.downloadMbps * (1 + dispAmp * osc));
  }
  return estimateCarrier(k, ctx.att, band, tick, amp).down;
}

function computeLive(ctx: EngineCtx, band: BandInfo, tick: number, amp: number): LiveMap {
  const out = {} as LiveMap;
  for (const k of CARRIER_ORDER) out[k] = liveFor(ctx, k, band, tick, amp);
  return out;
}

function computeSamples(ctx: EngineCtx, band: BandInfo, tickEnd: number, amp: number): SampleMap {
  const out = {} as SampleMap;
  for (const k of CARRIER_ORDER) {
    const arr: number[] = [];
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      arr.push(sampleFor(ctx, k, band, tickEnd - (SAMPLE_COUNT - 1) + i, amp));
    }
    out[k] = arr;
  }
  return out;
}

/** Push one live sample into the rolling wave (every 5 s probe or manual
 *  refresh): drop the oldest of the 16 points, append the fresh one. */
function advanceSamples(prev: SampleMap, ctx: EngineCtx, band: BandInfo, tick: number, amp: number): SampleMap {
  const out = {} as SampleMap;
  for (const k of CARRIER_ORDER) {
    out[k] = [...prev[k].slice(-(SAMPLE_COUNT - 1)), sampleFor(ctx, k, band, tick, amp)];
  }
  return out;
}

/** Change of the last two rolling wave samples, %. */
function deltaPct(samples: number[]): number {
  if (samples.length < 2) return 0;
  const prev = samples[samples.length - 2];
  const cur = samples[samples.length - 1];
  return prev > 0 ? (cur / prev - 1) * 100 : 0;
}

/** Star score for the bottom feed rows (10…99). */
function windowScore(down: number): number {
  return Math.round(Math.min(99, Math.max(8, 34 + down * 2.5)));
}

/* ------------------------------ feed -------------------------------- */

interface FeedRow {
  id: string;
  title: string;
  handle: string;
  /** Rank in the combined leaderboard (podium holds 1–3; list starts at 4). */
  rank: number;
  score: number;
  delta: number;
  /** Carrier rows select a podium column; zone rows drop a cursor. */
  carrier?: CarrierKey;
  zone?: { label: string; mbps: number };
  sim?: boolean;
  badgeBg: string;
}

/* ----------------------------- screen ------------------------------- */

export function IspHubScreen() {
  /* Deterministic board before the mount effect loads storage. */
  const [att, setAtt] = useState(INITIAL_ATT);
  const [activeCarrier, setActiveCarrier] = useState<CarrierKey | null>(null);
  const [benchmarks, setBenchmarks] = useState<BenchMap>({});
  const [live, setLive] = useState<LiveMap>(() =>
    computeLive({ bench: {}, active: null, att: INITIAL_ATT }, bandAt(INITIAL_HOUR), SEED_TICK, INITIAL_AMP)
  );
  const [samples, setSamples] = useState<SampleMap>(() =>
    computeSamples({ bench: {}, active: null, att: INITIAL_ATT }, bandAt(INITIAL_HOUR), SEED_TICK, INITIAL_AMP)
  );
  const [nowHour, setNowHour] = useState(INITIAL_HOUR);
  const [bandLabel, setBandLabel] = useState(() => bandAt(INITIAL_HOUR).label);
  const [selected, setSelected] = useState<CarrierKey>("MTN");
  const [mode, setMode] = useState<WaveMode>("wave");
  const [zoneCursor, setZoneCursor] = useState<{ label: string; mbps: number } | null>(null);
  const [probing, setProbing] = useState(false);
  /** Real network probe (Cloudflare edge — the ISP path). `rtt`/`jitter`
   *  are measured values the UI may show; `fails` tracks consecutive
   *  probe misses so degraded tracking is never silently hidden. */
  const [probeState, setProbeState] = useState<{ rtt: number | null; jitter: number | null; fails: number }>({
    rtt: null,
    jitter: null,
    fails: 0,
  });
  const [indoorMaps, setIndoorMaps] = useState<IndoorMapRecord[]>([]);
  const [ledger, setLedger] = useState<DeadspotEntry[]>([]);

  /* Refs drive the interval engine without re-subscribing. */
  const ctxRef = useRef<EngineCtx>({ bench: {}, active: null, att: INITIAL_ATT });
  const ampRef = useRef(INITIAL_AMP);
  /** Oscillator slot counter — advances one slot per probe tick. */
  const tickRef = useRef(SEED_TICK);
  const prevRttRef = useRef<number | null>(null);
  const jitterRef = useRef(0);
  const failsRef = useRef(0);
  const probingRef = useRef(false);

  /* Boot: read every localStorage contract once. Storage is an external
   * system; the microtask defers the sync read out of the effect body
   * (keeps the react-hooks/set-state-in-effect rule happy while staying
   * SSR-safe — the deterministic defaults above render first). */
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      const bench = loadBenchmarks();
      const act = loadActiveIsp();
      const active = mapProviderToCarrier(act?.name ?? null);
      // Freshness gate: only benchmarks younger than FRESH_BENCH_MS may act
      // as verbatim anchors or calibrate attenuation. Earlier SIM-swap
      // measurements stay bound to their own carriers; stale ones (roaming,
      // different room/town) fall back to the structural model.
      const freshBench: BenchMap = {};
      for (const k of CARRIER_ORDER) {
        if (isFreshBenchmark(bench[k])) freshBench[k] = bench[k];
      }
      const activeBench = active ? freshBench[active] : undefined;
      // Pass the benchmark's timestamp: the time-of-day drop that was
      // already inside the Step 1 reading must not be baked into the
      // structural factor (otherwise the model double-penalizes).
      const measuredAtt = attenuationFactor(
        activeBench?.downloadMbps ?? null,
        active,
        activeBench?.ts
      );

      setBenchmarks(bench);
      setActiveCarrier(active);
      setSelected((sel) => (sel === "MTN" && active ? active : sel));
      setIndoorMaps(loadIndoorMaps());
      setLedger(loadDeadspotLedger());

      const now = new Date();
      const hour = now.getHours();
      const band = bandAt(hour);
      ctxRef.current = { bench: freshBench, active, att: measuredAtt };
      setAtt(measuredAtt);
      setNowHour(hour + now.getMinutes() / 60);
      setBandLabel(band.label);
      // Re-seed the oscillator and recompute BOTH series from the real
      // context — measured carriers ride the anchor wave, the others use
      // the structural model.
      tickRef.current = SEED_TICK;
      setLive(computeLive(ctxRef.current, band, tickRef.current, ampRef.current));
      setSamples(computeSamples(ctxRef.current, band, tickRef.current, ampRef.current));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /* One snapshot every 5 s (or on manual refresh): a real RTT probe for
   * jitter, then push a fresh point into each rolling wave. */
  const tick = useCallback(async () => {
    if (probingRef.current) return;
    probingRef.current = true;
    setProbing(true);

    let rtt: number | null = null;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 4000);
    try {
      // Measure the REAL ISP path — the same Cloudflare endpoint Step 1
      // uses for latency — never the local dev server (loopback numbers
      // may not feed the UI, same rule as the speed-test engine).
      const t0 = performance.now();
      const res = await fetch(CF_LATENCY_URL(Date.now()), {
        cache: "no-store",
        signal: ac.signal,
      });
      if (res.ok) rtt = performance.now() - t0;
    } catch {
      /* offline / blocked — the miss is surfaced in the UI, never hidden */
    } finally {
      clearTimeout(timer);
    }

    if (rtt != null) {
      failsRef.current = 0;
      const prev = prevRttRef.current;
      if (prev != null) {
        // Measured jitter: EMA of consecutive real RTT deltas (Step-1 style)
        const jump = Math.abs(rtt - prev);
        jitterRef.current = jitterRef.current * 0.55 + jump * 0.45;
        // Drives the MODEL carriers' oscillation amplitude only.
        const target = Math.min(
          0.28,
          Math.max(0.05, 0.05 + (jump / Math.max(rtt, 1)) * 0.5 + jump / 80)
        );
        ampRef.current = ampRef.current * 0.55 + target * 0.45;
      }
      prevRttRef.current = rtt;
      setProbeState({ rtt, jitter: prev != null ? jitterRef.current : null, fails: 0 });
    } else {
      failsRef.current += 1;
      setProbeState((s) => ({ ...s, fails: failsRef.current }));
    }

    tickRef.current += 1;

    const now = new Date();
    const hour = now.getHours();
    const band = bandAt(hour);
    setNowHour(hour + now.getMinutes() / 60);
    setBandLabel(band.label);
    setLive(computeLive(ctxRef.current, band, tickRef.current, ampRef.current));
    setSamples((prev) => advanceSamples(prev, ctxRef.current, band, tickRef.current, ampRef.current));

    setProbing(false);
    probingRef.current = false;
  }, []);

  useEffect(() => {
    // Probe immediately once mounted — no reason to make the first RTT
    // chip wait 5 seconds (StrictMode double-mount is guarded by probingRef).
    void tick();
    const iv = setInterval(() => void tick(), 5000);
    return () => clearInterval(iv);
  }, [tick]);

  /* --------------------------- derived view -------------------------- */

  /* Podium ranks STRICTLY by effective download Mbps — best value gets the
   * center 1st pillar, then left 2nd, right 3rd. No jitter weighting that
   * could invert 18.6 Mbps vs 14.7 Mbps on the first render. */
  const ranked = useMemo(
    () => [...CARRIER_ORDER].sort((a, b) => live[b].down - live[a].down),
    [live]
  );

  const waveCurve = useMemo(() => hourlySpeedCurve(selected, att), [selected, att]);

  /** Badge ladder per carrier: LIVE SIM = measured & currently the active
   *  data SIM; MEASURED = carrier holds the user's own fresh benchmark from
   *  an earlier SIM swap; MODEL = nothing fresh to trust, estimate only. */
  const bindingOf = useCallback(
    (k: CarrierKey): "live" | "measured" | "model" => {
      if (!isFreshBenchmark(benchmarks[k])) return "model";
      return k === activeCarrier ? "live" : "measured";
    },
    [benchmarks, activeCarrier]
  );

  /* Ranked 5-minute interval & zone rows — the podium's ranks 4+. Built
   * from each carrier's rolling-wave score plus real saved zone data. */
  const feedRows = useMemo<FeedRow[]>(() => {
    const unranked: Omit<FeedRow, "rank">[] = [];

    CARRIER_ORDER.forEach((k) => {
      const p = CARRIER_PROFILES[k];
      unranked.push({
        id: `carrier-${k}`,
        title: `${p.short} • Current 5m Window`,
        handle: k === activeCarrier ? p.handleActive : p.handleCalibrated,
        score: windowScore(live[k].down),
        delta: deltaPct(samples[k]),
        carrier: k,
        badgeBg: p.logoBg,
      });
    });

    /* Sweet-spot row — the newest saved indoor scan's measured peak. */
    const withPeak = indoorMaps.find((m) => (m.summary?.best ?? 0) > 0);
    if (withPeak) {
      const best = withPeak.summary?.best ?? 0;
      const worst = withPeak.summary?.worst ?? null;
      const mid = worst != null ? (best + worst) / 2 : best;
      unranked.push({
        id: "indoor-peak",
        title: "Window Corner • Sweet Spot",
        handle: "@indoor_scan_peak",
        score: Math.round(Math.min(99, Math.max(30, best * 3.8))),
        delta: mid > 0 ? (best / mid - 1) * 100 : 0,
        zone: { label: "Sweet Spot", mbps: best },
        badgeBg: "linear-gradient(135deg,#bbf7d0 0%,#10b95a 130%)",
      });
    }

    /* Dead-spot row — the slowest logged real measurement. */
    const slowest = ledger
      .filter((e) => e.speedMbps > 0)
      .reduce<DeadspotEntry | null>((min, e) => (min == null || e.speedMbps < min.speedMbps ? e : min), null);
    if (slowest) {
      const bestDown = Math.max(...CARRIER_ORDER.map((k) => live[k].down));
      unranked.push({
        id: "deadspot-log",
        title: "Corner Dead-Spot Log",
        handle: "@cached_offline_log",
        score: Math.round(Math.min(60, Math.max(5, slowest.speedMbps * 8))),
        delta: bestDown > 0 ? (slowest.speedMbps / bestDown - 1) * 100 : 0,
        zone: { label: "Dead Spot", mbps: slowest.speedMbps },
        sim: slowest.simulated,
        badgeBg: "linear-gradient(135deg,#fde68a 0%,#d97706 130%)",
      });
    }
    /* Rank strictly by star score: podium owns 1–3, the list starts at 4. */
    return [...unranked]
      .sort((a, b) => b.score - a.score)
      .map((row, i) => ({ ...row, rank: 4 + i }));
  }, [live, samples, activeCarrier, indoorMaps, ledger]);

  const activeRow = CARRIER_PROFILES[selected];

  /* ----------------------------- render ------------------------------ */

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-10 pt-16">
      {/* ---------- header ---------- */}
      <header className="mb-3">
        <h2 className="text-[24px] font-bold tracking-tight text-[#141715]">ISP Leaderboard</h2>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-[11px] text-[#6d7a71]">
            {probeState.fails > 0 ? (
              // Steady amber: the probe can't reach the edge, so this is
              // NOT live tracking — say so instead of pulsing green.
              <span className="relative flex h-2 w-2">
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#f59e0b]" />
              </span>
            ) : (
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10b95a] opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10b95a]" />
              </span>
            )}
            {probeState.fails > 0
              ? `Tracking degraded — probe unreachable (${probeState.fails} miss${probeState.fails === 1 ? "" : "es"}) • ${bandLabel}`
              : `Live signal tracking • ${bandLabel}`}
          </p>
          <button
            onClick={() => void tick()}
            disabled={probing}
            className="flex shrink-0 items-center gap-1.5 rounded-full border border-[#dce7de] bg-white px-3 py-1.5 text-[10.5px] font-semibold text-[#141715] shadow-sm transition hover:border-[#10b95a]/50 active:scale-95 disabled:opacity-60"
          >
            <RefreshCw size={12} strokeWidth={2.4} className={probing ? "animate-spin" : ""} />
            Refresh 5s
          </button>
        </div>
      </header>

      {/* ---------- 3A · podium ---------- */}
      <div className="flex items-end justify-center gap-3 px-1 pt-2">
        {[ranked[1], ranked[0], ranked[2]].map((key, colIdx) => {
          const place = colIdx === 1 ? 0 : colIdx === 0 ? 1 : 2;
          const p = CARRIER_PROFILES[key];
          const est = live[key];
          const isSelected = selected === key;
          const binding = bindingOf(key);
          const shrink = place === 0 ? "" : place === 1 ? "scale-[0.94]" : "scale-[0.9]";
          return (
            <button
              key={key}
              onClick={() => {
                setSelected(key);
                setZoneCursor(null);
              }}
              className={`group flex flex-1 flex-col items-center rounded-[22px] p-2 transition-all ${
                isSelected ? "ring-2 ring-[#10b95a]/50 bg-[#eaf6ef]/60" : ""
              } ${shrink}`}
            >
              {/* avatar + medal */}
              <div className="relative mb-1.5">
                <span
                  className={`grid place-items-center overflow-hidden rounded-full ring-[3px] shadow-md ${
                    place === 0 ? "h-14 w-14" : "h-12 w-12"
                  }`}
                  style={{ background: p.logoBg, "--tw-ring-color": p.ringA } as React.CSSProperties}
                >
                  <img
                    src={p.logo}
                    alt={p.initials}
                    draggable={false}
                    className={
                      p.logoFill
                        ? "h-full w-full object-cover"
                        : place === 0
                          ? "max-h-[46%] max-w-[70%] object-contain"
                          : "max-h-[42%] max-w-[64%] object-contain"
                    }
                  />
                </span>
                <span
                  className={`absolute -right-1.5 -top-1 grid place-items-center rounded-full text-white shadow-sm ${
                    place === 0 ? "h-5 w-5 bg-[#f6c651]" : place === 1 ? "h-4 w-4 bg-[#c9d2cd]" : "h-4 w-4"
                  }`}
                  style={place === 2 ? { background: "#e8b26a" } : undefined}
                >
                  {place === 0 ? (
                    <Trophy size={11} strokeWidth={2.4} />
                  ) : (
                    <Medal size={9} strokeWidth={2.4} />
                  )}
                </span>
              </div>

              {/* name */}
              <p className="max-w-full truncate text-[11px] font-semibold tracking-tight text-[#141715]">
                {p.label}
              </p>

              {/* live speed pill + selection highlight */}
              <span
                className={`mt-1 rounded-full font-bold shadow-sm transition ${
                  place === 0
                    ? "bg-[#10b95a] px-3 py-0.5 text-[12px] text-white"
                    : place === 1
                      ? "bg-[#d1fae5] px-2.5 py-0.5 text-[11px] text-[#065f46]"
                      : "bg-[#fef3c7] px-2.5 py-0.5 text-[11px] text-[#92400e]"
                } ${isSelected ? "ring-2 ring-[#10b95a]/60 ring-offset-1" : ""}`}
              >
                {est.down.toFixed(1)} Mbps
              </span>

              {/* Live SIM / Measured / Model chip */}
              <span
                className={`mt-1 rounded-full px-1.5 py-[1px] text-[8px] font-bold tracking-wide ${
                  binding === "live"
                    ? "bg-[#10b95a]/15 text-[#0b7a43]"
                    : binding === "measured"
                      ? "bg-[#d1fae5] text-[#065f46]"
                      : "bg-white text-[#6d7a71] ring-1 ring-[#e6ece7]"
                }`}
              >
                {binding === "live" ? "LIVE SIM" : binding === "measured" ? "MEASURED" : "MODEL"}
              </span>

              {/* 3D isometric pillar — angled roof lid over a gradient face */}
              <span
                className={`relative mt-2 w-full max-w-[92px] ${
                  place === 0 ? "h-[100px]" : place === 1 ? "h-[74px]" : "h-[56px]"
                }`}
              >
                {/* top surface (roof/lid) — foreshortened like a block viewed
                    slightly from above */}
                <span
                  aria-hidden
                  className="absolute inset-x-0 -top-[9px] h-[10px] origin-bottom rounded-[5px] bg-[#bce8ce] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]"
                  style={{ transform: "perspective(140px) rotateX(55deg)", transformStyle: "preserve-3d" }}
                />
                {/* front face */}
                <span className="relative grid h-full w-full place-items-center overflow-hidden rounded-t-2xl border-t border-white bg-gradient-to-b from-[#d3f2e0] via-[#e5f7ed] to-[#f7f9f8] shadow-[0_12px_24px_rgba(16,185,90,0.12)]">
                  <span className="pointer-events-none absolute inset-x-2 top-1 h-2 rounded-[100%] bg-white/70" />
                  <span className="grid h-full place-items-center text-[42px] font-extrabold tracking-tight text-[#10b95a]/25">
                    {place + 1}
                  </span>
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* ---------- ranked 5-minute interval & zone list (ranks 4+) ---------- */}
      <div className="mt-5 rounded-[24px] border border-white bg-white/85 p-1.5 shadow-sm backdrop-blur-md">
        <ul className="divide-y divide-[#eef3ef]">
          {feedRows.map((row) => {
            const tone =
              row.delta >= 2
                ? "text-[#16a34a] bg-[#e6f6ec]"
                : row.delta <= -40
                  ? "text-[#dc2626] bg-[#fee2e2]"
                  : row.delta <= -2
                    ? "text-[#d97706] bg-[#fef3c7]"
                    : "text-[#6d7a71] bg-[#eef1ef]";
            const isRowActive = row.carrier ? row.carrier === selected : zoneCursor != null;
            return (
              <li key={row.id}>
                <button
                  onClick={() => {
                    if (row.carrier) {
                      setSelected(row.carrier);
                      setZoneCursor(null);
                    } else if (row.zone) {
                      setZoneCursor(row.zone);
                      setSelected(activeCarrier ?? "MTN");
                    }
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-2xl px-2 py-2.5 text-left transition-all ${
                    isRowActive ? "ring-2 ring-[#10b95a]/50 bg-[#eaf6ef]/60" : "hover:bg-[#f7f9f8]"
                  }`}
                >
                  {/* trophy rank */}
                  <span className="w-9 shrink-0 text-[11px] font-bold text-[#9aa39d]">
                    🏆 {row.rank}
                  </span>

                  {/* badge */}
                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full shadow-sm ring-2 ring-white"
                    style={{
                      background: row.carrier
                        ? CARRIER_PROFILES[row.carrier].logoBg
                        : row.badgeBg,
                    }}
                  >
                    {row.zone?.label === "Sweet Spot" ? (
                      <Zap size={14} strokeWidth={2.2} className="text-white" />
                    ) : row.zone?.label === "Dead Spot" ? (
                      <AlertTriangle size={13} strokeWidth={2.2} className="text-white" />
                    ) : row.carrier ? (
                      <img
                        src={CARRIER_PROFILES[row.carrier].logo}
                        alt={CARRIER_PROFILES[row.carrier].initials}
                        draggable={false}
                        className={
                          CARRIER_PROFILES[row.carrier].logoFill
                            ? "h-full w-full object-cover"
                            : "max-h-[62%] max-w-[72%] object-contain"
                        }
                      />
                    ) : null}
                  </span>

                  {/* titles */}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12px] font-semibold tracking-tight text-[#141715]">
                        {row.title}
                      </span>
                      {row.sim && (
                        <span className="shrink-0 rounded-full bg-[#e0f0f4] px-1.5 py-[1px] text-[7.5px] font-bold text-[#0f5c6b]">
                          SIM
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-[#8b958e]">{row.handle}</span>
                  </span>

                  {/* score + delta */}
                  <span className="shrink-0 text-right">
                    <span className="text-[11px] font-bold text-[#eab308]">★ {row.score}</span>
                    <span
                      className={`mt-0.5 block rounded-full px-1.5 py-[1px] text-[9px] font-bold ${tone}`}
                    >
                      {row.delta >= 0 ? "+" : ""}
                      {row.delta.toFixed(2)}%
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* ---------- 3B · wave analyzer ---------- */}
      <div className="mt-5 mb-2">
        <IspWaveCard
          profile={activeRow}
          binding={bindingOf(selected)}
          pingMs={live[selected].pingMs}
          jitterMs={live[selected].jitterMs}
          samples={samples[selected]}
          curve={waveCurve}
          mode={mode}
          onModeChange={setMode}
          zoneCursor={zoneCursor}
          nowHour={nowHour}
        />
      </div>
    </div>
  );
}
