import { NextRequest } from "next/server";

/**
 * Lightweight network probe endpoint used by the Live Speedometer.
 *
 *  GET  /api/probe?ping=1  → { ok, ts }                 (latency / jitter samples)
 *  GET  /api/probe?bytes=N → N raw bytes (max 2 MB)     (local download throughput)
 *  POST /api/probe         → { receivedBytes, ts }      (upload throughput)
 *
 * Everything is explicitly no-store so browser/proxy caches can never
 * skew the round-trip timings.
 */

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
} as const;

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB cap

function fillRandom(buf: Uint8Array) {
  // crypto.getRandomValues is capped at 65536 bytes per call.
  const CHUNK = 65536;
  for (let off = 0; off < buf.length; off += CHUNK) {
    crypto.getRandomValues(buf.subarray(off, Math.min(off + CHUNK, buf.length)));
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);

  // Latency / jitter probe — respond as fast as possible.
  if (searchParams.has("ping")) {
    return Response.json({ ok: true, ts: Date.now() }, { headers: NO_STORE });
  }

  // Download throughput probe — return a raw byte buffer.
  const requested = Number.parseInt(searchParams.get("bytes") ?? "0", 10);
  const size = Number.isFinite(requested)
    ? Math.max(1, Math.min(requested || 0, MAX_BYTES))
    : MAX_BYTES;

  const buf = new Uint8Array(size);
  fillRandom(buf);

  return new Response(buf, {
    status: 200,
    headers: {
      ...NO_STORE,
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size),
    },
  });
}

export async function POST(request: NextRequest) {
  const received = await request.arrayBuffer();
  return Response.json(
    { receivedBytes: received.byteLength, ts: Date.now() },
    { headers: NO_STORE }
  );
}
