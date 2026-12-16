/* ------------------------------------------------------------------ */
/*  Indoor mapper — shared domain types & tuning constants             */
/*                                                                     */
/*  Coordinates are METERS in world space (y = north/up, x = east).    */
/*  The calibration origin is (0, 0). Pixel conversion happens only    */
/*  inside MappingCanvas via its dedicated world→screen transform.     */
/* ------------------------------------------------------------------ */

export type Point2D = { x: number; y: number };

/** Where movement comes from. Simulation is always clearly labelled. */
export type ScanSource = "simulated" | "sensors";

/** A single measurement is real (probed) or simulated (dev/preview). */
export type MeasurementSource = "real" | "simulated";

export type SignalQuality = "strong" | "moderate" | "weak";

/** Stage of the indoor flow (setup/results are light, others dark). */
export type ScanStage = "setup" | "calibration" | "scan" | "results";

/** Live scan state once the user has left the calibration screen. */
export type ScanStatus = "scanning" | "paused" | "finished";

export interface PositionEstimate {
  x: number; // meters east
  y: number; // meters north
  /** Bearing the user is facing: radians clockwise from north. null = unknown. */
  headingRad: number | null;
  /** Position uncertainty in meters (sensor drift). Simulation ≈ 0. */
  uncertaintyM: number;
  ts: number;
}

export interface MovementEvent {
  dx: number;
  dy: number;
  ts: number;
}

export interface OrientationReading {
  headingRad: number | null;
  ts: number;
}

export interface NetworkMeasurement {
  id: string;
  ts: number;
  x: number; // meters
  y: number; // meters
  /** Download throughput in Mbps (probed on real scans, generated on sim). */
  throughputMbps: number;
  latencyMs: number;
  /** Packet loss % — only when genuinely measured or explicitly simulated. */
  packetLossPct: number | null;
  /** Browsers cannot expose Wi-Fi RSSI; reserved + documented limitation. */
  wifiRssiDbm: null;
  source: MeasurementSource;
}

export type LandmarkCategory =
  | "window"
  | "desk"
  | "door"
  | "corner"
  | "other"
  | "deadzone";

export interface Landmark {
  id: string;
  x: number; // meters
  y: number; // meters
  category: LandmarkCategory;
  /** User-supplied label. The app never names physical objects itself. */
  label: string;
  sessionId: string;
  ts: number;
}

export interface ScanSession {
  id: string;
  startedTs: number;
  finishedTs: number | null;
  source: ScanSource;
}

export interface PromptSuggestion {
  id: string; // measurement id — used for the dismissal ledger
  kind: "peak" | "weak" | "change";
  x: number;
  y: number;
  measurementId: string;
  headline: string;
  detail: string;
}

/** Throughput thresholds (Mbps) for signal-quality categories. */
export const QUALITY = { strong: 15, moderate: 5 } as const;

export const QUALITY_COLORS: Record<SignalQuality, string> = {
  strong: "#22c55e",
  moderate: "#eab308",
  weak: "#ef4444",
};

export const LANDMARK_META: Record<
  LandmarkCategory,
  { label: string; emoji: string; color: string }
> = {
  window: { label: "Window", emoji: "🪟", color: "#38bdf8" },
  desk: { label: "Desk", emoji: "💻", color: "#2dd4bf" },
  door: { label: "Door", emoji: "🚪", color: "#f59e0b" },
  corner: { label: "Corner", emoji: "📐", color: "#a78bfa" },
  other: { label: "Other", emoji: "➕", color: "#94a3b8" },
  deadzone: { label: "Dead Zone", emoji: "⚠️", color: "#ef4444" },
};

export const LANDMARK_ORDER: LandmarkCategory[] = [
  "window",
  "desk",
  "door",
  "corner",
  "other",
  "deadzone",
];

/** Half-width of the square mapping area. 30 m allows ~40 strides from
 *  the origin before the edge is reached; hitting it is surfaced in the HUD
 *  so users can walk back or re-zero instead of appearing frozen. */
export const ROOM_LIMIT_M = 30;

/** Breadcrumb/legend shared minimum for "enough data" decisions. */
export const MIN_POINTS_FOR_RESULTS = 4;
