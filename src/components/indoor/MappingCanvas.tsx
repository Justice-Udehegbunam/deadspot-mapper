"use client";

/* ------------------------------------------------------------------ */
/*  MappingCanvas — the spatial radar grid                             */
/*                                                                     */
/*  Pure renderer over scan state (dark radar theme by default, light  */
/*  floorplan variant for results). World coordinates are meters; all  */
/*  conversion happens through the dedicated toScreen()/fromScreen()   */
/*  transform recomputed on resize, so recorded coordinates never       */
/*  drift when the canvas changes size.                                */
/* ------------------------------------------------------------------ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import {
  LANDMARK_META,
  type Landmark,
  type NetworkMeasurement,
  type Point2D,
  type PositionEstimate,
} from "@/lib/indoor/types";
import { boundsOf, qualityOf, QUALITY_COLORS } from "@/lib/indoor/signal";
import { compassPoint } from "@/lib/indoor/sensors";

export interface MappingCanvasProps {
  position: PositionEstimate;
  trail: Point2D[];
  measurements: NetworkMeasurement[];
  landmarks: Landmark[];
  showHeatmap?: boolean;
  interactive?: boolean;
  paused?: boolean;
  /** dark = live radar, light = results floorplan */
  theme?: "dark" | "light";
  /** Fired on click/drag/arrow-key with WORLD coordinates (meters). */
  onTarget?: (p: Point2D) => void;
  /** Fired when a landmark pin is clicked (edit mode). */
  onLandmarkClick?: (l: Landmark) => void;
  /** Visual target marker for tap-to-walk. */
  target?: Point2D | null;
  className?: string;
}

const THEME = {
  dark: {
    bg: "#0d141c",
    grid: "#1e293b",
    axis: "#243244",
    trail: "#33475e",
    chip: "#0f172ad9",
    chipText: "#e2e8f0",
    posRing: "#0d141c",
    label: "#7c8b9d",
  },
  light: {
    bg: "#eef3ef",
    grid: "#dfe7e2",
    axis: "#cdd9d0",
    trail: "#9fb2a6",
    chip: "#ffffffec",
    chipText: "#1f2937",
    posRing: "#ffffff",
    label: "#5b665f",
  },
} as const;

