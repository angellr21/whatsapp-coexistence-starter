#!/usr/bin/env node
/**
 * Zero-Dependency Official Meta WhatsApp Cloud API & Coexistence Webhook Server (Node.js 20+)
 * - Timing-safe HMAC-SHA256 verification (X-Hub-Signature-256) on raw request bytes
 * - Handles inbound customer messages + Coexistence smb_message_echoes + BSUID fields
 * - Optional normalized JSON forwarding to n8n / Make / AI agent webhooks
 */

import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 3080);
const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || '';
const APP_SECRET = process.env.META_APP_SECRET || '';
const FORWARD_URL = process.env.FORWARD_WEBHOOK_URL || '';
const FORWARD_SECRET = process.env.FORWARD_WEBHOOK_SECRET || '';
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap

export function verifyMetaSignature(rawBuffer, signatureHeader, appSecret) {
  if (!appSecret || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBuffer).digest('hex');
  const a = Buffer.from(signatureHeader, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Only expose metadata from the attachment matching the declared message type.
function mediaMetadata(message) {
  if (!['image', 'audio', 'document', 'video'].includes(message.type)) return {};
  const attachment = message[message.type];
  if (!attachment || typeof attachment !== 'object') return {};
  const fields = {};
  for (const [source, target] of [['id', 'media_id'], ['mime_type', 'mime_type'], ['caption', 'caption']]) {
    if (typeof attachment[source] === 'string' && attachment[source] !== '') {
      fields[target] = attachment[source];
    }
  }
  return fields;
}

export function normalizeMetaPayload(payload) {
  const events = [];
  for (const entry of payload?.entry || []) {
    const wabaId = entry.id || '';
    for (const change of entry.changes || []) {
      const field = change.field || '';
      const val = change.value || {};
      const phoneNumberId = val?.metadata?.phone_number_id || '';

      // 1. Standard inbound customer messages
      if (field === 'messages' && Array.isArray(val.messages)) {
        const contacts = val.contacts || [];
        for (const msg of val.messages) {
          const contact = contacts.find((c) => c.wa_id === msg.from) || contacts[0] || {};
          events.push({
            event_type: 'customer_message',
            waba_id: wabaId,
            phone_number_id: phoneNumberId,
            sender_id: msg.from || contact.wa_id || '',
            sender_bsuid: msg.from_bsuid || contact.user_id || null,
            sender_name: contact?.profile?.name || '',
            message_id: msg.id || '',
            message_type: msg.type || 'unknown',
            text: msg.text?.body || msg.button?.text || msg.interactive?.button_reply?.title || '',
            ...mediaMetadata(msg),
            is_echo: false,
            timestamp: msg.timestamp || ''
          });
        }
      }

      // 2. Coexistence echoes (messages sent manually from the WhatsApp Business mobile app)
      if (field === 'smb_message_echoes' && Array.isArray(val.message_echoes)) {
        for (const echo of val.message_echoes) {
          events.push({
            event_type: 'smb_message_echo',
            waba_id: wabaId,
            phone_number_id: phoneNumberId,
            sender_id: echo.from || '',
            recipient_id: echo.to || '',
            recipient_bsuid: echo.to_bsuid || null,
            message_id: echo.id || '',
            message_type: echo.type || 'unknown',
            text: echo.text?.body || '',
            ...mediaMetadata(echo),
            is_echo: true,
            timestamp: echo.timestamp || ''
          });
        }
      }
    }
  }
  return events;
}

async function forwardEvents(events) {
  if (!FORWARD_URL || events.length === 0) return;
  for (const ev of events) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (FORWARD_SECRET) headers['X-Webhook-Secret'] = FORWARD_SECRET;
      const res = await fetch(FORWARD_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(ev),
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) {
        console.error(`[forward] HTTP ${res.status} for ${ev.message_id}`);
      }
    } catch (err) {
      console.error(`[forward] Error: ${err.message}`);
    }
  }
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'whatsapp-coexistence-webhook' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/webhook') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge') || '';
      if (mode === 'subscribe' && VERIFY_TOKEN && token === VERIFY_TOKEN) {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(challenge);
        return;
      }
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Verification failed');
      return;
    }

    if (req.method === 'POST' && url.pathname === '/webhook') {
      try {
        const raw = await readRawBody(req);
        const sig = String(req.headers['x-hub-signature-256'] || '');
        if (!verifyMetaSignature(raw, sig, APP_SECRET)) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Invalid X-Hub-Signature-256' }));
          return;
        }
        const payload = JSON.parse(raw.toString('utf8'));
        const events = normalizeMetaPayload(payload);
        // Acknowledge Meta immediately (<500ms) and forward asynchronously
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, accepted: events.length }));
        if (events.length) {
          console.log(`[webhook] Accepted ${events.length} event(s):`, events.map((e) => `${e.event_type}:${e.message_id}`).join(', '));
          void forwardEvents(events);
        }
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Not found' }));
  });

  server.listen(PORT, () => {
    console.log(`[whatsapp-coexistence-starter] Listening on http://0.0.0.0:${PORT}/webhook`);
  });
}
