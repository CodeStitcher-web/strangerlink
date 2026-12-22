const express = require('express');
const http = require('http');
const path = require('path');
const helmet = require('helmet');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  maxHttpBufferSize: 1e5 // 100 KB max payload
});

const PORT = process.env.PORT || 3000;

// Security headers (allow inline SVG styles & Socket.io)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
  })
);

app.use(express.static(path.join(__dirname, 'public')));

// Health check endpoint for Render / Railway / Uptime monitors
app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    online: io.engine.clientsCount,
    waiting: waitingQueue.length,
    uptime: Math.floor(process.uptime())
  });
});

// ============================================================
// IN-MEMORY MATCHMAKING STATE (NO CHAT HISTORY IS EVER STORED)
// ============================================================
const waitingQueue = []; // [{ id, region, interests, joinedAt }]
const partners = new Map(); // socketId -> partnerSocketId
const blockedPairs = new Map(); // socketId -> Set(blockedSocketIds)
const lastMessageTime = new Map(); // socketId -> timestamp
const reportLog = []; // Kept minimal in memory only for admin review

// ============================================================
// SAFETY & MODERATION FILTER
// ============================================================
const URL_REGEX = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|bd|io|me|gg|xyz|info|link|live|app|site|co)\b|t\.me\/|wa\.me\/|bit\.ly\/)/i;
const PHONE_REGEX = /(\+?880\s?1[3-9]\d{8})|(\b01[3-9][\s\-]?\d{2}[\s\-]?\d{6}\b)|(\+?\d[\d\s\-().]{8,}\d)/;
const BANNED_WORDS = [
  'nude', 'nudes', 'porn', 'xxx', 'sexchat', 'camgirl', 'cp',
  'scam', 'otp', 'bkash pin', 'nagad pin', 'bank password'
];

function moderateMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return { ok: false, reason: 'Message cannot be empty.' };
  if (text.length > 800) {
    return { ok: false, reason: 'Message is too long (max 800 characters).' };
  }
  if (URL_REGEX.test(text)) {
    return { ok: false, reason: 'For your safety, external links are blocked.' };
  }
  if (PHONE_REGEX.test(text)) {
    return { ok: false, reason: 'For your safety, phone numbers are blocked.' };
  }
  const lower = text.toLowerCase();
  if (BANNED_WORDS.some((w) => lower.includes(w))) {
    return { ok: false, reason: 'Message blocked by safety moderation.' };
  }
  return { ok: true, text };
}

