"use client";

import { GaugeDial } from "./GaugeDial";
import { StatusHeader } from "./StatusHeader";
import { ThroughputCard } from "./ThroughputCard";
import { StatsCard } from "./StatsCard";
import { StartButton } from "./StartButton";
import { useNetworkTelemetry } from "@/hooks/useNetworkTelemetry";

export function SpeedometerScreen() {
  const {
    arcFrac,
    gaugeSpeed,
    emphFrac,
    statusText,
    ispProvider,
    ispStatus,
    ispGen,
    download,
    upload,
    latency,
    jitter,
    loss,
    dlSamples,
    ulSamples,
    startTest,
    isRunning,
  } = useNetworkTelemetry();

  return (
    <>
      {/* Radial tick gauge + needle + split numeric readout */}
      <div className="flex justify-center pt-9">
        <GaugeDial arcFrac={arcFrac} gaugeSpeed={gaugeSpeed} emphFrac={emphFrac} />
      </div>

      {/* Status copy + active provider badge */}
      <StatusHeader
        statusText={statusText}
        providerName={ispProvider}
        providerStatus={ispStatus}
        providerGen={ispGen}
      />

      {/* Measurement cards */}
      <div className="px-5">
        <ThroughputCard
          download={download}
          upload={upload}
          downloadSamples={dlSamples}
          uploadSamples={ulSamples}
        />
        <StatsCard latency={latency} jitter={jitter} loss={loss} />
      </div>

      {/* Bottom pill */}
      <StartButton running={isRunning} onClick={startTest} />
    </>
  );
}
