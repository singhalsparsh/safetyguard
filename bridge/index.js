import express from 'express';
import qrcode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import pkg from 'whatsapp-web.js';
import crypto from 'crypto';

const { Client, LocalAuth, MessageMedia } = pkg;

const app = express();
app.use(express.json({ limit: '10mb' }));

const PORT = 3333;
const HOST = '127.0.0.1';

let isReady = false;
let currentQrDataUrl = null;
let currentMe = null;
const debounceMap = new Map(); // key -> timestamp
const DEBOUNCE_WINDOW_MS = 30000;

console.log('[BRIDGE] Initializing SafeSight WhatsApp Bridge...');

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: './session' }),
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--no-first-run',
      '--no-zygote'
    ]
  }
});

client.on('qr', async (qr) => {
  console.log('[BRIDGE] QR Code received. Rendering terminal code:');
  qrcodeTerminal.generate(qr, { small: true });
  try {
    currentQrDataUrl = await qrcode.toDataURL(qr, { margin: 2, width: 240 });
    isReady = false;
    currentMe = null;
    console.log('[BRIDGE] QR Code successfully converted to data URL for dashboard.');
  } catch (err) {
    console.error('[BRIDGE] Failed to convert QR to DataURL:', err);
  }
});

client.on('ready', () => {
  isReady = true;
  currentQrDataUrl = null;
  const user = client.info && client.info.wid ? client.info.wid.user : 'Unknown';
  currentMe = user;
  console.log(`[BRIDGE] BRIDGE READY as ${user}`);
});

client.on('authenticated', () => {
  console.log('[BRIDGE] WhatsApp client authenticated successfully.');
});

client.on('auth_failure', (msg) => {
  console.error('[BRIDGE] Authentication failure:', msg);
  isReady = false;
  currentMe = null;
});

client.on('disconnected', (reason) => {
  console.warn('[BRIDGE] WhatsApp disconnected:', reason);
  isReady = false;
  currentMe = null;
  console.log('[BRIDGE] Re-initializing WhatsApp client in 3 seconds...');
  setTimeout(() => {
    client.initialize().catch(e => console.error('[BRIDGE] Re-init error:', e));
  }, 3000);
});

process.on('uncaughtException', (err) => {
  console.error('[BRIDGE] Uncaught Exception:', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('[BRIDGE] Unhandled Rejection:', reason);
});

// Helper to format phone number to WhatsApp JID
function formatJid(phone) {
  if (!phone) return null;
  let cleaned = String(phone).replace(/[\s\+\-\(\)]/g, '');
  if (!cleaned.includes('@c.us')) {
    cleaned = `${cleaned}@c.us`;
  }
  return cleaned;
}

// Debounce helper
function isDuplicate(key) {
  const now = Date.now();
  // Clean up old entries
  for (const [k, ts] of debounceMap.entries()) {
    if (now - ts > DEBOUNCE_WINDOW_MS) {
      debounceMap.delete(k);
    }
  }
  if (debounceMap.has(key)) {
    return true;
  }
  debounceMap.set(key, now);
  return false;
}

// 1. GET /status
app.get('/status', (req, res) => {
  res.json({
    ready: isReady,
    qr: currentQrDataUrl,
    me: currentMe
  });
});

// 2. POST /send
app.post('/send', async (req, res) => {
  try {
    const { to, text, imageBase64 } = req.body;
    if (!to || !text) {
      return res.status(400).json({ ok: false, error: 'Missing "to" or "text"' });
    }

    if (!isReady) {
      return res.status(503).json({ ok: false, error: 'not_ready' });
    }

    const jid = formatJid(to);
    const hashKey = crypto.createHash('md5').update(`${jid}::${text}`).digest('hex');

    if (isDuplicate(hashKey)) {
      console.log(`[BRIDGE] Debounced duplicate send to ${to}`);
      return res.json({ ok: true, id: 'debounced_duplicate' });
    }

    let media = null;
    let textToSend = text;

    if (imageBase64) {
      let rawBase64 = imageBase64;
      const commaIdx = rawBase64.indexOf(',');
      if (commaIdx !== -1) {
        rawBase64 = rawBase64.substring(commaIdx + 1);
      }

      // Check byte size (~1.5 MB limit)
      const approxBytes = Math.floor((rawBase64.length * 3) / 4);
      if (approxBytes > 1.5 * 1024 * 1024) {
        console.warn(`[BRIDGE] IMAGE_DROPPED_SIZE: Image size (${approxBytes} bytes) exceeds 1.5 MB`);
      } else {
        media = new MessageMedia('image/jpeg', rawBase64, 'snapshot.jpg');
      }
    }

    let result;
    if (media) {
      result = await client.sendMessage(jid, media, { caption: textToSend });
    } else {
      result = await client.sendMessage(jid, textToSend);
    }

    console.log(`[BRIDGE] Sent message to ${to}. Message ID: ${result.id._serialized || result.id}`);
    return res.json({ ok: true, id: result.id._serialized || String(result.id) });
  } catch (err) {
    console.error('[BRIDGE] Error in /send:', err);
    return res.status(500).json({ ok: false, error: err.message || 'send_failed' });
  }
});

// 3. POST /send-group
app.post('/send-group', async (req, res) => {
  try {
    const { groupName, text, imageBase64 } = req.body;
    if (!groupName || !text) {
      return res.status(400).json({ ok: false, error: 'Missing "groupName" or "text"' });
    }

    if (!isReady) {
      return res.status(503).json({ ok: false, error: 'not_ready' });
    }

    const hashKey = crypto.createHash('md5').update(`group::${groupName}::${text}`).digest('hex');
    if (isDuplicate(hashKey)) {
      console.log(`[BRIDGE] Debounced duplicate send to group "${groupName}"`);
      return res.json({ ok: true, id: 'debounced_duplicate' });
    }

    const chats = await client.getChats();
    const group = chats.find(c => c.isGroup && c.name.toLowerCase() === groupName.toLowerCase().trim());

    if (!group) {
      return res.status(404).json({ ok: false, error: `Group "${groupName}" not found` });
    }

    let media = null;
    let textToSend = text;

    if (imageBase64) {
      let rawBase64 = imageBase64;
      const commaIdx = rawBase64.indexOf(',');
      if (commaIdx !== -1) {
        rawBase64 = rawBase64.substring(commaIdx + 1);
      }

      const approxBytes = Math.floor((rawBase64.length * 3) / 4);
      if (approxBytes > 1.5 * 1024 * 1024) {
        console.warn(`[BRIDGE] IMAGE_DROPPED_SIZE: Image size (${approxBytes} bytes) exceeds 1.5 MB`);
      } else {
        media = new MessageMedia('image/jpeg', rawBase64, 'snapshot.jpg');
      }
    }

    let result;
    if (media) {
      result = await group.sendMessage(media, { caption: textToSend });
    } else {
      result = await group.sendMessage(textToSend);
    }

    console.log(`[BRIDGE] Sent message to group "${groupName}". ID: ${result.id._serialized || result.id}`);
    return res.json({ ok: true, id: result.id._serialized || String(result.id) });
  } catch (err) {
    console.error('[BRIDGE] Error in /send-group:', err);
    return res.status(500).json({ ok: false, error: err.message || 'send_failed' });
  }
});

app.listen(PORT, HOST, () => {
  console.log(`[BRIDGE] SafeSight WhatsApp Bridge HTTP API listening on http://${HOST}:${PORT}`);
});

// Initialize client asynchronously
client.initialize().catch(err => {
  console.error('[BRIDGE] Failed to initialize WhatsApp client:', err);
});