function normalizeInterests(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(
    list
      .map((item) => String(item || '').trim().toLowerCase().replace(/[^a-z0-9\s\-+#]/g, ''))
      .filter((item) => item.length >= 2 && item.length <= 24)
  )].slice(0, 6);
}

function getSharedInterests(a, b) {
  const setB = new Set(b);
  return a.filter((tag) => setB.has(tag));
}

function isBlocked(idA, idB) {
  const setA = blockedPairs.get(idA);
  const setB = blockedPairs.get(idB);
  return Boolean((setA && setA.has(idB)) || (setB && setB.has(idA)));
}

function blockPair(idA, idB) {
  if (!blockedPairs.has(idA)) blockedPairs.set(idA, new Set());
  if (!blockedPairs.has(idB)) blockedPairs.set(idB, new Set());
  blockedPairs.get(idA).add(idB);
  blockedPairs.get(idB).add(idA);
}

function removeFromQueue(socketId) {
  const idx = waitingQueue.findIndex((u) => u.id === socketId);
  if (idx !== -1) waitingQueue.splice(idx, 1);
}

function detachPartner(socketId, notifyPartner = true, reason = 'stranger_left') {
  const partnerId = partners.get(socketId);
  if (!partnerId) return null;

  partners.delete(socketId);
  partners.delete(partnerId);

  if (notifyPartner) {
    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (partnerSocket) {
      partnerSocket.emit('chat_ended', { reason });
    }
  }
  return partnerId;
}

function regionsCompatible(regionA, regionB) {
  // 'BD' only pairs with 'BD'; 'GLOBAL' pairs with 'GLOBAL'
  return regionA === regionB;
}

function findMatch(entry) {
  let bestIdx = -1;
  let bestShared = [];

  for (let i = 0; i < waitingQueue.length; i++) {
    const candidate = waitingQueue[i];
    if (candidate.id === entry.id) continue;
    if (!io.sockets.sockets.has(candidate.id)) continue;
    if (isBlocked(entry.id, candidate.id)) continue;
    if (!regionsCompatible(entry.region, candidate.region)) continue;

    // 1. Prioritize candidates with shared interests
    const shared = getSharedInterests(entry.interests, candidate.interests);
    if (shared.length > bestShared.length) {
      bestShared = shared;
      bestIdx = i;
    } else if (bestIdx === -1) {
      // Fallback: first compatible user in queue
      const hasInterests = entry.interests.length > 0;
      const waitedMs = Date.now() - entry.joinedAt;
      if (!hasInterests || waitedMs > 3000) {
        bestIdx = i;
      }
    }
  }

  if (bestIdx === -1) return null;
  const candidate = waitingQueue.splice(bestIdx, 1)[0];
  return { candidate, sharedInterests: bestShared };
}

function pairUsers(entryA, entryB, sharedInterests) {
  const sockA = io.sockets.sockets.get(entryA.id);
  const sockB = io.sockets.sockets.get(entryB.id);
  if (!sockA || !sockB) return false;

  partners.set(entryA.id, entryB.id);
  partners.set(entryB.id, entryA.id);

  const payload = {
    region: entryA.region,
    sharedInterests
  };

  sockA.emit('matched', payload);
  sockB.emit('matched', payload);
  return true;
}

function broadcastOnlineCount() {
  io.emit('online_count', { count: io.engine.clientsCount });
}

// ============================================================
// SOCKET.IO EVENTS
// ============================================================
io.on('connection', (socket) => {
  broadcastOnlineCount();

  socket.on('find_stranger', (prefs = {}) => {
    // Clean up previous state
    detachPartner(socket.id, true, 'stranger_left');
    removeFromQueue(socket.id);

    const region = prefs.region === 'BD' ? 'BD' : 'GLOBAL';
    const interests = normalizeInterests(prefs.interests);

    const entry = {
      id: socket.id,
      region,
      interests,
      joinedAt: Date.now()
    };

    const match = findMatch(entry);
    if (match) {
      const ok = pairUsers(entry, match.candidate, match.sharedInterests);
      if (ok) return;
    }

    waitingQueue.push(entry);
    socket.emit('searching', { region, interests });
  });

  socket.on('cancel_search', () => {
    removeFromQueue(socket.id);
    socket.emit('search_cancelled');
  });

  socket.on('send_message', (data = {}) => {
    const partnerId = partners.get(socket.id);
    if (!partnerId) return;

    // Rate limit: 1 message per 450ms
    const now = Date.now();
    const last = lastMessageTime.get(socket.id) || 0;
    if (now - last < 450) {
      socket.emit('system_notice', { text: 'Slow down! You are sending messages too fast.' });
      return;
    }
    lastMessageTime.set(socket.id, now);

    const check = moderateMessage(data.text);
    if (!check.ok) {
      socket.emit('system_notice', { text: check.reason, type: 'warning' });
      return;
    }

    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (!partnerSocket) {
      detachPartner(socket.id, false);
      socket.emit('chat_ended', { reason: 'stranger_left' });
      return;
    }

    const messagePayload = {
      text: check.text,
      timestamp: now
    };

    // Echo to sender (confirmed) & forward to stranger (ephemeral, never stored)
    socket.emit('message_sent', messagePayload);
    partnerSocket.emit('receive_message', messagePayload);
  });

  socket.on('typing', () => {
    const partnerId = partners.get(socket.id);
    if (!partnerId) return;
    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (partnerSocket) partnerSocket.emit('stranger_typing');
  });

  socket.on('stop_typing', () => {
    const partnerId = partners.get(socket.id);
    if (!partnerId) return;
    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (partnerSocket) partnerSocket.emit('stranger_stop_typing');
  });

  socket.on('end_chat', () => {
    removeFromQueue(socket.id);
    detachPartner(socket.id, true, 'stranger_left');
    socket.emit('chat_ended', { reason: 'you_left' });
  });

  socket.on('report_stranger', (data = {}) => {
    const partnerId = partners.get(socket.id);
    const reason = String(data.reason || 'Inappropriate behavior').slice(0, 120);

    if (partnerId) {
      blockPair(socket.id, partnerId);
      reportLog.push({
        time: new Date().toISOString(),
        reporter: socket.id.slice(0, 6),
        reported: partnerId.slice(0, 6),
        reason
      });
      if (reportLog.length > 200) reportLog.shift();

      detachPartner(socket.id, true, 'stranger_left');
    }
    socket.emit('reported_confirmed');
  });

  socket.on('disconnect', () => {
    removeFromQueue(socket.id);
    detachPartner(socket.id, true, 'stranger_left');
    lastMessageTime.delete(socket.id);
    blockedPairs.delete(socket.id);
    broadcastOnlineCount();
  });
});

// Fallback for SPA routes
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Periodically pair users who entered with interests and waited > 3s
setInterval(() => {
  for (let i = 0; i < waitingQueue.length; i++) {
    const entry = waitingQueue[i];
    if (!io.sockets.sockets.has(entry.id)) {
      waitingQueue.splice(i, 1);
      i--;
      continue;
    }
    if (Date.now() - entry.joinedAt > 3000) {
      const match = findMatch(entry);
      if (match) {
        removeFromQueue(entry.id);
        pairUsers(entry, match.candidate, match.sharedInterests);
        i = -1; // restart scan safely
      }
    }
  }
}, 2000);

server.listen(PORT, () => {
  console.log(`CodeStitcher Strangers running on http://localhost:${PORT}`);
});