export function MappingCanvas({
  position,
  trail,
  measurements,
  landmarks,
  showHeatmap = false,
  interactive = false,
  paused = false,
  theme = "dark",
  onTarget,
  onLandmarkClick,
  target = null,
  className = "",
}: MappingCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const dragRef = useRef(false);
  const t = THEME[theme];

  /* ---- responsive size (ResizeObserver, cleaned up) ---- */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---- world→screen transform (dedicated, resize-safe) ---- */
  const pad = 18;
  const allPoints = useMemo(() => {
    const pts: Point2D[] = [
      ...trail,
      ...measurements.map((m) => ({ x: m.x, y: m.y })),
      ...landmarks.map((l) => ({ x: l.x, y: l.y })),
      { x: position.x, y: position.y },
    ];
    return pts;
  }, [trail, measurements, landmarks, position.x, position.y]);

  const bounds = useMemo(() => boundsOf(allPoints), [allPoints]);

  const transform = useMemo(() => {
    if (size.w < 10 || size.h < 10) return null;
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    const scale = Math.min((size.w - pad * 2) / spanX, (size.h - pad * 2) / spanY);
    const toScreen = (p: Point2D) => ({
      x: (size.w / 2) + (p.x - (bounds.minX + bounds.maxX) / 2) * scale,
      y: (size.h / 2) - (p.y - (bounds.minY + bounds.maxY) / 2) * scale, // north = up
    });
    const fromScreen = (sx: number, sy: number): Point2D => ({
      x: (bounds.minX + bounds.maxX) / 2 + (sx - size.w / 2) / scale,
      y: (bounds.minY + bounds.maxY) / 2 - (sy - size.h / 2) / scale,
    });
    return { scale, toScreen, fromScreen };
  }, [size.w, size.h, bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, pad]);

  const gridStep = useMemo(() => {
    if (!transform) return 1;
    return transform.scale * 1 < 15 ? 2 : 1; // meters per grid line
  }, [transform]);

  /* ---- pointer + keyboard interaction ---- */
  const emitTarget = useCallback(
    (clientX: number, clientY: number) => {
      if (!interactive || !transform || !wrapRef.current) return;
      const rect = wrapRef.current.getBoundingClientRect();
      const world = transform.fromScreen(clientX - rect.left, clientY - rect.top);
      onTarget?.({
        x: Math.max(-15, Math.min(15, world.x)),
        y: Math.max(-15, Math.min(15, world.y)),
      });
    },
    [interactive, transform, onTarget]
  );

  const onPointerDown = (e: ReactPointerEvent) => {
    if (!interactive) return;
    dragRef.current = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    emitTarget(e.clientX, e.clientY);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (dragRef.current) emitTarget(e.clientX, e.clientY);
  };
  const onPointerUp = () => { dragRef.current = false; };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (!interactive || !onTarget) return;
    const step = 0.6;
    const dirs: Record<string, Point2D> = {
      ArrowUp: { x: 0, y: step },
      ArrowDown: { x: 0, y: -step },
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
    };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    onTarget({ x: position.x + d.x, y: position.y + d.y });
  };

  /* ---- landmark label layout (avoid overlapping labels) ---- */
  const landmarkLayout = useMemo(() => {
    if (!transform) return [];
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    return landmarks.map((l) => {
      const s = transform.toScreen(l);
      const w = Math.max(30, l.label.length * 5.8 + 14);
      const h = 16;
      const candidates = [
        { x: s.x - w / 2, y: s.y - 34 },          // above pin
        { x: s.x - w / 2, y: s.y + 12 },          // below pin
        { x: s.x + 12, y: s.y - 8 },              // right of pin
      ];
      let chosen = candidates[0];
      for (const c of candidates) {
        const clash = placed.some(
          (r) => c.x < r.x + r.w + 4 && c.x + w + 4 > r.x && c.y < r.y + r.h + 4 && c.y + h + 4 > r.y
        );
        if (!clash) { chosen = c; break; }
      }
      placed.push({ ...chosen, w, h });
      return { landmark: l, screen: s, box: chosen, w, h };
    });
  }, [landmarks, transform]);

  const pos = transform?.toScreen(position) ?? { x: -100, y: -100 };
  const targetS = target && transform ? transform.toScreen(target) : null;
  const originS = transform?.toScreen({ x: 0, y: 0 }) ?? null;
  const headingDeg = position.headingRad != null ? (position.headingRad * 180) / Math.PI : null;

  return (
    <div
      ref={wrapRef}
      className={`absolute inset-0 overflow-hidden ${className}`}
      style={{ background: t.bg }}
    >
      {transform && (
        <svg
          viewBox={`0 0 ${size.w} ${size.h}`}
          className="absolute inset-0 w-full h-full touch-none select-none"
          role="img"
          aria-label="Indoor signal mapping grid. Arrow keys move the scan target."
          tabIndex={interactive ? 0 : -1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
          style={{ outline: "none" }}
        >
          {/* ---- coordinate grid ---- */}
          {(() => {
            const lines: ReactNode[] = [];
            const startX = Math.ceil(bounds.minX / gridStep) * gridStep;
            const endX = Math.floor(bounds.maxX / gridStep) * gridStep;
            const startY = Math.ceil(bounds.minY / gridStep) * gridStep;
            const endY = Math.floor(bounds.maxY / gridStep) * gridStep;
            for (let gx = startX; gx <= endX; gx += gridStep) {
              const s = transform.toScreen({ x: gx, y: 0 });
              const axis = Math.abs(gx) < 1e-9;
              lines.push(
                <line key={`vx${gx}`} x1={s.x} y1={0} x2={s.x} y2={size.h}
                  stroke={axis ? t.axis : t.grid} strokeWidth={axis ? 1.5 : 1} />
              );
            }
            for (let gy = startY; gy <= endY; gy += gridStep) {
              const s = transform.toScreen({ x: 0, y: gy });
              const axis = Math.abs(gy) < 1e-9;
              lines.push(
                <line key={`hz${gy}`} x1={0} y1={s.y} x2={size.w} y2={s.y}
                  stroke={axis ? t.axis : t.grid} strokeWidth={axis ? 1.5 : 1} />
              );
            }
            return <g pointerEvents="none">{lines}</g>;
          })()}

          {/* ---- origin label ---- */}
          {originS && (
            <text x={originS.x + 6} y={originS.y - 6} fontSize={10} fill={t.label} pointerEvents="none">
              (0, 0)
            </text>
          )}

          {/* ---- heatmap blobs (explicitly coarse — one blob per point) ---- */}
          {showHeatmap &&
            measurements.map((m) => {
              const s = transform.toScreen(m);
              const c = QUALITY_COLORS[qualityOf(m.throughputMbps)];
              return (
                <g key={`hm-${m.id}`} pointerEvents="none">
                  <circle cx={s.x} cy={s.y} r={transform.scale * 2.2} fill={c} opacity={0.14} />
                  <circle cx={s.x} cy={s.y} r={transform.scale * 1.2} fill={c} opacity={0.16} />
                </g>
              );
            })}

          {/* ---- trail (dashed breadcrumb line) ---- */}
          {trail.length > 1 && (
            <polyline
              points={trail.map((p) => { const s = transform.toScreen(p); return `${s.x},${s.y}`; }).join(" ")}
              fill="none"
              stroke={t.trail}
              strokeWidth={2}
              strokeDasharray="5 4"
              pointerEvents="none"
            />
          )}

          {/* ---- measurement breadcrumbs (glow + dot, colored by quality) ---- */}
          {measurements.map((m) => {
            const s = transform.toScreen(m);
            const c = QUALITY_COLORS[qualityOf(m.throughputMbps)];
            return (
              <g key={m.id} pointerEvents="none">
                <circle cx={s.x} cy={s.y} r={10} fill={c} opacity={0.22} />
                <circle cx={s.x} cy={s.y} r={4.5} fill={c} stroke={theme === "dark" ? "#0d141c" : "#ffffff"} strokeWidth={1.5}>
                  <title>{`${m.throughputMbps.toFixed(1)} Mbps · ${Math.round(m.latencyMs)} ms · (${m.x.toFixed(1)}, ${m.y.toFixed(1)}) m · ${m.source}`}</title>
                </circle>
              </g>
            );
          })}

          {/* ---- tap target marker ---- */}
          {targetS && (
            <g pointerEvents="none">
              <circle cx={targetS.x} cy={targetS.y} r={9} fill="none" stroke="#22c55e" strokeWidth={1.5} strokeDasharray="3 3" opacity={0.8} />
            </g>
          )}

          {/* ---- landmark pins + labels ---- */}
          {landmarkLayout.map(({ landmark: l, screen: s, box, w, h }) => {
            const meta = LANDMARK_META[l.category];
            const dead = l.category === "deadzone";
            return (
              <g key={l.id} className="cursor-pointer"
                onClick={(e) => { e.stopPropagation(); onLandmarkClick?.(l); }}
                tabIndex={-1}
              >
                <title>{`${meta.label} — ${l.label} (${l.x.toFixed(1)}, ${l.y.toFixed(1)}) m`}</title>
                {dead ? (
                  // red warning triangle
                  <path
                    d={`M ${s.x} ${s.y - 4} L ${s.x + 9} ${s.y + 10} L ${s.x - 9} ${s.y + 10} Z`}
                    fill={meta.color} stroke={theme === "dark" ? "#0d141c" : "#ffffff"} strokeWidth={1.5}
                    transform="translate(0,-12)"
                  />
                ) : (
                  // teardrop pin
                  <g transform={`translate(${s.x},${s.y})`}>
                    <path
                      d="M 0 0 C -4 -6 -8 -9 -8 -14 A 8 8 0 1 1 8 -14 C 8 -9 4 -6 0 0 Z"
                      fill={meta.color} stroke={theme === "dark" ? "#0d141c" : "#ffffff"} strokeWidth={1.5}
                    />
                    <circle cx={0} cy={-14} r={2.6} fill="#ffffff" />
                  </g>
                )}
                {/* label chip (collision-avoiding) */}
                <rect x={box.x} y={box.y} width={w} height={h} rx={8} fill={t.chip}
                  stroke={theme === "dark" ? "#26364a" : "#dfe7e2"} strokeWidth={1} />
                <text x={box.x + w / 2} y={box.y + 11.5} textAnchor="middle" fontSize={10}
                  fill={t.chipText} fontWeight={600}>
                  {l.label}
                </text>
              </g>
            );
          })}

          {/* ---- current position: soft pulse + heading cone + avatar ---- */}
          <g pointerEvents="none">
            {position.headingRad != null && (
              <path
                d={`M ${pos.x} ${pos.y} L ${pos.x + Math.sin((headingDeg! - 24) * (Math.PI / 180)) * transform.scale * 2.6} ${pos.y - Math.cos((headingDeg! - 24) * (Math.PI / 180)) * transform.scale * 2.6} L ${pos.x + Math.sin((headingDeg! + 24) * (Math.PI / 180)) * transform.scale * 2.6} ${pos.y - Math.cos((headingDeg! + 24) * (Math.PI / 180)) * transform.scale * 2.6} Z`}
                fill="#22c55e"
                opacity={0.12}
              />
            )}
            {/* crosshair */}
            <line x1={pos.x - 14} y1={pos.y} x2={pos.x - 10} y2={pos.y} stroke={t.axis} strokeWidth={1.5} />
            <line x1={pos.x + 10} y1={pos.y} x2={pos.x + 14} y2={pos.y} stroke={t.axis} strokeWidth={1.5} />
            <line x1={pos.x} y1={pos.y - 14} x2={pos.x} y2={pos.y - 10} stroke={t.axis} strokeWidth={1.5} />
            <line x1={pos.x} y1={pos.y + 10} x2={pos.x} y2={pos.y + 14} stroke={t.axis} strokeWidth={1.5} />
            {/* soft halo + animated scan pulse (np-ring from globals) */}
            <circle cx={pos.x} cy={pos.y} r={16} fill="#22c55e" opacity={0.16} />
            <circle
              cx={pos.x} cy={pos.y} r={22} fill="none" stroke="#22c55e" strokeWidth={2}
              opacity={0.55}
              className={paused ? "" : "animate-[np-ring_2.6s_ease-out_infinite]"}
              style={{ transformBox: "fill-box", transformOrigin: "center" }}
            />
            {/* avatar dot */}
            <circle cx={pos.x} cy={pos.y} r={6.5} fill="#4ade80" stroke={t.posRing} strokeWidth={2.5} />
          </g>

          {/* ---- north-up orientation cues on the radar edges ---- */}
          <g pointerEvents="none" fontSize={8} fontWeight={700} fill={t.label} opacity={0.75}>
            <text x={size.w / 2} y={12} textAnchor="middle">N ↑</text>
            <text x={size.w - 8} y={size.h / 2 + 3} textAnchor="end">E</text>
            <text x={8} y={size.h / 2 + 3} textAnchor="start">W</text>
            <text x={size.w / 2} y={size.h - 8} textAnchor="middle">S</text>
          </g>

          {/* ---- heading compass badge (top-right) ---- */}
          <g transform={`translate(${size.w - 34}, 34)`} pointerEvents="none">
            <circle r={16} fill={t.chip} stroke={theme === "dark" ? "#26364a" : "#dfe7e2"} strokeWidth={1} />
            {headingDeg != null && (
              <g transform={`rotate(${headingDeg})`}>
                <path d="M 0 -9 L 4 5 L 0 2.5 L -4 5 Z" fill="#22c55e" />
              </g>
            )}
            {/* fixed cardinal ring — the arrow rotates inside it */}
            <text textAnchor="middle" y={-21} fontSize={6.5} fill={t.label}>N</text>
            <text textAnchor="middle" x={21} y={2.3} fontSize={6.5} fill={t.label}>E</text>
            <text textAnchor="middle" y={27} fontSize={6.5} fill={t.label}>S</text>
            <text textAnchor="middle" x={-21} y={2.3} fontSize={6.5} fill={t.label}>W</text>
          </g>
          {headingDeg != null && (
            <text
              x={size.w - 34}
              y={68}
              textAnchor="middle"
              fontSize={8}
              fontWeight={700}
              fill={t.label}
              pointerEvents="none"
            >
              N-up · {headingDeg}° {compassPoint(headingDeg)}
            </text>
          )}
        </svg>
      )}

      {!transform && (
        <div className="absolute inset-0 grid place-items-center text-[12px]" style={{ color: t.label }}>
          Preparing grid…
        </div>
      )}

      {interactive && (
        <span className="sr-only">
          Interactive map: click, drag, or use arrow keys to move the scan target.
        </span>
      )}
    </div>
  );
}
