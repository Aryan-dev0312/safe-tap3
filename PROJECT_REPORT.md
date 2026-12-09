# SafeTap v3.0 — College Mini-Project Report & Viva Guide

## 1. Problem Statement
During personal emergencies (assault, medical distress, road accidents, or unsafe late-night commutes), victims often struggle to unlock their phones, dial multiple contacts, and explain their exact location under panic. Existing basic SOS mockups suffer from three critical limitations:
1. Static/mocked emergency numbers and hardcoded map locations.
2. No protection against an attacker forcing the victim to cancel the alert.
3. No real-time visibility for guardians or campus security responders.

## 2. Proposed Solution
**SafeTap v3.0** solves these gaps with a resilient Progressive Web App paired with a real-time Node.js Emergency Gateway:
- **Multi-trigger Activation:** 2-second Hold SOS, Accelerometer Shake-to-SOS, and an automated **Walk With Me** dead-man's check-in timer.
- **Coercion-Resistant Cancellation:** Distinguishes between a normal **Safe PIN** and a silent **Duress PIN**.
- **Real-Time Telemetry:** Broadcasts GPS breadcrumbs over REST + Server-Sent Events (SSE) to a live Guardian Command Center.
- **Offline-First Resilience:** Service Worker caching, synthesized Web Audio siren/ringtone, and native `sms:` URI fallback if data connectivity drops.

## 3. System Architecture

```mermaid
flowchart LR
    U["Mobile PWA Client\n(Hold SOS / Shake / Walk Timer)"] -->|"POST /api/sos & /api/sos/location"| S["Node.js Emergency Gateway\n(server.js)"]
    U -->|"Overpass API Query"| O["OpenStreetMap\n(Nearby Police, Hospitals, Fire)"]
    S -->|"Persist JSON"| D[("data/incidents.json")]
    S -->|"Twilio REST API / Demo Gateway"| G["SMS Dispatch Receipts"]
    S -->|"SSE /api/stream"| C["Guardian Command Center\n(Live Map, Audio Vault, Audit Log)"]
```

## 4. API Endpoints
- `GET /api/health` — Returns gateway status, uptime, SMS mode (`demo-gateway` or `twilio-live`), and incident counts.
- `POST /api/sos` — Creates an incident (`INC-XXXXXX`), transmits Medical ID & GPS coordinates, dispatches SMS batch, and broadcasts `sos_triggered`.
- `POST /api/sos/location` — Appends live GPS breadcrumbs to the active incident and broadcasts `location_update`.
- `POST /api/safe` — Resolves an active incident (`SAFE`) with exact calculated duration, or escalates silent coercion (`DURESS`) if Duress PIN was used.
- `GET /api/incidents` / `DELETE /api/incidents` — Retrieves or clears persisted audit history.
- `GET /api/stream` — Server-Sent Events (SSE) real-time feed for the Command Center.

## 5. Likely Viva Questions & Answers

**Q1: How does SafeTap work if the user has no internet connection?**  
A: The PWA Service Worker (`sw.js`) caches core UI assets offline, `audio.js` synthesizes the siren and fake-call ringtone locally via Web Audio API, and if `/api/sos` fails, the client falls back to local logging and native `sms:` dispatch.

**Q2: What is a Duress PIN and why is it important?**  
A: If an attacker forces the victim to tap "I'm Safe Now", entering the Safety PIN is required. If the victim enters their separate Duress PIN, the mobile UI appears to return cleanly to the Home screen, while the backend silently marks the incident as `DURESS` and continues alerting guardians.

**Q3: Why did you choose Server-Sent Events (SSE) and native Node.js `http`?**  
A: Emergency telemetry from server to Guardian Dashboard is unidirectional real-time streaming, which SSE handles natively over HTTP with automatic reconnection and zero external WebSocket library overhead—making the project 100% portable across college lab machines.

**Q4: How are nearby emergency services calculated?**  
A: `map.js` queries OpenStreetMap's Overpass API around the user's live coordinates and computes exact great-circle distance using the Haversine formula, along with estimated travel time.
