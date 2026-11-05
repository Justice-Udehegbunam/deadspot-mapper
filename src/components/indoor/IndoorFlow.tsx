"use client";

/* ------------------------------------------------------------------ */
/*  IndoorFlow — Stage machine for the Indoor Environment Mapper       */
/*                                                                     */
/*  setup (light) → calibration (dark) → live scan (dark) → results    */
/*  (light). All navigation is state-based view switching; no routes.  */
/* ------------------------------------------------------------------ */

import { useIndoorScan } from "@/hooks/useIndoorScan";
import { IndoorSetup } from "./IndoorSetup";
import { SensorCalibration } from "./SensorCalibration";
import { LiveMapping } from "./LiveMapping";
import { ScanResults } from "./ScanResults";

export function IndoorFlow({ onExitToSelect }: { onExitToSelect: () => void }) {
  const scan = useIndoorScan();

  switch (scan.stage) {
    case "setup":
      return (
        <IndoorSetup
          onStart={() => scan.setStage("calibration")}
          onBack={onExitToSelect}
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
