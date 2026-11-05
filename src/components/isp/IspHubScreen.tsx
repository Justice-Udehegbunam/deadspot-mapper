"use client";

/* ------------------------------------------------------------------ */
/*  IspHubScreen — Step 3 placeholder: ISP Intelligence Hub            */
/*  (MTN / Airtel / Glo comparisons land in Step 3)                    */
/* ------------------------------------------------------------------ */

import { Building2 } from "lucide-react";

const PROVIDERS = ["MTN", "Airtel", "Glo", "9mobile"];

export function IspHubScreen() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center px-10 pb-16 text-center">
      <span className="grid place-items-center w-14 h-14 rounded-full bg-[#10b95a] text-white shadow-[0_0_24px_rgba(16,185,90,0.35)] ring-4 ring-[#10b95a]/20">
        <Building2 size={22} strokeWidth={2.1} />
      </span>
      <h1 className="mt-4 text-[19px] font-semibold tracking-tight text-[#181b19]">
        ISP Intelligence Hub
      </h1>
      <p className="mt-1.5 text-[13px] text-[#787f7b] leading-relaxed max-w-[270px]">
        MTN, Airtel and Glo coverage comparisons arrive in Step 3 — your logged dead spots will
        feed it automatically.
      </p>
      <div className="mt-4 flex items-center gap-1.5">
        {PROVIDERS.map((p) => (
          <span
            key={p}
            className="rounded-full bg-[#f7f9f8] ring-1 ring-[#e6ece7] px-2.5 py-1 text-[10.5px] font-medium text-[#787f7b]"
          >
            {p}
          </span>
        ))}
      </div>
    </div>
  );
}
