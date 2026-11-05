"use client";

/* ------------------------------------------------------------------ */
/*  SensorCalibration — Stage 2: sensor calibration (dark radar theme) */
/*                                                                     */
/*  Statuses are HONEST: "Ready" only when the corresponding browser   */
/*  API is genuinely present, "Simulated" when a scan will fall back   */
/*  to the clearly-labelled simulator, "Unavailable" when absent.      */
/*  iOS motion/orientation permission is requested on user action      */
/*  (the Continue press), never silently on mount.                     */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import { ArrowRight, Check, ChevronLeft, Smartphone, X, AlertTriangle } from "lucide-react";
import { requestSensorPermission, type SensorAvailability } from "@/lib/indoor/sensors";
import { SensorTracker } from "@/lib/indoor/sensors";

type RowStatus = "ready" | "simulated" | "unavailable" | "blocked";

interface Row {
  key: string;
  label: string;
  status: RowStatus;
  detail: string;
}

function rowsFor(s: SensorAvailability): Row[] {
  // Secure-context gate: browsers only deliver device motion/orientation
  // events over HTTPS (or localhost). An http:// page can never use them.
  const sensorUsable = s.secureContext;
  const compass: RowStatus = s.orientation
    ? !sensorUsable
      ? "blocked"
      : s.needsIosPermission
        ? "simulated" // iOS: permission pending until the user taps Continue
        : "ready"
    : "unavailable";
  const accel: RowStatus = s.motion
    ? !sensorUsable
      ? "blocked"
      : s.needsIosPermission
        ? "simulated"
        : "ready"
    : "unavailable";
  return [
    {
      key: "compass",
      label: "Compass",
      status: compass,
      detail:
        compass === "ready"
          ? "Heading via device orientation"
          : compass === "simulated"
            ? "Grant access on Continue"
            : compass === "blocked"
              ? "Blocked on http:// — needs HTTPS"
              : "No sensor — direction shown as N/A",
    },
    {
      key: "accelerometer",
      label: "Accelerometer",
      status: accel,
      detail:
        accel === "ready"
          ? "Step-counted movement tracking"
          : accel === "simulated"
            ? "Grant access on Continue"
            : accel === "blocked"
              ? "Blocked on http:// — needs HTTPS"
              : "No sensor — movement via simulation",
    },
    {
      key: "location",
      label: "Location",
      status: "ready",
      detail: "Indoor scan runs locally — GPS not required",
    },
  ];
}

const STATUS_META: Record<RowStatus, { text: string; cls: string; icon: typeof Check }> = {
  ready: { text: "Ready", cls: "text-[#4ade80]", icon: Check },
  simulated: { text: "Simulated*", cls: "text-[#fbbf24]", icon: AlertTriangle },
  unavailable: { text: "Unavailable", cls: "text-[#8fa0b3]", icon: X },
  blocked: { text: "Blocked", cls: "text-[#fbbf24]", icon: AlertTriangle },
};

