const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const INCIDENTS_FILE = path.join(DATA_DIR, 'incidents.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
};

function ensureDataFile(dataFilePath = INCIDENTS_FILE) {
  const dir = path.dirname(dataFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(dataFilePath)) {
    fs.writeFileSync(dataFilePath, JSON.stringify({ incidents: [] }, null, 2), 'utf8');
  }
}

function readStore(dataFilePath = INCIDENTS_FILE) {
  ensureDataFile(dataFilePath);
  try {
    const raw = fs.readFileSync(dataFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.incidents) ? parsed : { incidents: [] };
  } catch {
    return { incidents: [] };
  }
}

function writeStore(store, dataFilePath = INCIDENTS_FILE) {
  ensureDataFile(dataFilePath);
  fs.writeFileSync(dataFilePath, JSON.stringify(store, null, 2), 'utf8');
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

function readRequestBody(req, limitBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function hasTwilioConfig() {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM
  );
}

/**
 * Dispatches SMS via Twilio REST API when configured, or returns structured
 * simulation receipts for local/college presentations.
 */
async function dispatchSmsBatch(contacts, messageBody) {
  const results = [];
  const liveMode = hasTwilioConfig();

  for (const contact of contacts) {
    const phone = String(contact.phone || '').trim();
    if (!phone) continue;

    if (liveMode) {
      try {
        const sid = process.env.TWILIO_ACCOUNT_SID;
        const token = process.env.TWILIO_AUTH_TOKEN;
        const auth = Buffer.from(`${sid}:${token}`).toString('base64');
        const form = new URLSearchParams({
          To: phone,
          From: process.env.TWILIO_FROM,
          Body: messageBody
        });

        const resp = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString()
        });
        const data = await resp.json();
        results.push({
          contactName: contact.name || 'Contact',
          phone,
          type: contact.type || 'emergency',
          provider: 'twilio-live',
          status: resp.ok ? 'DELIVERED' : 'FAILED',
          sid: data.sid || null,
          error: resp.ok ? null : (data.message || 'Twilio error'),
          timestamp: new Date().toISOString()
        });
      } catch (err) {
        results.push({
          contactName: contact.name || 'Contact',
          phone,
          type: contact.type || 'emergency',
          provider: 'twilio-live',
          status: 'FAILED',
          sid: null,
          error: err.message,
          timestamp: new Date().toISOString()
        });
      }
    } else {
      results.push({
        contactName: contact.name || 'Contact',
        phone,
        type: contact.type || 'emergency',
        provider: 'demo-gateway',
        status: 'SIMULATED_SENT',
        sid: 'SM' + crypto.randomBytes(8).toString('hex').toUpperCase(),
        preview: messageBody,
        timestamp: new Date().toISOString()
      });
    }
  }

  return results;
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

