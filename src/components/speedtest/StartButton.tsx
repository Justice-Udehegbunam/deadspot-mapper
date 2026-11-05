"use client";

/* ------------------------------------------------------------------ */
/*  StartButton — the muted gray pill at the bottom of the screen.     */
/* ------------------------------------------------------------------ */

export interface StartButtonProps {
  running: boolean;
  onClick: () => void;
}

export function StartButton({ running, onClick }: StartButtonProps) {
  return (
    <div className="pb-7">
      <button
        onClick={onClick}
        disabled={running}
        className="w-[88%] mx-auto block py-3.5 rounded-full bg-[#d8dbd9] hover:bg-[#cdd1ce] active:scale-[0.99] transition text-[#1e2220] font-semibold text-[15px] text-center"
      >
        {running ? "Testing in progress…" : "Start speed test"}
      </button>
    </div>
  );
}
