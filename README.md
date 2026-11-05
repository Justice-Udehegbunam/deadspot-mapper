# Deadspot Mapper

A mobile-first web suite for honestly measuring Nigerian mobile networks and mapping indoor signal dead spots — built for SIWES.

The problem it starts from: speed-test tools happily show numbers, but the numbers rarely say *what was measured, where it measured, or whether it measured at all*. Deadspot Mapper is built around the opposite discipline — **every displayed value is traceable to bytes that physically traveled the user's network**.

## Screens & flows

- **Speedometer** — latency / jitter / packet loss, download, upload, ISP detection, dead-spot logging
- **ISP Hub** — live carrier/ISP identity (verified ASN lookup, no guessing)
- **Outdoor radar & Indoor mapping** — 4-stage flow (setup → sensor calibration → live walk-mapping radar → results floorplan) that traces dead spots within a room using motion sensors and a bearing-corrected dead-reckoning model

## Measurement design (the honest part)

- **Real path or nothing.** Every stage measures against a public internet measurement point (Cloudflare's edge) over the user's actual ISP path. If the edge is unreachable, the app retries once visibly, then shows **no number** (`--`) with a plain-language reason — loopback figures are never substituted.
- **Cumulative accounting.** Final throughput is `bytes confirmed ÷ time the confirmations took` — immune to bursty-ack sampling artifacts and post-window drain inflation.
- **Ookla-style aggregates.** Download uses 4 parallel streams; upload uses concurrent 1 MB uploads. A leaner single sequential probe is used as the one retry shape on struggling radios.
- **Data-plan friendly.** Byte caps (60 MB down / 15 MB up) and bounded windows.
- **Traceable per post.** Upload delivery is counted only when the edge confirms receipt (Cloudflare's own `server-timing` agrees byte-for-byte).
- **Honest ISP identity.** Nigerian ISPs are resolved from a hand-verified ASN dictionary (MTN, Airtel, Glo, 9mobile, Swift, Spectranet, ipNX, Starlink, Tizeti, Smile, FiberOne, Layer3, VDT, Medallion, Cobranet, MainOne, SimbaNET, inq.). Unknown ASNs render as `ASN nnn — org` — never a guessed carrier name.
- **Labelled simulation.** The indoor mapper flags simulated data with a SIM badge whenever the simulator runs; sensors are requested only on explicit user action.

## Tech

Next.js (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Cloudflare speed endpoints · Node-based carrier lookup route

## Running it

```bash
npm install
npm run dev:https   # HTTPS dev server on port 3000 (required for motion sensors on phones)
```

HTTPS uses a self-signed pair in `certificates/` (gitignored). Browsers will show a one-time certificate warning — the sensors (DeviceMotion/DeviceOrientation) only work in a secure context. Plain `HTTP` on port 3000 is not served; don't run `npm run dev` alongside `dev:https` (Next allows one dev server per project directory).

## Project structure

```
src/
  lib/
    speedTest.ts       # measurement engine (stages A/B/C)
    sparkline.ts       # sparkline sampling
    indoor/            # indoor domain: types, sensors, signal, simulator, probe
  hooks/
    useNetworkTelemetry.ts   # speedometer state machine + carrier detection
    useIndoorScan.ts         # indoor flow state machine
  components/
    speedtest/         # gauge, cards, status, drawer
    indoor/            # setup, calibration, live radar, results
    radar/, isp/       # outdoor flow, ISP hub
  app/api/
    probe/             # health/probe endpoint
    telemetry/carrier/ # server-side ASN → ISP resolution
```

## Status

Active development. The speed-test engine has been field-validated against Ookla and Fast.com on Nigerian mobile lines (MTN) with back-to-back parity runs.
