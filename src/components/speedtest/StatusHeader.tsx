"use client";

import type { IspStatus } from "@/hooks/useNetworkTelemetry";

export interface StatusHeaderProps {
  statusText: string;
  providerName: string;
  providerStatus: IspStatus;
  providerGen: string | null;
}
function providerDotClass(status: IspStatus): string {
  switch (status) {
    case "detected":
      return "bg-[#12b85c] shadow-[0_0_0_3px_rgba(18,184,92,0.16)]";
    case "detecting":
      return "bg-[#e0b32e] shadow-[0_0_0_3px_rgba(224,179,46,0.2)] animate-pulse";
    case "offline":
      return "bg-[#9aa39e] shadow-[0_0_0_3px_rgba(154,163,158,0.2)]";
    default:
      return "bg-[#e0b32e] shadow-[0_0_0_3px_rgba(224,179,46,0.2)]";
  }
}

export function StatusHeader({
  statusText,
  providerName,
  providerStatus,
  providerGen,
}: StatusHeaderProps) {
  const ispBadgeText =
    providerStatus === "detected" && providerGen
      ? `${providerName} (${providerGen})`
      : providerName;

  return (
    <div className="text-center px-8 mt-4">
      <p className="text-[19px] font-semibold tracking-tight text-[#181b19]">
        {statusText}
      </p>

      {/* Active Nigerian network provider badge (carries the connection info) */}
      <div className="flex justify-center mt-2.5 mb-6">
        <span className="inline-flex items-center gap-2 rounded-full border border-[#e2e8e3] bg-white/70 px-3.5 py-1.5 shadow-[0_1px_4px_rgba(0,0,0,0.03)] text-[12.5px] font-medium text-[#3f4642]">
          <span
            aria-hidden
            className={`h-2 w-2 rounded-full shrink-0 ${providerDotClass(providerStatus)}`}
          />
          <span>Provider: {ispBadgeText}</span>
        </span>
      </div>
    </div>
  );
}
