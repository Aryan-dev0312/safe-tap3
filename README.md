# SafeTap v3.0 — Smart Personal Safety & Emergency Response System

**SafeTap** is an upgraded, full-stack Progressive Web App (PWA) and real-time **Guardian Command System** designed for personal safety, campus security, and rapid emergency response.

## Key Features (Upgraded for College Presentation)

1. **Dual-Screen Presentation Mode**
   - **Mobile App Simulator (Left):** Interactive victim-side mobile app with 2-second hold SOS, 3-second animated countdown, and shake-to-trigger detection.
   - **Live Guardian Command Center (Right):** Real-time telemetry dashboard updated via Server-Sent Events (SSE), showing live GPS breadcrumb trails, SMS gateway dispatch receipts, Medical ID, and incident audit logs.
2. **Duress PIN & Safety PIN Protection**
   - Prevents an attacker from cancelling an active SOS.
   - Entering the **Duress PIN** under coercion makes the phone screen appear to return safely to Home while silently escalating a `DURESS` alert to guardians and keeping tracking active.
3. **Walk With Me (Dead-Man's Switch Check-In Timer)**
   - Users travelling alone set a check-in timer (10s demo, 5m, 15m, 30m). Missing the check-in automatically triggers SOS.
4. **Fake Call Escape Tool & High-Decibel Web Audio Siren**
   - Synthesizes an emergency siren + screen strobe and a realistic incoming call screen using the browser's Web Audio API (100% offline, zero external audio assets).
5. **Live Audio Evidence Capture**
   - Records ambient microphone evidence via `MediaRecorder` during active SOS and makes the clip playable/downloadable for evidence preservation.
6. **Dynamic Nearby Emergency Services (OpenStreetMap + Overpass API)**
   - Replaces static hardcoded locations with real-time queries for nearby Police Stations, Hospitals, and Fire Stations around the user's coordinates, complete with Haversine distance, ETA, and one-tap call/directions.
7. **Zero-Dependency Portable Node.js Backend**
   - Built with native Node.js `http`, `fs`, `crypto`, and SSE (`/api/stream`).
   - Works immediately in **Demo SMS Gateway Mode** on any college lab computer, and supports live **Twilio SMS** when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM` environment variables are set.

## Quick Start

```bash
cd SafeTap
npm start
```

Or double-click `START_SAFETAP.bat` on Windows and open `http://localhost:3000`.

### Run Automated Tests

```bash
npm test
```

## Live Demo Script (2-Minute College Presentation Flow)

1. Click **✨ Load Demo Data** in the top presentation bar to populate trusted contacts, Medical ID (`O+`), Safe PIN (`1234`), and Duress PIN (`9999`).
2. Click **🚶 Simulate GPS Walk** so the professor can watch live GPS movement on the Command Center map.
3. Press & hold **SOS** for 2 seconds (or click **🚨 Demo SOS**) -> watch the countdown, audio recording, live GPS breadcrumbs, and real-time SMS gateway receipts appear on the right panel.
4. Click **I'm Safe Now** and demonstrate **Duress PIN (`9999`)** vs **Safe PIN (`1234`)**.
5. Open **Nearby Help** on the phone to show dynamic nearby police/hospital lookup, and demo **Fake Call** & **Walk With Me**.
