(() => {
  'use strict';

  // ============================================================
  // FIREBASE REALTIME DATABASE CONFIG
  // ============================================================
  const firebaseConfig = {
    databaseURL: 'https://codestitcher-strangers-default-rtdb.asia-southeast1.firebasedatabase.app'
  };

  firebase.initializeApp(firebaseConfig);
  const db = firebase.database();

  const myUid = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const blockedUids = new Set();

  const presenceRef = db.ref(`presence/${myUid}`);
  const allPresenceRef = db.ref('presence');
  const myInviteRef = db.ref(`invites/${myUid}`);

  // ============================================================
  // ICEBREAKERS (MIX OF ENGLISH & BANGLISH)
  // ============================================================
  const ICEBREAKERS = [
    "If you could travel anywhere right now, where would you go?",
    "Cha naki coffee — kon ta beshi pochondo?",
    "What's the last movie or series you actually loved?",
    "Night owl naki early bird?",
    "What's one random fun fact about yourself?",
    "Ei muhurte ki korteso — kaj, porashona, naki chill?",
    "If you could learn one skill instantly, what would it be?",
    "Favorite rainy day song konta?",
    "What's the best food you've eaten recently?",
    "PC gaming, mobile gaming, naki outdoor sports?",
    "One unpopular opinion you genuinely believe?",
    "What's something that always puts you in a good mood?"
  ];
  let lastIcebreakerIdx = -1;

  // ============================================================
  // SAFETY & MODERATION FILTER
  // ============================================================
  const URL_REGEX = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|bd|io|me|gg|xyz|info|link|live|app|site|co)\b|t\.me\/|wa\.me\/|bit\.ly\/)/i;
  const PHONE_REGEX = /(\+?880\s?1[3-9]\d{8})|(\b01[3-9][\s\-]?\d{2}[\s\-]?\d{6}\b)|(\+?\d[\d\s\-().]{8,}\d)/;
  const BANNED_WORDS = [
    'nude', 'nudes', 'porn', 'xxx', 'sexchat', 'camgirl',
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

  // ============================================================
  // STATE
  // ============================================================
  let selectedRegion = 'BD';
  let interests = [];
  let chatState = 'lobby'; // 'lobby' | 'searching' | 'connected' | 'ended'
  let currentRoomId = null;
  let currentPartnerUid = null;
  let roomListeners = [];
  let queueRef = null;
  let queueWatchRef = null;
  let queueWatchCb = null;
  let searchRetryTimer = null;
  let searchStartedAt = 0;
  let isMatching = false;

  // Chat transcript for client-side Save (.txt)
  let transcript = [];
  let chatTimerInterval = null;
  let chatConnectedAt = 0;

  // Reply & Action Popover state
  let replyingTo = null;
  let activeActionMsg = null;
  const msgElements = new Map(); // msgId -> { row, bubble, textEl, reactionsEl, seenEl, data }

  let skipConfirmPending = false;
  let skipConfirmTimer = null;
  let typingTimeout = null;
  let isTypingSent = false;
  let lastTypingSoundAt = 0;
  let lastSentAt = 0;
  let soundEnabled = true;
  let audioCtx = null;
  let toastTimer = null;

  // Elements
  const onlineCountEl = document.getElementById('online-count');
  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeIconMoon = document.getElementById('theme-icon-moon');
  const themeIconSun = document.getElementById('theme-icon-sun');
  const metaThemeColor = document.getElementById('meta-theme-color');
  const soundToggleBtn = document.getElementById('sound-toggle');
  const soundIconOn = document.getElementById('sound-icon-on');
  const soundIconOff = document.getElementById('sound-icon-off');

  const lobbyView = document.getElementById('lobby-view');
  const chatView = document.getElementById('chat-view');
  const csFooter = document.getElementById('cs-footer');

  const regionBdBtn = document.getElementById('region-bd');
  const regionGlobalBtn = document.getElementById('region-global');
  const interestInput = document.getElementById('interest-input');
  const tagsList = document.getElementById('tags-list');
  const ageConfirm = document.getElementById('age-confirm');
  const lobbyError = document.getElementById('lobby-error');
  const startBtn = document.getElementById('start-btn');

  const chatStatusDot = document.getElementById('chat-status-dot');
  const chatStatusTitle = document.getElementById('chat-status-title');
  const chatStatusSub = document.getElementById('chat-status-sub');
  const chatTimerEl = document.getElementById('chat-timer');
  const saveChatBtn = document.getElementById('save-chat-btn');
  const reportBtn = document.getElementById('report-btn');
  const endBtn = document.getElementById('end-btn');
  const chatMessages = document.getElementById('chat-messages');
  const scrollBottomBtn = document.getElementById('scroll-bottom-btn');
  const typingIndicator = document.getElementById('typing-indicator');
  const chatForm = document.getElementById('chat-form');
  const skipBtn = document.getElementById('skip-btn');
  const icebreakerBtn = document.getElementById('icebreaker-btn');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');

  const replyPreview = document.getElementById('reply-preview');
  const replyPreviewSender = document.getElementById('reply-preview-sender');
  const replyPreviewText = document.getElementById('reply-preview-text');
  const replyCancelBtn = document.getElementById('reply-cancel');

  const actionBackdrop = document.getElementById('msg-action-backdrop');
  const actionPopover = document.getElementById('msg-action-popover');
  const actionReplyBtn = document.getElementById('action-reply-btn');
  const actionCopyBtn = document.getElementById('action-copy-btn');
  const actionUnsendBtn = document.getElementById('action-unsend-btn');

  const toastEl = document.getElementById('sl-toast');

  const reportModal = document.getElementById('report-modal');
  const reportCancel = document.getElementById('report-cancel');
  const reportSubmit = document.getElementById('report-submit');
  const safetyBtn = document.getElementById('safety-btn');
  const safetyModal = document.getElementById('safety-modal');
  const safetyClose = document.getElementById('safety-close');

  // ============================================================
  // THEME (LIGHT WHITE / AMOLED DARK)
  // ============================================================
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    themeIconMoon.classList.toggle('hidden', isDark);
    themeIconSun.classList.toggle('hidden', !isDark);
    themeToggleBtn.title = isDark ? 'Light Mode' : 'Dark Mode';
    if (metaThemeColor) metaThemeColor.setAttribute('content', isDark ? '#000000' : '#FFFFFF');
    try { localStorage.setItem('sl_theme', theme); } catch (_) {}
  }

  const savedTheme = (() => {
    try { return localStorage.getItem('sl_theme') || 'light'; } catch (_) { return 'light'; }
  })();
  applyTheme(savedTheme);

  themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // ============================================================
  // TOAST HELPER
  // ============================================================
  function showToast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 1800);
  }

  // ============================================================
  // PREMIUM PROCEDURAL WEB AUDIO SOUND ENGINE
  // ============================================================
  function getAudioCtx() {
    if (!soundEnabled) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function playTone(ctx, { type = 'sine', startFreq, endFreq, startTime, duration, volume = 0.08 }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq && endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function playSound(kind) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === 'match') {
      playTone(ctx, { type: 'sine', startFreq: 784, startTime: now, duration: 0.22, volume: 0.075 });
      playTone(ctx, { type: 'triangle', startFreq: 1046.5, startTime: now + 0.08, duration: 0.28, volume: 0.055 });
    } else if (kind === 'send') {
      playTone(ctx, { type: 'sine', startFreq: 420, endFreq: 680, startTime: now, duration: 0.085, volume: 0.055 });
    } else if (kind === 'receive') {
      playTone(ctx, { type: 'sine', startFreq: 659.25, endFreq: 620, startTime: now, duration: 0.16, volume: 0.07 });
      playTone(ctx, { type: 'sine', startFreq: 987.77, startTime: now + 0.035, duration: 0.18, volume: 0.03 });
    } else if (kind === 'typing') {
      const ms = Date.now();
      if (ms - lastTypingSoundAt < 1400) return;
      lastTypingSoundAt = ms;
      playTone(ctx, { type: 'sine', startFreq: 320, endFreq: 240, startTime: now, duration: 0.04, volume: 0.022 });
    } else if (kind === 'react') {
      playTone(ctx, { type: 'sine', startFreq: 520, endFreq: 880, startTime: now, duration: 0.09, volume: 0.055 });
    } else if (kind === 'end') {
      playTone(ctx, { type: 'sine', startFreq: 440, endFreq: 310, startTime: now, duration: 0.2, volume: 0.05 });
    }
  }

  soundToggleBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundIconOn.classList.toggle('hidden', !soundEnabled);
    soundIconOff.classList.toggle('hidden', soundEnabled);
    soundToggleBtn.title = soundEnabled ? 'Sound On' : 'Sound Off';
    if (soundEnabled) playSound('react');
  });

  // ============================================================
  // PRESENCE (ACCURATE HEARTBEAT TTL)
  // ============================================================
  const PRESENCE_TTL_MS = 45000;
  const PRESENCE_STALE_MS = 60000;
  const HEARTBEAT_MS = 15000;
  let latestPresenceSnap = null;

  function sendHeartbeat() {
    presenceRef.set({
      active: true,
      ts: firebase.database.ServerValue.TIMESTAMP
    }).catch(() => {});
  }

  function refreshOnlineCount() {
    if (!latestPresenceSnap || !latestPresenceSnap.exists()) {
      onlineCountEl.textContent = '1';
      return;
    }
    const now = Date.now();
    let activeCount = 0;
    latestPresenceSnap.forEach((child) => {
      const val = child.val();
      const ts = val && typeof val.ts === 'number' ? val.ts : 0;
      const age = now - ts;
      if (child.key === myUid || (ts > 0 && age < PRESENCE_TTL_MS)) {
        activeCount++;
      } else if (ts > 0 && age > PRESENCE_STALE_MS) {
        db.ref(`presence/${child.key}`).remove().catch(() => {});
      }
    });
    onlineCountEl.textContent = Math.max(1, activeCount);
  }

  db.ref('.info/connected').on('value', (snap) => {
    if (snap.val() === true) {
      presenceRef.onDisconnect().remove();
      myInviteRef.onDisconnect().remove();
      sendHeartbeat();
    }
  });

  setInterval(() => {
    sendHeartbeat();
    refreshOnlineCount();
  }, HEARTBEAT_MS);

  allPresenceRef.on('value', (snap) => {
    latestPresenceSnap = snap;
    refreshOnlineCount();
  });

  window.addEventListener('pagehide', () => {
    try { presenceRef.remove(); } catch (_) {}
  });

  // Incoming match invite
  myInviteRef.on('value', (snap) => {
    if (!snap.exists()) return;
    const invite = snap.val();
    if (!invite || !invite.roomId) return;
    if (chatState !== 'searching') {
      myInviteRef.remove();
      return;
    }
    myInviteRef.remove();
    leaveQueue();
    joinRoom(invite.roomId, invite.from, invite.region, invite.sharedInterests || []);
  });

  // ============================================================
  // CHAT DURATION TIMER
  // ============================================================
  function startChatTimer() {
    stopChatTimer();
    chatConnectedAt = Date.now();
    chatTimerEl.textContent = '00:00';
    chatTimerEl.classList.remove('hidden');
    chatTimerInterval = setInterval(() => {
      const secs = Math.floor((Date.now() - chatConnectedAt) / 1000);
      const m = String(Math.floor(secs / 60)).padStart(2, '0');
      const s = String(secs % 60).padStart(2, '0');
      chatTimerEl.textContent = `${m}:${s}`;
    }, 1000);
  }

  function stopChatTimer() {
    clearInterval(chatTimerInterval);
    chatTimerInterval = null;
    chatTimerEl.classList.add('hidden');
  }

  // Region selection
  function setRegion(region) {
    selectedRegion = region;
    regionBdBtn.classList.toggle('active', region === 'BD');
    regionGlobalBtn.classList.toggle('active', region === 'GLOBAL');
  }
  regionBdBtn.addEventListener('click', () => setRegion('BD'));
  regionGlobalBtn.addEventListener('click', () => setRegion('GLOBAL'));

  // Interest tags
  function renderTags() {
    tagsList.innerHTML = '';
    interests.forEach((tag) => {
      const chip = document.createElement('span');
      chip.className = 'tag-chip';
      const text = document.createElement('span');
      text.textContent = tag;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = '×';
      removeBtn.setAttribute('aria-label', `Remove ${tag}`);
      removeBtn.addEventListener('click', () => {
        interests = interests.filter((t) => t !== tag);
        renderTags();
      });
      chip.appendChild(text);
      chip.appendChild(removeBtn);
      tagsList.appendChild(chip);
    });
  }

  function addInterest(raw) {
    const cleaned = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9\s\-+#]/g, '');
    if (cleaned.length < 2 || cleaned.length > 24) return;
    if (interests.includes(cleaned) || interests.length >= 6) return;
    interests.push(cleaned);
    renderTags();
  }

  interestInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addInterest(interestInput.value);
      interestInput.value = '';
    } else if (e.key === 'Backspace' && !interestInput.value && interests.length > 0) {
      interests.pop();
      renderTags();
    }
  });

  document.querySelectorAll('.quick-chip').forEach((btn) => {
    btn.addEventListener('click', () => addInterest(btn.dataset.tag));
  });

  // View helpers
  function showLobby() {
    chatState = 'lobby';
    stopChatTimer();
    resetSkipConfirm();
    clearReply();
    closeActionPopover();
    lobbyView.classList.remove('hidden');
    chatView.classList.add('hidden');
    csFooter.classList.remove('hidden');
    typingIndicator.classList.add('hidden');
  }

  function showChatView() {
    lobbyView.classList.add('hidden');
    chatView.classList.remove('hidden');
    csFooter.classList.add('hidden');
  }

  function setStatus(mode, title, sub) {
    chatStatusDot.className = `status-dot ${mode}`;
    chatStatusTitle.textContent = title;
    chatStatusSub.textContent = sub;
  }

  function setComposerEnabled(enabled) {
    messageInput.disabled = !enabled;
    sendBtn.disabled = !enabled;
    icebreakerBtn.disabled = !enabled;
    if (enabled) messageInput.focus();
  }

  function clearMessages() {
    chatMessages.innerHTML = '';
    msgElements.clear();
    transcript = [];
    saveChatBtn.classList.add('hidden');
    scrollBottomBtn.classList.add('hidden');
    clearReply();
    closeActionPopover();
  }

  function isNearBottom() {
    return chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 120;
  }

  function scrollToBottom(force = false) {
    if (force || isNearBottom()) {
      chatMessages.scrollTop = chatMessages.scrollHeight;
      scrollBottomBtn.classList.add('hidden');
    } else {
      scrollBottomBtn.classList.remove('hidden');
    }
  }

  chatMessages.addEventListener('scroll', () => {
    scrollBottomBtn.classList.toggle('hidden', isNearBottom());
  });

  scrollBottomBtn.addEventListener('click', () => scrollToBottom(true));

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function addSystemMessage(text, type = '') {
    const el = document.createElement('div');
    el.className = `system-msg ${type}`.trim();
    el.textContent = text;
    chatMessages.appendChild(el);
    scrollToBottom(true);
  }

  // ============================================================
  // SAVE CHAT TRANSCRIPT (.TXT, CLIENT-SIDE ONLY)
  // ============================================================
  saveChatBtn.addEventListener('click', () => {
    if (transcript.length === 0) return;
    const lines = [
      'StrangerLink — Chat Transcript',
      '================================',
      ...transcript.map((item) => `[${formatTime(item.ts)}] ${item.from === myUid ? 'You' : 'Stranger'}: ${item.unsent ? '(message unsent)' : item.text}`),
      '',
      'Saved locally on your device.'
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `strangerlink-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Chat saved as .txt');
  });

  // ============================================================
  // ICEBREAKER BUTTON
  // ============================================================
  icebreakerBtn.addEventListener('click', () => {
    if (chatState !== 'connected') return;
    let idx = Math.floor(Math.random() * ICEBREAKERS.length);
    if (idx === lastIcebreakerIdx) idx = (idx + 1) % ICEBREAKERS.length;
    lastIcebreakerIdx = idx;
    messageInput.value = ICEBREAKERS[idx];
    messageInput.focus();
  });

  // ============================================================
  // REPLY / REACT / COPY / UNSEND POPOVER
  // ============================================================
  function setReply(msg) {
    replyingTo = { id: msg.id, from: msg.from, text: msg.text };
    replyPreviewSender.textContent = msg.from === myUid ? 'Replying to Yourself' : 'Replying to Stranger';
    replyPreviewText.textContent = msg.text;
    replyPreview.classList.remove('hidden');
    messageInput.focus();
  }

  function clearReply() {
    replyingTo = null;
    replyPreview.classList.add('hidden');
    replyPreviewText.textContent = '';
  }

  replyCancelBtn.addEventListener('click', clearReply);

  function openActionPopover(msgData, anchorEl) {
    if (chatState !== 'connected' || msgData.unsent) return;
    activeActionMsg = msgData;
    actionUnsendBtn.classList.toggle('hidden', msgData.from !== myUid);
    actionBackdrop.classList.remove('hidden');

    const rect = anchorEl.getBoundingClientRect();
    const popW = 260;
    const popH = msgData.from === myUid ? 186 : 146;

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(12, Math.min(window.innerWidth - popW - 12, left));

    let top = rect.top - popH - 8;
    if (top < 64) {
      top = Math.min(window.innerHeight - popH - 16, rect.bottom + 8);
    }

    actionPopover.style.left = `${left}px`;
    actionPopover.style.top = `${top}px`;
  }

  function closeActionPopover() {
    activeActionMsg = null;
    actionBackdrop.classList.add('hidden');
  }

  actionBackdrop.addEventListener('click', (e) => {
    if (e.target === actionBackdrop) closeActionPopover();
  });

  document.querySelectorAll('.emoji-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeActionMsg || !currentRoomId) return;
      toggleReaction(activeActionMsg.id, btn.dataset.emoji);
      closeActionPopover();
    });
  });

  actionReplyBtn.addEventListener('click', () => {
    if (activeActionMsg) setReply(activeActionMsg);
    closeActionPopover();
  });

  actionCopyBtn.addEventListener('click', async () => {
    if (!activeActionMsg) return;
    try {
      await navigator.clipboard.writeText(activeActionMsg.text);
      showToast('Copied to clipboard');
    } catch (_) {
      showToast('Could not copy');
    }
    closeActionPopover();
  });

  actionUnsendBtn.addEventListener('click', () => {
    if (!activeActionMsg || !currentRoomId || activeActionMsg.from !== myUid) return;
    db.ref(`rooms/${currentRoomId}/messages/${activeActionMsg.id}`).update({
      text: 'This message was unsent',
      unsent: true,
      reactions: null
    }).catch(() => {});
    showToast('Message unsent');
    closeActionPopover();
  });

  function toggleReaction(msgId, emoji) {
    if (!currentRoomId || !msgId) return;
    const entry = msgElements.get(msgId);
    const currentMine = entry && entry.data.reactions ? entry.data.reactions[myUid] : null;
    const ref = db.ref(`rooms/${currentRoomId}/messages/${msgId}/reactions/${myUid}`);
    if (currentMine === emoji) {
      ref.remove().catch(() => {});
    } else {
      ref.set(emoji).catch(() => {});
      playSound('react');
    }
  }

  function renderReactions(reactionsEl, reactionsObj, msgId) {
    reactionsEl.innerHTML = '';
    if (!reactionsObj || typeof reactionsObj !== 'object') return;

    const counts = {};
    let myEmoji = null;
    Object.entries(reactionsObj).forEach(([uid, emoji]) => {
      if (!emoji) return;
      counts[emoji] = (counts[emoji] || 0) + 1;
      if (uid === myUid) myEmoji = emoji;
    });

    Object.entries(counts).forEach(([emoji, count]) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `reaction-pill${myEmoji === emoji ? ' mine' : ''}`;
      pill.textContent = count > 1 ? `${emoji} ${count}` : emoji;
      pill.addEventListener('click', () => toggleReaction(msgId, emoji));
      reactionsEl.appendChild(pill);
    });
  }

  function addChatBubble(msgId, msgData) {
    const isMe = msgData.from === myUid;
    const sender = isMe ? 'me' : 'stranger';

    const row = document.createElement('div');
    row.className = `msg-row ${sender}`;
    row.dataset.msgId = msgId;

    const wrap = document.createElement('div');
    wrap.className = 'msg-bubble-wrap';

    const bubble = document.createElement('div');
    bubble.className = `msg-bubble${msgData.unsent ? ' unsent' : ''}`;

    if (msgData.replyTo && msgData.replyTo.text && !msgData.unsent) {
      const quote = document.createElement('div');
      quote.className = 'reply-quote';
      const qSender = document.createElement('span');
      qSender.className = 'reply-quote-sender';
      qSender.textContent = msgData.replyTo.from === myUid ? 'You' : 'Stranger';
      const qText = document.createElement('span');
      qText.className = 'reply-quote-text';
      qText.textContent = msgData.replyTo.text;
      quote.appendChild(qSender);
      quote.appendChild(qText);
      bubble.appendChild(quote);
    }

    const textEl = document.createElement('div');
    textEl.textContent = msgData.text;
    bubble.appendChild(textEl);

    bubble.addEventListener('click', (e) => {
      if (chatState !== 'connected') return;
      const latest = msgElements.get(msgId);
      if (latest && latest.data.unsent) return;
      e.stopPropagation();
      openActionPopover(latest ? latest.data : msgData, bubble);
    });

    bubble.addEventListener('contextmenu', (e) => {
      if (chatState !== 'connected') return;
      const latest = msgElements.get(msgId);
      if (latest && latest.data.unsent) return;
      e.preventDefault();
      openActionPopover(latest ? latest.data : msgData, bubble);
    });

    wrap.appendChild(bubble);

    const reactionsEl = document.createElement('div');
    reactionsEl.className = 'msg-reactions';
    renderReactions(reactionsEl, msgData.reactions, msgId);

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const timeSpan = document.createElement('span');
    timeSpan.textContent = `${isMe ? 'You' : 'Stranger'} • ${formatTime(msgData.ts)}`;
    meta.appendChild(timeSpan);

    let seenEl = null;
    if (isMe) {
      seenEl = document.createElement('span');
      seenEl.className = `seen-tick${msgData.seen ? ' is-seen' : ''}`;
      seenEl.textContent = msgData.seen ? '✓✓' : '✓';
      meta.appendChild(seenEl);
    }

    row.appendChild(wrap);
    row.appendChild(reactionsEl);
    row.appendChild(meta);
    chatMessages.appendChild(row);

    msgElements.set(msgId, { row, bubble, textEl, reactionsEl, seenEl, data: msgData });
    transcript.push({ id: msgId, from: msgData.from, text: msgData.text, ts: msgData.ts, unsent: Boolean(msgData.unsent) });
    if (transcript.length > 0) saveChatBtn.classList.remove('hidden');

    scrollToBottom(isMe);
  }

  function resetSkipConfirm() {
    skipConfirmPending = false;
    clearTimeout(skipConfirmTimer);
    skipBtn.classList.remove('confirm');
    skipBtn.textContent = chatState === 'ended' ? 'New' : 'Next';
  }

  // ============================================================
  // MATCHMAKING & ROOM MANAGEMENT
  // ============================================================
  function getSharedInterests(a, b) {
    const setB = new Set(Array.isArray(b) ? b : []);
    return (Array.isArray(a) ? a : []).filter((tag) => setB.has(tag));
  }

  function leaveQueue() {
    clearTimeout(searchRetryTimer);
    searchRetryTimer = null;
    isMatching = false;
    if (queueWatchRef && queueWatchCb) {
      try { queueWatchRef.off('value', queueWatchCb); } catch (_) {}
      queueWatchRef = null;
      queueWatchCb = null;
    }
    if (queueRef) {
      try { queueRef.onDisconnect().cancel(); } catch (_) {}
      queueRef.remove().catch(() => {});
      queueRef = null;
    }
  }

  function cleanupRoom(notifyEnd = false) {
    stopChatTimer();
    roomListeners.forEach(({ ref, event, cb }) => {
      try { ref.off(event, cb); } catch (_) {}
    });
    roomListeners = [];

    if (currentRoomId) {
      const roomRef = db.ref(`rooms/${currentRoomId}`);
      try { roomRef.child('meta/endedBy').onDisconnect().cancel(); } catch (_) {}
      if (notifyEnd) {
        roomRef.child('meta/endedBy').set(myUid).catch(() => {});
        setTimeout(() => {
          roomRef.remove().catch(() => {});
        }, 1200);
      }
      currentRoomId = null;
      currentPartnerUid = null;
    }
  }

  async function processQueueSnapshot(snap) {
    if (chatState !== 'searching' || isMatching) return;

    const candidates = [];
    snap.forEach((child) => {
      const val = child.val();
      if (!val || !val.uid || val.uid === myUid) return;
      if (blockedUids.has(val.uid)) return;
      candidates.push(val);
    });

    if (candidates.length === 0) return;

    const waitedMs = Date.now() - searchStartedAt;
    let chosen = null;
    let bestShared = [];

    for (const c of candidates) {
      const shared = getSharedInterests(interests, c.interests);
      if (shared.length > bestShared.length) {
        bestShared = shared;
        chosen = c;
      } else if (!chosen && (interests.length === 0 || waitedMs > 2500)) {
        chosen = c;
      }
    }

    if (!chosen) return;

    if (myUid < chosen.uid) {
      clearTimeout(searchRetryTimer);
      searchRetryTimer = setTimeout(() => {
        if (chatState === 'searching' && !isMatching) {
          db.ref(`queue/${selectedRegion}`).once('value').then((s) => processQueueSnapshot(s)).catch(() => {});
        }
      }, 3000);
      return;
    }

    isMatching = true;
    try {
      const roomId = 'r_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      const roomRef = db.ref(`rooms/${roomId}`);

      await Promise.all([
        db.ref(`queue/${selectedRegion}/${chosen.uid}`).remove(),
        db.ref(`queue/${selectedRegion}/${myUid}`).remove()
      ]);

      if (chatState !== 'searching') {
        isMatching = false;
        return;
      }

      await roomRef.child('meta').set({
        createdAt: firebase.database.ServerValue.TIMESTAMP,
        region: selectedRegion,
        sharedInterests: bestShared,
        endedBy: null
      });

      await db.ref(`invites/${chosen.uid}`).set({
        roomId,
        from: myUid,
        region: selectedRegion,
        sharedInterests: bestShared,
        ts: firebase.database.ServerValue.TIMESTAMP
      });

      leaveQueue();
      joinRoom(roomId, chosen.uid, selectedRegion, bestShared);
    } catch (err) {
      console.error('Match error:', err);
      isMatching = false;
    }
  }

  function joinRoom(roomId, partnerUid, region, sharedInterests) {
    cleanupRoom(false);
    currentRoomId = roomId;
    currentPartnerUid = partnerUid;
    chatState = 'connected';
    isTypingSent = false;

    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.remove('hidden');
    setComposerEnabled(true);
    startChatTimer();

    const regionLabel = region === 'BD' ? 'Only Bangladesh' : 'Global';
    setStatus(
      'connected',
      'Connected with a stranger',
      sharedInterests.length > 0 ? `Shared: ${sharedInterests.join(', ')}` : `Region: ${regionLabel}`
    );
    addSystemMessage("Connected on StrangerLink. Tap any message to reply, react, copy or unsend.");
    if (sharedInterests.length > 0) {
      addSystemMessage(`You both like: ${sharedInterests.join(', ')}`);
    }
    playSound('match');

    const roomRef = db.ref(`rooms/${roomId}`);
    roomRef.child('meta/endedBy').onDisconnect().set(myUid);

    const msgRef = roomRef.child('messages');
    const onMsg = (snap) => {
      const m = snap.val();
      const id = snap.key;
      if (!m || !m.text) return;
      const msgData = { id, ...m };
      addChatBubble(id, msgData);
      if (m.from !== myUid) {
        typingIndicator.classList.add('hidden');
        playSound('receive');
        // Mark as seen immediately
        if (!m.seen) {
          msgRef.child(`${id}/seen`).set(true).catch(() => {});
        }
      }
    };
    msgRef.on('child_added', onMsg);
    roomListeners.push({ ref: msgRef, event: 'child_added', cb: onMsg });

    const onMsgChanged = (snap) => {
      const m = snap.val();
      const id = snap.key;
      const entry = msgElements.get(id);
      if (!entry || !m) return;

      const prevCount = entry.data.reactions ? Object.keys(entry.data.reactions).length : 0;
      const newCount = m.reactions ? Object.keys(m.reactions).length : 0;
      entry.data = { id, ...m };

      if (m.unsent) {
        entry.bubble.classList.add('unsent');
        entry.bubble.innerHTML = '';
        const t = document.createElement('div');
        t.textContent = 'This message was unsent';
        entry.bubble.appendChild(t);
        entry.reactionsEl.innerHTML = '';
        const tr = transcript.find((x) => x.id === id);
        if (tr) tr.unsent = true;
      } else {
        renderReactions(entry.reactionsEl, m.reactions, id);
        if (newCount > prevCount) playSound('react');
      }

      if (entry.seenEl && m.seen) {
        entry.seenEl.textContent = '✓✓';
        entry.seenEl.classList.add('is-seen');
      }
    };
    msgRef.on('child_changed', onMsgChanged);
    roomListeners.push({ ref: msgRef, event: 'child_changed', cb: onMsgChanged });

    const typingRef = roomRef.child(`typing/${partnerUid}`);
    const onTyping = (snap) => {
      if (chatState !== 'connected') return;
      const isNowTyping = snap.val() === true;
      typingIndicator.classList.toggle('hidden', !isNowTyping);
      if (isNowTyping) {
        playSound('typing');
        scrollToBottom(false);
      }
    };
    typingRef.on('value', onTyping);
    roomListeners.push({ ref: typingRef, event: 'value', cb: onTyping });

    const endedRef = roomRef.child('meta/endedBy');
    const onEnded = (snap) => {
      const who = snap.val();
      if (!who || chatState !== 'connected') return;
      if (who !== myUid) {
        endUiAsDisconnected('stranger_left');
      }
    };
    endedRef.on('value', onEnded);
    roomListeners.push({ ref: endedRef, event: 'value', cb: onEnded });
  }

  function endUiAsDisconnected(reason) {
    cleanupRoom(false);
    chatState = 'ended';
    isTypingSent = false;
    clearReply();
    closeActionPopover();
    typingIndicator.classList.add('hidden');
    reportBtn.classList.add('hidden');
    setComposerEnabled(false);
    resetSkipConfirm();
    playSound('end');

    if (reason === 'stranger_left') {
      setStatus('ended', 'Stranger disconnected', 'Tap "New" to meet someone else');
      addSystemMessage('Stranger has disconnected. Tap "New" to start another chat.');
    } else if (reason === 'reported') {
      setStatus('ended', 'Stranger reported & blocked', 'You will not be matched again');
      addSystemMessage('Report submitted. This user has been blocked for this session.', 'warning');
    } else {
      setStatus('ended', 'Chat ended', 'Tap "New" to start again');
      addSystemMessage('You ended the chat.');
    }
  }

  async function startSearch() {
    if (interestInput.value.trim()) {
      addInterest(interestInput.value);
      interestInput.value = '';
    }
    cleanupRoom(true);
    leaveQueue();

    chatState = 'searching';
    searchStartedAt = Date.now();
    resetSkipConfirm();
    clearMessages();
    showChatView();
    reportBtn.classList.add('hidden');
    typingIndicator.classList.add('hidden');
    setComposerEnabled(false);

    const regionLabel = selectedRegion === 'BD' ? 'Only Bangladesh' : 'Global';
    setStatus('searching', 'Looking for a stranger...', `Region: ${regionLabel}`);
    addSystemMessage(
      interests.length > 0
        ? `Searching for someone interested in ${interests.join(', ')}...`
        : `Searching for a random stranger (${regionLabel})...`
    );

    queueRef = db.ref(`queue/${selectedRegion}/${myUid}`);
    queueRef.onDisconnect().remove();
    await queueRef.set({
      uid: myUid,
      region: selectedRegion,
      interests,
      joinedAt: firebase.database.ServerValue.TIMESTAMP
    });

    queueWatchRef = db.ref(`queue/${selectedRegion}`);
    queueWatchCb = (snap) => {
      processQueueSnapshot(snap).catch(() => {});
    };
    queueWatchRef.on('value', queueWatchCb);

    if (interests.length > 0) {
      searchRetryTimer = setTimeout(() => {
        if (chatState === 'searching' && !isMatching) {
          db.ref(`queue/${selectedRegion}`).once('value').then((s) => processQueueSnapshot(s)).catch(() => {});
        }
      }, 2600);
    }
  }

  // ============================================================
  // UI EVENTS
  // ============================================================
  startBtn.addEventListener('click', () => {
    if (!ageConfirm.checked) {
      lobbyError.textContent = 'Please confirm that you are 18+ to start chatting.';
      lobbyError.classList.remove('hidden');
      return;
    }
    lobbyError.classList.add('hidden');
    getAudioCtx();
    startSearch();
  });

  function handleSkipAction() {
    if (chatState === 'searching') {
      leaveQueue();
      showLobby();
      return;
    }
    if (chatState === 'ended') {
      startSearch();
      return;
    }
    if (chatState === 'connected') {
      if (!skipConfirmPending) {
        skipConfirmPending = true;
        skipBtn.classList.add('confirm');
        skipBtn.textContent = 'Sure?';
        skipConfirmTimer = setTimeout(() => resetSkipConfirm(), 3000);
      } else {
        resetSkipConfirm();
        startSearch();
      }
    }
  }

  skipBtn.addEventListener('click', handleSkipAction);

  endBtn.addEventListener('click', () => {
    leaveQueue();
    cleanupRoom(true);
    playSound('end');
    showLobby();
  });

  document.getElementById('brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    if (chatState !== 'lobby') {
      leaveQueue();
      cleanupRoom(true);
      showLobby();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !chatView.classList.contains('hidden')) {
      if (!actionBackdrop.classList.contains('hidden')) {
        closeActionPopover();
        return;
      }
      if (!reportModal.classList.contains('hidden')) {
        reportModal.classList.add('hidden');
        return;
      }
      if (!safetyModal.classList.contains('hidden')) {
        safetyModal.classList.add('hidden');
        return;
      }
      if (replyingTo) {
        clearReply();
        return;
      }
      handleSkipAction();
    }
  });

  // Send message
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (chatState !== 'connected' || !currentRoomId) return;

    const now = Date.now();
    if (now - lastSentAt < 450) {
      addSystemMessage('Slow down! You are sending messages too fast.', 'warning');
      return;
    }

    const check = moderateMessage(messageInput.value);
    if (!check.ok) {
      addSystemMessage(check.reason, 'warning');
      return;
    }

    lastSentAt = now;
    const payload = {
      from: myUid,
      text: check.text,
      seen: false,
      ts: firebase.database.ServerValue.TIMESTAMP
    };

    if (replyingTo) {
      payload.replyTo = {
        id: replyingTo.id,
        from: replyingTo.from,
        text: replyingTo.text.slice(0, 140)
      };
      clearReply();
    }

    db.ref(`rooms/${currentRoomId}/messages`).push(payload);
    playSound('send');

    messageInput.value = '';
    if (isTypingSent) {
      isTypingSent = false;
      db.ref(`rooms/${currentRoomId}/typing/${myUid}`).set(false);
    }
  });

  // Typing indicator
  messageInput.addEventListener('input', () => {
    if (chatState !== 'connected' || !currentRoomId) return;
    if (!isTypingSent) {
      isTypingSent = true;
      db.ref(`rooms/${currentRoomId}/typing/${myUid}`).set(true);
    }
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      if (isTypingSent && currentRoomId) {
        isTypingSent = false;
        db.ref(`rooms/${currentRoomId}/typing/${myUid}`).set(false);
      }
    }, 1200);
  });

  // Report modal
  reportBtn.addEventListener('click', () => reportModal.classList.remove('hidden'));
  reportCancel.addEventListener('click', () => reportModal.classList.add('hidden'));
  reportSubmit.addEventListener('click', () => {
    const selected = document.querySelector('input[name="reason"]:checked');
    const reason = selected ? selected.value : 'Inappropriate behavior';
    if (currentPartnerUid) {
      blockedUids.add(currentPartnerUid);
      db.ref('reports').push({
        reporter: myUid,
        reported: currentPartnerUid,
        reason,
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    }
    reportModal.classList.add('hidden');
    cleanupRoom(true);
    endUiAsDisconnected('reported');
  });

  // Safety modal
  safetyBtn.addEventListener('click', () => safetyModal.classList.remove('hidden'));
  safetyClose.addEventListener('click', () => safetyModal.classList.add('hidden'));
  [reportModal, safetyModal].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });

  window.addEventListener('beforeunload', () => {
    leaveQueue();
    cleanupRoom(true);
  });
})();
