"use client";

/* ------------------------------------------------------------------ */
/*  RadarScreen — Step 2 shell: story (2A) ⇄ environment picker (2B)   */
/* ------------------------------------------------------------------ */

import { useState } from "react";
import { RadarOnboarding } from "./RadarOnboarding";
import { EnvironmentSelector, type RadarMode } from "./EnvironmentSelector";
import { IndoorFlow } from "@/components/indoor/IndoorFlow";

export function RadarScreen() {
  const [screen, setScreen] = useState<"story" | "select">("story");
  const [mode, setMode] = useState<RadarMode | null>(null);

  // Selecting "Scan Indoor Environment" enters the indoor mapper flow
  // directly (state-based view switching — no new routes).
  if (mode === "indoor") {
    return <IndoorFlow onExitToSelect={() => setMode(null)} />;
  }

  return screen === "story" ? (
    <RadarOnboarding onStarted={() => setScreen("select")} />
  ) : (
    <EnvironmentSelector
      selected={mode}
      onSelect={setMode}
      onBack={() => setScreen("story")}
    />
  );
}
