/**
 * Server-side ISP (carrier) lookup used by the Live Speedometer.
 *
 *  GET /api/telemetry/carrier → { asn, org, source }
 *
 * Why server-side first: client-side IP-lookups are blocked by Brave
 * Shields / uBlock / AdGuard and rate-limited (ipapi.co returns 429).
 * Running the lookup here bypasses both, and since the dev server sits
 * on the user's own network the egress IP is the same household link.
 *
 * Order:
 *   1. Cloudflare trace  (fast, CORS-free server-to-server, no quota)
 *   2. ipapi.co          (only if the trace could not resolve an ASN)
 *
 * Always answers 200 with neutral nulls on failure so the client can
 * fall back to its own probes instead of erroring.
 */

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export interface CarrierLookup {
  asn: number | null;
  org: string | null;
  source: "cloudflare" | "ipapi" | "none";
}

/** Parse a Cloudflare trace: strict `key=value` per line, first `=` splits. */
export function parseCloudflareTrace(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.trim()) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue; // no `=` or empty key — skip, no substring guessing
    fields[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return fields;
}

/** ASN is definitive — pull the digits out of forms like "AS36923". */
export function extractAsn(value: string | undefined | null): number | null {
  if (!value) return null;
  const m = /as\s?(\d{1,10})\b/i.exec(value);
  return m ? Number.parseInt(m[1], 10) : null;
}

async function timedFetch(url: string, timeoutMs: number): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: ctrl.signal,
      headers: { "User-Agent": "deadspot-mapper-carrier/1.0" },
    });
    return res.ok ? res : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupViaCloudflare(): Promise<CarrierLookup | null> {
  const res = await timedFetch("https://speed.cloudflare.com/cdn-cgi/trace", 5000);
  if (!res) return null;
  const fields = parseCloudflareTrace(await res.text());
  const asn = extractAsn(fields.asn);
  const org = fields.asOrganization ?? null;
  if (asn == null && !org) return null;
  return { asn, org, source: "cloudflare" };
}

async function lookupViaIpapi(): Promise<CarrierLookup | null> {
  const res = await timedFetch("https://ipapi.co/json/", 5000);
  if (!res) return null;
  const data: { org?: string; asn?: string; network?: string; carrier?: string } =
    await res.json();
  const asn = extractAsn(data.asn) ?? extractAsn(data.network);
  const org = data.org ?? data.carrier ?? null;
  if (asn == null && !org) return null;
  return { asn, org, source: "ipapi" };
}

export async function GET() {
  const result =
    (await lookupViaCloudflare().catch(() => null)) ??
    (await lookupViaIpapi().catch(() => null)) ??
    { asn: null, org: null, source: "none" as const };

  return Response.json(result, { headers: NO_STORE });
}