function createAppServer(options = {}) {
  const dataFilePath = options.dataFilePath || INCIDENTS_FILE;
  const publicDir = options.publicDir || PUBLIC_DIR;
  const sseClients = new Set();
  const startedAt = Date.now();

  ensureDataFile(dataFilePath);

  function broadcast(eventName, payload) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      });
      res.end();
      return;
    }

    // ── SSE real-time stream ───────────────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/stream') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // ── Health endpoint ────────────────────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/health') {
      const store = readStore(dataFilePath);
      const activeCount = store.incidents.filter((i) => i.status === 'ACTIVE' || i.status === 'DURESS').length;
      sendJson(res, 200, {
        ok: true,
        service: 'SafeTap Emergency Gateway',
        version: '3.0.0',
        smsMode: hasTwilioConfig() ? 'twilio-live' : 'demo-gateway',
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
        totalIncidents: store.incidents.length,
        activeIncidents: activeCount
      });
      return;
    }

    // ── List incidents ─────────────────────────────────────────────────────
    if (req.method === 'GET' && pathname === '/api/incidents') {
      const store = readStore(dataFilePath);
      sendJson(res, 200, { ok: true, incidents: store.incidents });
      return;
    }

    // ── Clear incidents ────────────────────────────────────────────────────
    if (req.method === 'DELETE' && pathname === '/api/incidents') {
      writeStore({ incidents: [] }, dataFilePath);
      broadcast('incidents_cleared', { timestamp: new Date().toISOString() });
      sendJson(res, 200, { ok: true });
      return;
    }

    // ── Trigger SOS ────────────────────────────────────────────────────────
    if (req.method === 'POST' && (pathname === '/api/sos' || pathname === '/send-sos')) {
      try {
        const body = await readRequestBody(req);
        const contacts = Array.isArray(body.contacts) ? body.contacts : [];
        const lat = typeof body.lat === 'number' ? body.lat : null;
        const lng = typeof body.lng === 'number' ? body.lng : null;
        const accuracy = typeof body.accuracy === 'number' ? Math.round(body.accuracy) : null;
        const trigger = String(body.trigger || 'HOLD_BUTTON');
        const medicalId = body.medicalId || null;

        const mapLink = lat !== null && lng !== null
          ? `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`
          : 'GPS unavailable';

        const medText = medicalId && (medicalId.bloodGroup || medicalId.allergies)
          ? ` | Blood: ${medicalId.bloodGroup || 'N/A'}, Allergies: ${medicalId.allergies || 'None'}`
          : '';

        const smsBody = `SOS EMERGENCY from SafeTap! Trigger: ${trigger}. Location: ${mapLink}${medText}. Please respond immediately.`;
        const receipts = await dispatchSmsBatch(contacts, smsBody);

        const incidentId = 'INC-' + crypto.randomBytes(3).toString('hex').toUpperCase();
        const now = new Date().toISOString();
        const incident = {
          id: incidentId,
          status: 'ACTIVE',
          trigger,
          startedAt: now,
          resolvedAt: null,
          durationLabel: null,
          location: lat !== null && lng !== null ? { lat, lng, accuracy } : null,
          breadcrumbs: lat !== null && lng !== null ? [{ lat, lng, accuracy, time: now }] : [],
          contactsCount: contacts.length,
          receipts,
          medicalId
        };

        const store = readStore(dataFilePath);
        store.incidents.unshift(incident);
        if (store.incidents.length > 50) store.incidents.length = 50;
        writeStore(store, dataFilePath);

        broadcast('sos_triggered', incident);
        sendJson(res, 200, {
          success: true,
          ok: true,
          incidentId,
          sent: receipts.length,
          receipts,
          incident
        });
      } catch (err) {
        sendJson(res, 400, { success: false, ok: false, error: err.message });
      }
      return;
    }

    // ── Update live GPS breadcrumb ─────────────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/sos/location') {
      try {
        const body = await readRequestBody(req);
        const { incidentId, lat, lng, accuracy } = body;
        if (typeof lat !== 'number' || typeof lng !== 'number') {
          sendJson(res, 400, { ok: false, error: 'lat and lng numbers are required' });
          return;
        }
        const store = readStore(dataFilePath);
        const incident = store.incidents.find((i) => i.id === incidentId)
          || store.incidents.find((i) => i.status === 'ACTIVE' || i.status === 'DURESS');

        if (!incident) {
          sendJson(res, 404, { ok: false, error: 'No matching active incident' });
          return;
        }

        const point = {
          lat,
          lng,
          accuracy: typeof accuracy === 'number' ? Math.round(accuracy) : null,
          time: new Date().toISOString()
        };
        incident.location = { lat, lng, accuracy: point.accuracy };
        incident.breadcrumbs = incident.breadcrumbs || [];
        incident.breadcrumbs.push(point);
        if (incident.breadcrumbs.length > 100) {
          incident.breadcrumbs = incident.breadcrumbs.slice(-100);
        }
        writeStore(store, dataFilePath);

        broadcast('location_update', { incidentId: incident.id, point });
        sendJson(res, 200, { ok: true, incidentId: incident.id, breadcrumbsCount: incident.breadcrumbs.length });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    // ── Mark safe or duress silent alert ───────────────────────────────────
    if (req.method === 'POST' && (pathname === '/api/safe' || pathname === '/send-safe')) {
      try {
        const body = await readRequestBody(req);
        const contacts = Array.isArray(body.contacts) ? body.contacts : [];
        const duress = Boolean(body.duress);
        const incidentId = body.incidentId || null;

        const store = readStore(dataFilePath);
        const incident = (incidentId && store.incidents.find((i) => i.id === incidentId))
          || store.incidents.find((i) => i.status === 'ACTIVE' || i.status === 'DURESS');

        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        if (duress) {
          const receipts = await dispatchSmsBatch(
            contacts,
            'SILENT DURESS ALERT from SafeTap: User entered a Duress PIN under coercion. Keep tracking and escalate help immediately!'
          );
          if (incident) {
            incident.status = 'DURESS';
            incident.duressAt = nowIso;
            incident.receipts = [...(incident.receipts || []), ...receipts];
            writeStore(store, dataFilePath);
          }
          broadcast('duress_detected', { incidentId: incident ? incident.id : null, time: nowIso, receipts });
          sendJson(res, 200, { success: true, ok: true, duress: true, sent: receipts.length, receipts });
          return;
        }

        const receipts = await dispatchSmsBatch(
          contacts,
          'Update from SafeTap: I am now SAFE. Please disregard the earlier SOS alert. Thank you.'
        );

        let durationLabel = '1s';
        if (incident) {
          const elapsed = nowMs - new Date(incident.startedAt).getTime();
          durationLabel = formatDuration(elapsed);
          incident.status = 'SAFE';
          incident.resolvedAt = nowIso;
          incident.durationLabel = durationLabel;
          incident.safeReceipts = receipts;
          writeStore(store, dataFilePath);
        }

        broadcast('sos_resolved', {
          incidentId: incident ? incident.id : null,
          resolvedAt: nowIso,
          durationLabel,
          receipts
        });
        sendJson(res, 200, {
          success: true,
          ok: true,
          sent: receipts.length,
          durationLabel,
          receipts
        });
      } catch (err) {
        sendJson(res, 400, { success: false, ok: false, error: err.message });
      }
      return;
    }

    // ── Check-in timer telemetry ───────────────────────────────────────────
    if (req.method === 'POST' && pathname === '/api/checkin') {
      try {
        const body = await readRequestBody(req);
        broadcast('checkin_update', {
          status: body.status || 'ACTIVE',
          remainingSeconds: Number(body.remainingSeconds || 0),
          label: String(body.label || 'Walk With Me'),
          timestamp: new Date().toISOString()
        });
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err.message });
      }
      return;
    }

    // ── Serve static frontend assets ───────────────────────────────────────
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const resolvedPath = path.resolve(publicDir, relativePath);
    if (!resolvedPath.startsWith(path.resolve(publicDir))) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    fs.readFile(resolvedPath, (err, content) => {
      if (err) {
        if (err.code === 'ENOENT') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
        } else {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal Server Error');
        }
        return;
      }
      const ext = path.extname(resolvedPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(content);
    });
  });

  return server;
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(DEFAULT_PORT, () => {
    console.log(`\n  🛡️  SafeTap v3.0 Emergency Server running at http://localhost:${DEFAULT_PORT}`);
    console.log(`  📡  SMS Gateway Mode: ${hasTwilioConfig() ? 'LIVE TWILIO' : 'DEMO SIMULATION GATEWAY'}`);
    console.log(`  🖥️  Open http://localhost:${DEFAULT_PORT} for Dual-Screen College Presentation Mode\n`);
  });
}

module.exports = { createAppServer, formatDuration, hasTwilioConfig };
