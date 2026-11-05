"use client";

import { useState } from "react";
import { MenuDrawer, type AppView } from "@/components/speedtest/MenuDrawer";
import { SpeedometerScreen } from "@/components/speedtest/SpeedometerScreen";
import { RadarScreen } from "@/components/radar/RadarScreen";
import { IspHubScreen } from "@/components/isp/IspHubScreen";

export default function Home() {
  const [view, setView] = useState<AppView>("speedometer");

  return (
    <div
      className="w-full min-h-svh mx-auto flex flex-col justify-between relative overflow-hidden sm:max-w-[420px] sm:my-6 sm:min-h-[820px] sm:rounded-[36px] shadow-sm"
      style={{
        background:
          "linear-gradient(180deg, #eaf2ec 0%, #eef2ef 47%, #ebeeec 48%, #ecefee 100%)",
      }}
    >
      {/* Hamburger + slide-over navigation drawer (shared across views) */}
      <MenuDrawer activeView={view} onSelect={setView} />

      {/* Step 1 — Live Speedometer */}
      {view === "speedometer" && <SpeedometerScreen />}

      {/* Step 2 — Gamified Sweet-Spot Radar (story + environment picker) */}
      {view === "radar" && <RadarScreen />}

      {/* Step 3 — ISP Intelligence Hub (placeholder until Step 3 build) */}
      {view === "isp" && <IspHubScreen />}
    </div>
  );
}