export function SensorCalibration({
  sensors,
  onContinue,
  onBack,
}: {
  sensors: SensorAvailability;
  onContinue: (source: "sensors" | "simulated") => void;
  onBack: () => void;
}) {
  const [previewDeg, setPreviewDeg] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = rowsFor(sensors);

  // Live compass preview when the browser exposes orientation without a
  // permission gate (Android). iOS shows the sweeping animation instead.
  useEffect(() => {
    if (sensors.needsIosPermission || !sensors.orientation) return;
    const t = new SensorTracker();
    t.start();
    const iv = window.setInterval(() => {
      if (t.headingRad != null) setPreviewDeg((t.headingRad * 180) / Math.PI);
    }, 200);
    return () => {
      t.stop();
      window.clearInterval(iv);
    };
  }, [sensors.needsIosPermission, sensors.orientation]);

  const hasRealSensors = sensors.orientation && sensors.motion && sensors.secureContext;
  const insecure = !sensors.secureContext;

  /**
   * Capability ≠ data: desktop Chrome exposes the APIs but never fires
   * events. Briefly listen for REAL readings (1.2 s) before choosing the
   * sensor-driven path; fall back to the labelled simulator otherwise.
   */
  const probeRealSensors = (): Promise<boolean> =>
    new Promise((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        window.removeEventListener("deviceorientation", onO);
        window.removeEventListener("devicemotion", onM);
        window.clearTimeout(timer);
        resolve(ok);
      };
      const onO = (e: DeviceOrientationEvent) => {
        const wk = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
        if (e.alpha != null || wk.webkitCompassHeading != null) finish(true);
      };
      const onM = (e: DeviceMotionEvent) => {
        const a = e.accelerationIncludingGravity;
        if (a && a.x != null) finish(true);
      };
      const timer = window.setTimeout(() => finish(false), 1200);
      window.addEventListener("deviceorientation", onO);
      window.addEventListener("devicemotion", onM);
    });

  const handleContinue = async () => {
    setBusy(true);
    try {
      // Insecure origins never receive device events — don't burn 1.2 s probing.
      if (!sensors.secureContext) {
        onContinue("simulated");
        return;
      }
      if (sensors.needsIosPermission) {
        const res = await requestSensorPermission();
        onContinue(res === "granted" ? "sensors" : "simulated");
        return;
      }
      const live = await probeRealSensors();
      onContinue(live ? "sensors" : "simulated");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-gradient-to-b from-[#0d141c] to-[#111a24] text-white">
      {/* Header */}
      <div className="flex items-center justify-between px-4 pt-4">
        <button
          aria-label="Back to indoor setup"
          onClick={onBack}
          className="w-9 h-9 rounded-full bg-[#16202c] border border-[#26364a] grid place-items-center text-[#cdd8e3] hover:bg-[#1d2836] transition"
        >
          <ChevronLeft size={17} />
        </button>
        <div className="text-right pr-16">
          <p className="text-[14px] font-bold leading-tight">Sensor Calibration</p>
          <p className="text-[10.5px] text-[#8fa0b3]">Help us track your movement accurately.</p>
        </div>
      </div>

      {/* Compass radar circle */}
      <div className="grid place-items-center mt-2">
        <div className="relative w-52 h-52">
          <svg viewBox="0 0 208 208" className="w-full h-full">
            <circle cx="104" cy="104" r="100" fill="none" stroke="#1e293b" strokeWidth="1.5" />
            <circle cx="104" cy="104" r="76" fill="none" stroke="#1a2531" strokeWidth="1" />
            <circle cx="104" cy="104" r="52" fill="none" stroke="#1a2531" strokeWidth="1" />
            {Array.from({ length: 24 }).map((_, i) => {
              const a = (i * 15 * Math.PI) / 180;
              const major = i % 6 === 0;
              return (
                <line
                  key={i}
                  x1={104 + Math.sin(a) * (major ? 88 : 93)}
                  y1={104 - Math.cos(a) * (major ? 88 : 93)}
                  x2={104 + Math.sin(a) * 100}
                  y2={104 - Math.cos(a) * 100}
                  stroke={major ? "#33475e" : "#1e293b"}
                  strokeWidth={major ? 2 : 1}
                />
              );
            })}
            {/* rotating sweep / steady preview needle */}
            <g
              transform={`rotate(${previewDeg != null ? -previewDeg : 0} 104 104)`}
              className={previewDeg != null ? "" : "animate-[np-sweep_5s_linear_infinite]"}
              style={{ transformOrigin: "104px 104px" }}
            >
              <path d="M 104 104 L 104 14 A 90 90 0 0 1 148 24 Z" fill="url(#calibSweep)" opacity={0.5} />
              <path d="M 104 104 L 104 14" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <defs>
              <linearGradient id="calibSweep" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#22c55e" stopOpacity="0" />
                <stop offset="100%" stopColor="#22c55e" stopOpacity="0.55" />
              </linearGradient>
            </defs>
            {/* glowing center dot */}
            <circle cx="104" cy="104" r="7" fill="#22c55e" opacity="0.35" />
            <circle cx="104" cy="104" r="3.5" fill="#4ade80" />
          </svg>
          {/* N/E/S/W labels (north = up) */}
          {[
            ["N", "10px", "50%", "translateX(-50%)"],
            ["E", "50%", "calc(100% - 12px)", "translateY(-50%)"],
            ["S", "calc(100% - 18px)", "50%", "translateX(-50%)"],
            ["W", "50%", "10px", "translateY(-50%)"],
          ].map(([ch, top, left, transform]) => (
            <span
              key={ch}
              className="absolute text-[11px] font-bold text-[#7c8b9d]"
              style={{ top, left, transform }}
            >
              {ch}
            </span>
          ))}
        </div>
        <p className="mt-1 text-[10.5px] text-[#8fa0b3]">
          {previewDeg != null
            ? `Live heading: ${Math.round(previewDeg)}°`
            : hasRealSensors
              ? "Compass preview starts on Continue"
              : "Preview sweep — device compass not available on this device"}
        </p>
      </div>

      {/* Honest insecure-context warning: sensors never fire on http:// */}
      {insecure && (
        <div className="mx-4 mt-3 rounded-xl bg-[#f59e0b]/10 border border-[#f59e0b]/40 px-3.5 py-2.5">
          <p className="flex items-center gap-2 text-[11.5px] font-bold text-[#fbbf24]">
            <AlertTriangle size={13} />
            Sensors need a secure (HTTPS) connection
          </p>
          <p className="mt-1 text-[10px] leading-relaxed text-[#c8a35a]">
            This page is opened over plain http://{typeof window !== "undefined" ? window.location.hostname : ""}, so
            the browser blocks compass and motion data. The scan below will be the clearly-labelled
            simulated walk. Open the app via its HTTPS address to map with real sensors.
          </p>
        </div>
      )}

      {/* Sensor checklist */}
      <div className="px-4 mt-2">
        {rows.map((r) => {
          const meta = STATUS_META[r.status];
          const Icon = meta.icon;
          return (
            <div
              key={r.key}
              className="bg-[#16202c] rounded-xl p-3.5 mb-2.5 flex items-center justify-between border border-[#1e2c3c]"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`grid place-items-center w-8 h-8 rounded-lg ${meta.cls === "text-[#4ade80]" ? "bg-[#22c55e]/12" : "bg-[#f59e0b]/12"}`}
                >
                  <Smartphone size={14} className="text-[#8fa0b3]" />
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-white">{r.label}</p>
                  <p className="text-[10px] text-[#8fa0b3]">{r.detail}</p>
                </div>
              </div>
              <span className={`flex items-center gap-1 text-[11px] font-semibold ${meta.cls}`}>
                <Icon size={13} />
                {meta.text}
              </span>
            </div>
          );
        })}
        <p className="px-1 text-[9.5px] leading-relaxed text-[#5d6f82]">
          * Devices without motion sensors (most laptops) run a clearly-labelled simulated walk so
          you can explore the mapper. Simulated samples are marked and never counted as real
          measurements.
        </p>
      </div>

      {/* CTA */}
      <div className="mt-auto px-4 pb-6">
        <button
          onClick={handleContinue}
          disabled={busy}
          className="w-full flex items-center justify-center gap-2 rounded-full bg-[#bef264] text-[#14210f] text-[14px] font-bold py-3.5 shadow-[0_0_20px_rgba(190,242,100,0.25)] hover:brightness-105 active:scale-[0.99] transition disabled:opacity-60"
        >
          {busy ? "Requesting access…" : "Continue"}
          {!busy && <ArrowRight size={16} strokeWidth={2.4} />}
        </button>
        {!hasRealSensors && (
          <button
            onClick={() => onContinue("simulated")}
            className="mt-2 w-full text-center text-[11.5px] font-semibold text-[#8fa0b3] hover:text-white transition"
          >
            Continue with simulated walk (labelled)
          </button>
        )}
      </div>
    </div>
  );
}
