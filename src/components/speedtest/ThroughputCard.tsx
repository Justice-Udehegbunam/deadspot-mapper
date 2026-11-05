"use client";

/* ------------------------------------------------------------------ */
/*  ThroughputCard — first white card: Download/Mbps + Upload/Mbps     */
/*  columns, each with its own live sparkline over 4 grid lines.       */
/* ------------------------------------------------------------------ */

import { Sparkline } from "./Sparkline";

export interface ThroughputCardProps {
  download: string;
  upload: string;
  downloadSamples: number[];
  uploadSamples: number[];
}

export function ThroughputCard({
  download,
  upload,
  downloadSamples,
  uploadSamples,
}: ThroughputCardProps) {
  return (
    <div className="bg-[#f7f9f8] rounded-[22px] p-5 mb-3.5 shadow-[0_2px_10px_rgba(0,0,0,0.02)]">
      <div className="grid grid-cols-2 gap-6">
        {/* Download */}
        <div className="min-w-0">
          <div className="text-[13px] text-[#787f7b] font-normal">Download/Mbps</div>
          <div className="text-[20px] font-bold text-[#1e2220] mt-1 mb-2 tracking-widest">
            {download}
          </div>
          <Sparkline samples={downloadSamples} gradientId="sparkAreaGrad" />
        </div>

        {/* Upload */}
        <div className="min-w-0">
          <div className="text-[13px] text-[#787f7b] font-normal">Upload/Mbps</div>
          <div className="text-[20px] font-bold text-[#1e2220] mt-1 mb-2 tracking-widest">
            {upload}
          </div>
          <Sparkline samples={uploadSamples} gradientId="sparkAreaGradUp" />
        </div>
      </div>
    </div>
  );
}
