(() => {
  'use strict';

  const socket = io();

  // State
  let selectedRegion = 'BD';
  let interests = [];
  let chatState = 'lobby'; // 'lobby' | 'searching' | 'connected' | 'ended'
  let skipConfirmPending = false;
  let skipConfirmTimer = null;
  let typingTimeout = null;
  let isTypingSent = false;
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

  // Subtle Web Audio ping for incoming messages / matches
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
    } catch (_) {
      // Ignore autoplay errors
    }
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

  // Interests tags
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
    btn.addEventListener('click', () => {
      addInterest(btn.dataset.tag);
    });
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
    if (enabled) {
      messageInput.focus();
    }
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

  function startSearch() {
    if (interestInput.value.trim()) {
      addInterest(interestInput.value);
      interestInput.value = '';
    }
    chatState = 'searching';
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

    socket.emit('find_stranger', {
      region: selectedRegion,
      interests
    });
  }

  // Start chatting button
  startBtn.addEventListener('click', () => {
    if (!ageConfirm.checked) {
      lobbyError.textContent = 'Please confirm that you are 18+ to start chatting.';
      lobbyError.classList.remove('hidden');
      return;
    }
    lobbyError.classList.add('hidden');
    startSearch();
  });

  // 2-step Next / Skip button
  function handleSkipAction() {
    if (chatState === 'searching') {
      socket.emit('cancel_search');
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
    socket.emit('end_chat');
    showLobby();
  });

  document.getElementById('brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    if (chatState !== 'lobby') {
      socket.emit('end_chat');
      showLobby();
    }
  });

  // Esc key shortcut to skip
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && chatView && !chatView.classList.contains('hidden')) {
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
    if (chatState !== 'connected') return;
    const text = messageInput.value.trim();
    if (!text) return;

    socket.emit('send_message', { text });
    messageInput.value = '';
    if (isTypingSent) {
      isTypingSent = false;
      socket.emit('stop_typing');
    }
  });

  // Typing indicator
  messageInput.addEventListener('input', () => {
    if (chatState !== 'connected') return;
    if (!isTypingSent) {
      isTypingSent = true;
      socket.emit('typing');
    }
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
      if (isTypingSent) {
        isTypingSent = false;
        socket.emit('stop_typing');
      }
    }, 1200);
  });

  // Report modal
  reportBtn.addEventListener('click', () => {
    reportModal.classList.remove('hidden');
  });
  reportCancel.addEventListener('click', () => {
    reportModal.classList.add('hidden');
  });
  reportSubmit.addEventListener('click', () => {
    const selected = document.querySelector('input[name="reason"]:checked');
    const reason = selected ? selected.value : 'Inappropriate behavior';
    socket.emit('report_stranger', { reason });
    reportModal.classList.add('hidden');
  });

  // Safety modal
  safetyBtn.addEventListener('click', () => safetyModal.classList.remove('hidden'));
  safetyClose.addEventListener('click', () => safetyModal.classList.add('hidden'));
  [reportModal, safetyModal].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });

  // ==================== SOCKET LISTENERS ====================
  socket.on('online_count', (data) => {
    if (data && typeof data.count === 'number') {
      onlineCountEl.textContent = data.count;
    }
  });

  socket.on('matched', (data) => {
    chatState = 'connected';
    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.remove('hidden');
    setComposerEnabled(true);

    const regionLabel = data.region === 'BD' ? 'Only Bangladesh' : 'Global';
    const shared = Array.isArray(data.sharedInterests) ? data.sharedInterests : [];
    setStatus(
      'connected',
      'Connected with a stranger',
      shared.length > 0 ? `Shared: ${shared.join(', ')}` : `Region: ${regionLabel}`
    );

    addSystemMessage("You're now chatting with a random stranger. Say hi!");
    if (shared.length > 0) {
      addSystemMessage(`You both like: ${shared.join(', ')}`);
    }
    playPing(740, 0.1);
  });

  socket.on('message_sent', (data) => {
    addChatBubble('me', data.text, data.timestamp);
  });

  socket.on('receive_message', (data) => {
    typingIndicator.classList.add('hidden');
    addChatBubble('stranger', data.text, data.timestamp);
    playPing(520, 0.08);
  });

  socket.on('stranger_typing', () => {
    if (chatState === 'connected') {
      typingIndicator.classList.remove('hidden');
      scrollToBottom();
    }
  });

  socket.on('stranger_stop_typing', () => {
    typingIndicator.classList.add('hidden');
  });

  socket.on('system_notice', (data) => {
    addSystemMessage(data.text, data.type || '');
  });

  socket.on('chat_ended', (data) => {
    if (chatState === 'lobby') return;
    chatState = 'ended';
    isTypingSent = false;
    typingIndicator.classList.add('hidden');
    reportBtn.classList.add('hidden');
    setComposerEnabled(false);
    resetSkipConfirm();

    if (data && data.reason === 'stranger_left') {
      setStatus('ended', 'Stranger disconnected', 'Tap "New" to meet someone else');
      addSystemMessage('Stranger has disconnected. Tap "New" to start another chat.');
    } else {
      setStatus('ended', 'Chat ended', 'Tap "New" to start again');
      addSystemMessage('You ended the chat.');
    }
  });

  socket.on('reported_confirmed', () => {
    chatState = 'ended';
    typingIndicator.classList.add('hidden');
    reportBtn.classList.add('hidden');
    setComposerEnabled(false);
    resetSkipConfirm();
    setStatus('ended', 'Stranger reported & blocked', 'You will not be matched again');
    addSystemMessage('Report submitted. This user has been blocked for this session.', 'warning');
  });
})();
