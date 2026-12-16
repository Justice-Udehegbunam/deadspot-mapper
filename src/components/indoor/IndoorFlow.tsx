"use client";

/* ------------------------------------------------------------------ */
/*  IndoorFlow — Stage machine for the Indoor Environment Mapper       */
/*                                                                     */
/*  setup (light) → calibration (dark) → live scan (dark) → results    */
/*  (light). All navigation is state-based view switching; no routes.  */
/* ------------------------------------------------------------------ */

import { useState } from "react";
import { useIndoorScan } from "@/hooks/useIndoorScan";
import { loadSavedIndoorMaps, type SavedIndoorMap } from "@/lib/indoor/savedMaps";
import { IndoorSetup } from "./IndoorSetup";
import { SensorCalibration } from "./SensorCalibration";
import { LiveMapping } from "./LiveMapping";
import { ScanResults } from "./ScanResults";

export function IndoorFlow({ onExitToSelect }: { onExitToSelect: () => void }) {
  const scan = useIndoorScan();
  /** Non-null while reviewing a saved snapshot opened from the setup drawer. */
  const [review, setReview] = useState<SavedIndoorMap | null>(null);

  if (review) {
    return (
      <ScanResults
        session={{ id: review.id, source: review.source }}
        measurements={review.measurements}
        landmarks={review.landmarks}
        trail={review.trail ?? []}
        onBackToMap={() => {}}
        onNewScan={() => {}}
        onSave={() => false}
        review
        onBackToSetup={() => setReview(null)}
      />
    );
  }

  switch (scan.stage) {
    case "setup":
      return (
        <IndoorSetup
          onStart={() => scan.setStage("calibration")}
          onBack={onExitToSelect}
          onOpenSaved={(id) => {
            const saved = loadSavedIndoorMaps().find((m) => m.id === id);
            if (saved) setReview(saved);
          }}
        />
      );
    case "calibration":
      return (
        <SensorCalibration
          sensors={scan.sensors}
          onContinue={(src) => scan.startScan(src)}
          onBack={() => scan.setStage("setup")}
        />
      );
    case "scan":
      return <LiveMapping scan={scan} />;
    case "results":
      return (
        <ScanResults
          session={scan.session}
          measurements={scan.measurements}
          landmarks={scan.landmarks}
          trail={scan.trail}
          onBackToMap={scan.returnToMap}
          onNewScan={scan.startNewScan}
          onSave={scan.saveMap}
        />
      );
  }
}
