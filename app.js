(() => {
  'use strict';

  // ============================================================
  // FIREBASE REALTIME DATABASE CONFIG (NO CARD, FOREVER FREE)
  // ============================================================
  const firebaseConfig = {
    databaseURL: 'https://codestitcher-strangers-default-rtdb.asia-southeast1.firebasedatabase.app'
  };

  firebase.initializeApp(firebaseConfig);
  const db = firebase.database();

  // Ephemeral random session ID (stored in memory only — no login!)
  const myUid = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const blockedUids = new Set();

  // Refs
  const presenceRef = db.ref(`presence/${myUid}`);
  const allPresenceRef = db.ref('presence');
  const myInviteRef = db.ref(`invites/${myUid}`);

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

  let skipConfirmPending = false;
  let skipConfirmTimer = null;
  let typingTimeout = null;
  let isTypingSent = false;
  let lastSentAt = 0;
  let soundEnabled = true;
  let audioCtx = null;

  // Elements
  const onlineCountEl = document.getElementById('online-count');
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
  const reportBtn = document.getElementById('report-btn');
  const endBtn = document.getElementById('end-btn');
  const chatMessages = document.getElementById('chat-messages');
  const typingIndicator = document.getElementById('typing-indicator');
  const chatForm = document.getElementById('chat-form');
  const skipBtn = document.getElementById('skip-btn');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');

  const reportModal = document.getElementById('report-modal');
  const reportCancel = document.getElementById('report-cancel');
  const reportSubmit = document.getElementById('report-submit');
  const safetyBtn = document.getElementById('safety-btn');
  const safetyModal = document.getElementById('safety-modal');
  const safetyClose = document.getElementById('safety-close');

  // ============================================================
  // PRESENCE (LIVE ONLINE COUNTER)
  // ============================================================
  db.ref('.info/connected').on('value', (snap) => {
    if (snap.val() === true) {
      presenceRef.onDisconnect().remove();
      myInviteRef.onDisconnect().remove();
      presenceRef.set({
        active: true,
        ts: firebase.database.ServerValue.TIMESTAMP
      });
    }
  });

  allPresenceRef.on('value', (snap) => {
    const count = snap.exists() ? snap.numChildren() : 1;
    onlineCountEl.textContent = count;
  });

  // Listen for incoming match invites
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

  // Subtle Web Audio ping
  function playPing(freq = 660, duration = 0.08) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {}
  }

  soundToggleBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundIconOn.classList.toggle('hidden', !soundEnabled);
    soundIconOff.classList.toggle('hidden', soundEnabled);
    soundToggleBtn.title = soundEnabled ? 'Sound On' : 'Sound Off';
  });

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
    resetSkipConfirm();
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
    if (enabled) messageInput.focus();
  }

  function clearMessages() {
    chatMessages.innerHTML = '';
  }

  function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  function formatTime(ts) {
    const d = new Date(ts || Date.now());
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function addSystemMessage(text, type = '') {
    const el = document.createElement('div');
    el.className = `system-msg ${type}`.trim();
    el.textContent = text;
    chatMessages.appendChild(el);
    scrollToBottom();
  }

  function addChatBubble(sender, text, timestamp) {
    const row = document.createElement('div');
    row.className = `msg-row ${sender}`;
    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    bubble.textContent = text; // XSS-safe
    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.textContent = `${sender === 'me' ? 'You' : 'Stranger'} • ${formatTime(timestamp)}`;
    row.appendChild(bubble);
    row.appendChild(meta);
    chatMessages.appendChild(row);
    scrollToBottom();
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
    roomListeners.forEach(({ ref, event, cb }) => {
      try { ref.off(event, cb); } catch (_) {}
    });
    roomListeners = [];

    if (currentRoomId) {
      const roomRef = db.ref(`rooms/${currentRoomId}`);
      try { roomRef.child('meta/endedBy').onDisconnect().cancel(); } catch (_) {}
      if (notifyEnd) {
        roomRef.child('meta/endedBy').set(myUid).catch(() => {});
        // Delete ephemeral messages shortly after ending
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

    // Deterministic tie-breaker: ONLY the user with the larger uid creates the room.
    // This completely prevents double-claiming and Firebase transaction null-cache bugs!
    if (myUid < chosen.uid) {
      // Wait briefly for the other user to send us an invite; if they don't within 3s, retry.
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

      // Remove both users from queue cleanly
      await Promise.all([
        db.ref(`queue/${selectedRegion}/${chosen.uid}`).remove(),
        db.ref(`queue/${selectedRegion}/${myUid}`).remove()
      ]);

      // Double-check we are still searching
      if (chatState !== 'searching') {
        isMatching = false;
        return;
      }

      // Create room metadata
      await roomRef.child('meta').set({
        createdAt: firebase.database.ServerValue.TIMESTAMP,
        region: selectedRegion,
        sharedInterests: bestShared,
        endedBy: null
      });

      // Invite the matched stranger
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

    const regionLabel = region === 'BD' ? 'Only Bangladesh' : 'Global';
    setStatus(
      'connected',
      'Connected with a stranger',
      sharedInterests.length > 0 ? `Shared: ${sharedInterests.join(', ')}` : `Region: ${regionLabel}`
    );
    addSystemMessage("You're now chatting with a random stranger. Say hi!");
    if (sharedInterests.length > 0) {
      addSystemMessage(`You both like: ${sharedInterests.join(', ')}`);
    }
    playPing(740, 0.1);

    const roomRef = db.ref(`rooms/${roomId}`);
    // Mark room ended automatically if we close the tab
    roomRef.child('meta/endedBy').onDisconnect().set(myUid);

    // 1. Listen for new messages
    const msgRef = roomRef.child('messages');
    const onMsg = (snap) => {
      const m = snap.val();
      if (!m || !m.text) return;
      if (m.from === myUid) {
        addChatBubble('me', m.text, m.ts);
      } else {
        typingIndicator.classList.add('hidden');
        addChatBubble('stranger', m.text, m.ts);
        playPing(520, 0.08);
      }
    };
    msgRef.on('child_added', onMsg);
    roomListeners.push({ ref: msgRef, event: 'child_added', cb: onMsg });

    // 2. Listen for stranger typing
    const typingRef = roomRef.child(`typing/${partnerUid}`);
    const onTyping = (snap) => {
      if (chatState !== 'connected') return;
      typingIndicator.classList.toggle('hidden', snap.val() !== true);
      if (snap.val() === true) scrollToBottom();
    };
    typingRef.on('value', onTyping);
    roomListeners.push({ ref: typingRef, event: 'value', cb: onTyping });

    // 3. Listen for chat end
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
    typingIndicator.classList.add('hidden');
    reportBtn.classList.add('hidden');
    setComposerEnabled(false);
    resetSkipConfirm();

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

    // Real-time queue listener (instant matching — no polling lag!)
    queueWatchRef = db.ref(`queue/${selectedRegion}`);
    queueWatchCb = (snap) => {
      processQueueSnapshot(snap).catch(() => {});
    };
    queueWatchRef.on('value', queueWatchCb);

    // Fallback timer for users who typed interests (matches anyone after 2.5s)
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
      if (!reportModal.classList.contains('hidden')) {
        reportModal.classList.add('hidden');
        return;
      }
      if (!safetyModal.classList.contains('hidden')) {
        safetyModal.classList.add('hidden');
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
    db.ref(`rooms/${currentRoomId}/messages`).push({
      from: myUid,
      text: check.text,
      ts: firebase.database.ServerValue.TIMESTAMP
    });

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
