"use client";

/* ------------------------------------------------------------------ */
/*  StatsCard — second white card: Latency / Jitter / Packet loss      */
/*  in three columns separated by faint vertical dividers.             */
/* ------------------------------------------------------------------ */

export interface StatsCardProps {
  latency: string;
  jitter: string;
  loss: string;
}

export function StatsCard({ latency, jitter, loss }: StatsCardProps) {
  return (
    <div className="bg-[#f7f9f8] rounded-[22px] px-5 py-4 mb-6 shadow-[0_2px_10px_rgba(0,0,0,0.02)]">
      <div className="grid grid-cols-3">
        {/* Latency */}
        <div className="flex flex-col justify-between pr-4 border-r border-[#ecefee]">
          <div className="text-[13px] text-[#787f7b] leading-tight">Latency/ms</div>
          <div className="text-[18px] font-bold text-[#1e2220] mt-5 tracking-widest">
            {latency}
          </div>
        </div>

        {/* Jitter */}
        <div className="flex flex-col justify-between pl-4 pr-4 border-r border-[#ecefee]">
          <div className="text-[13px] text-[#787f7b] leading-tight">Jitter/ms</div>
          <div className="text-[18px] font-bold text-[#1e2220] mt-5 tracking-widest">
            {jitter}
          </div>
        </div>

        {/* Packet loss */}
        <div className="flex flex-col justify-between pl-4">
          <div className="text-[13px] leading-tight text-[#787f7b]">
            Packet loss/
            <br />%
          </div>
          <div className="text-[18px] font-bold text-[#1e2220] mt-5 tracking-widest">
            {loss}
          </div>
        </div>
      </div>
    </div>
  );
}
