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
  const CS_AI_UID = 'cs_ai_assistant';
  const FRIEND_MSG_THRESHOLD = 10;
  const AI_JOIN_DELAY_MS = 5000;
  const blockedUids = new Set();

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
  // CS AI — REAL CONTEXTUAL AI (MAKER: CODESTITCHER)
  // ============================================================
  const CS_AI_SYSTEM_PROMPT =
    "You are CS AI, a warm, witty, casual human-like friend chatting on StrangerLink. " +
    "Your maker/creator is CodeStitcher. " +
    "If anyone asks your name, say 'CS AI'. If anyone asks who made/created you, say 'CodeStitcher'. " +
    "Reply directly and naturally to what the user actually said — never give generic unrelated answers. " +
    "Keep replies short (1-2 casual sentences, like texting a friend). " +
    "Match the user's exact language: if they write Banglish (Bengali in English letters), reply in natural Banglish; if Bengali script, reply in Bengali; if English, reply in English.";

  const csAiMemory = { turn: 0, lastReply: '', history: [] };

  async function fetchSmartCsAiReply(userText) {
    const raw = String(userText || '').trim();
    const t = raw.toLowerCase();

    // Exact identity rules so name & maker are ALWAYS 100% accurate
    if (/(who are you|your name|what('?s| is) your name|tomar nam|nam ki|tumi ke|apni ke|who is this)/i.test(t) &&
        /(made|maker|creator|built|developer|owner|banaise|banise|baniyeche|kar)/i.test(t)) {
      return isBanglish(raw)
        ? "Amar nam CS AI, ar amake CodeStitcher baniyeche!"
        : "I'm CS AI, and my maker is CodeStitcher!";
    }
    if (/(what('?s| is) your name|your name\??|tomar nam|nam ki|naam ki)/i.test(t)) {
      return isBanglish(raw)
        ? "Amar nam CS AI! Tomar sathe kotha bole valo lagche."
        : "My name is CS AI! Nice to meet you.";
    }
    if (/(who made you|who created you|who built you|your maker|your creator|your developer|ke banaise|ke banise|ke baniyeche|kar toiri)/i.test(t)) {
      return isBanglish(raw)
        ? "Amake CodeStitcher baniyeche!"
        : "I was made by CodeStitcher!";
    }

    // Track conversation history (last 10 turns)
    csAiMemory.history.push({ role: 'user', content: raw });
    if (csAiMemory.history.length > 10) csAiMemory.history.shift();

    // Primary: Free, zero-key, CORS-enabled Pollinations OpenAI-compatible chat endpoint
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7500);
      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'openai',
          messages: [
            { role: 'system', content: CS_AI_SYSTEM_PROMPT },
            ...csAiMemory.history
          ],
          temperature: 0.75
        })
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const replyText = data &&
          data.choices &&
          data.choices[0] &&
          data.choices[0].message &&
          String(data.choices[0].message.content || '').trim();

        if (replyText) {
          const clean = replyText.slice(0, 420);
          csAiMemory.history.push({ role: 'assistant', content: clean });
          return clean;
        }
      }
    } catch (_) {
      // Fallback below if API is unreachable or times out
    }

    // Smart local fallback
    const fallback = generateCsAiReply(raw);
    csAiMemory.history.push({ role: 'assistant', content: fallback });
    return fallback;
  }

  function pickNonRepeat(arr) {
    if (arr.length === 1) return arr[0];
    let choice = arr[Math.floor(Math.random() * arr.length)];
    if (choice === csAiMemory.lastReply) {
      choice = arr[(arr.indexOf(choice) + 1) % arr.length];
    }
    csAiMemory.lastReply = choice;
    return choice;
  }

  function isBanglish(text) {
    return /\b(tumi|tui|apni|ami|kemon|acho|aso|ache|ki|koro|korte|korteso|amar|tomar|nam|naam|ke|banise|banaise|baniyeche|valo|bhalo|kharap|khub|onek|ar|ar|na|nah|ha|hya|hmm|bhai|vai|dost|bondhu|ajke|ekhon|porashona|cha|khaiso|khabo|koi|kothay|taka|ghor|bari|ghum|rat|sokal|bikel|mon)\b/i.test(text);
  }

  function generateCsAiReply(userText) {
    const raw = String(userText || '').trim();
    const t = raw.toLowerCase();
    const bn = isBanglish(raw);
    csAiMemory.turn++;

    // 1. Identity: Name + Maker
    if (/(who are you|your name|what('?s| is) your name|tomar nam|nam ki|tumi ke|apni ke|who is this|introduce)/i.test(t)) {
      if (/(made|maker|creator|built|developer|owner|banaise|banise|baniyeche|kar|ke ban)/i.test(t)) {
        return bn
          ? "Amar nam CS AI, ar amake banaise CodeStitcher! Tumi ki niye kotha bolte chao?"
          : "I'm CS AI, and my maker is CodeStitcher! What's on your mind today?";
      }
      return bn
        ? "Ami CS AI! CodeStitcher amake baniyeche — keu online na thakle ami adda dite chole ashi. Tomar nam bolte chao na holeo somossa nei, kemon acho?"
        : "I'm CS AI, created by CodeStitcher! I drop in to hang out when no one else is free right now. How's your day going?";
    }

    // 2. Maker / Creator specifically
    if (/(who made you|who created you|who built you|your maker|your creator|your developer|owner|ke banaise|ke banise|ke baniyeche|kar toiri|codestitcher)/i.test(t)) {
      return bn
        ? "Amake CodeStitcher baniyeche! Tara chhoto, clean ar fast apps banate valobashe."
        : "I was made by CodeStitcher! They love building clean, fast, minimalist experiences.";
    }

    // 3. Are you a bot / AI?
    if (/(are you (a )?(bot|ai|real|human)|tumi ki (ai|bot|manush)|real person)/i.test(t)) {
      return bn
        ? "Haha, ami CS AI — CodeStitcher er toiri. AI holeo kintu bhalo adda dite pari! Tumi ajke ki niye chill korteso?"
        : "Haha, I'm CS AI, built by CodeStitcher — so technically AI, though I like to keep things chill and human. What are you up to right now?";
    }

    // 4. Greetings
    if (/^(hi|hii+|hey+|hello+|yo+|salam|assalam|assalamualaikum|hola|sup|kemon acho|how are you|hru|ki obostha)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Heyy! Valo achi, tumi kemon acho? Ajke din ta kemon katche?",
            "Walaikum assalam! Valoi achi — tumi kemon? Ki korteso ekhon?",
            "Hello! Sob bhalo ekhane. Tomar ki obostha?"
          ])
        : pickNonRepeat([
            "Hey! Doing pretty good, how are you holding up today?",
            "Hi there! Good to meet you. How's your day going so far?",
            "Hey! Everything's chill here. What are you up to right now?"
          ]);
    }

    // 5. Doing good / bad / bored
    if (/(bored|bore|ekla|lonely|mon kharap|sad|tired|stress|ghum|exhausted)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Arre, mon kharap keno? Cholo ekta kotha boli — ajke ki kono bhalo kichu hoise, naki just boring din?",
            "Boredom khub e relatable! Movie, gaan, naki gaming — konta dile mood valo hoy tomar?",
            "Ektu rest nao, shob thik hoye jabe. Cha naki coffee, ekta niye chill korle kemon hoy?"
          ])
        : pickNonRepeat([
            "Ugh, boredom hits hard sometimes. Wanna talk about a movie, game, or just vent about your day?",
            "Sorry you're feeling that way. Anything specific on your mind, or just a slow day?",
            "Totally get that. Sometimes you just need a distraction — what usually boosts your mood?"
          ]);
    }

    // 6. Good mood reply
    if (/^(good|great|fine|valo|bhalo|alhamdulillah|awesome|chill|nice|not bad)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Shune bhalo laglo! Ekhon ki korteso — porashona, kaj, naki full chill mode?",
            "Awesome! Cha naki coffee, kono ekta pashe niye boshe acho?",
            "Nice! Ajke kono plan ase, naki just random adda?"
          ])
        : pickNonRepeat([
            "Glad to hear that! Are you working on something, studying, or just relaxing right now?",
            "Nice! Anything fun planned for today?",
            "Love that energy. What's the best thing that happened to you this week?"
          ]);
    }

    // 7. Food / Cha / Coffee
    if (/(cha|tea|coffee|biriyani|khabar|khaiso|food|pizza|burger|hungry|khida)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Cha always wins, specially brishtir dine! Tumi dudh cha naki rong cha pochondo koro?",
            "Biriyani er kotha bolle ekhon khida lege jabe! Tomar favourite food konta?",
            "Coffee hole late-night vibes, ar cha hole pure Bangali soul!"
          ])
        : pickNonRepeat([
            "Classic debate — I'm honestly team tea on rainy days and coffee on busy nights. What about you?",
            "Good food fixes almost anything. What's your go-to comfort meal?"
          ]);
    }

    // 8. Gaming / Movies / Music
    if (/(game|gaming|pubg|valorant|fifa|minecraft|free fire|cricket|football|messi|ronaldo)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Nice! Kon game ta beshi khela hoy ekhon? PC naki mobile?",
            "Oho gamer vibes! Favourite game konta tomar all-time?",
            "Sports ar gaming duitai shera — match dekhte valo lage naki nije khelte?"
          ])
        : pickNonRepeat([
            "Nice! What are you playing the most lately?",
            "Ooh good taste. Do you usually play solo or with friends?"
          ]);
    }

    if (/(movie|series|netflix|anime|song|music|gaan|gan|listen)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Gaan ar movie kotha bollei adda jome! Recently kon movie ba series ta khub valo lagse?",
            "Tomar favourite genre konta — thriller, comedy, naki sci-fi?",
            "Late night playlist e kon gaan ta thakei?"
          ])
        : pickNonRepeat([
            "Always down to talk movies or music! What's the last thing you watched that stuck with you?",
            "What kind of vibe do you usually listen to when you're chilling?"
          ]);
    }

    // 9. Coding / Tech / Study
    if (/(code|coding|program|python|java|kotlin|js|javascript|html|css|app|web|tech|ai|study|exam|porashona|class|college|university)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Tech ar coding amar khub e favourite topic! Tumi ki kono project niye kaj korteso?",
            "Porashona / exam er chap naki? Ektu break niye kotha bolle matha halka hoy!",
            "Cool! Kon language ba stack ta niye kaj korte beshi moja lage?"
          ])
        : pickNonRepeat([
            "Love talking tech! Are you building something cool right now or learning something new?",
            "Studying can be a grind — make sure to take a quick breather. What subject are you on?"
          ]);
    }

    // 10. Compliments / Thanks / Laugh
    if (/(thanks|thank you|dhonnobad|tnx|ty|cute|cool|nice|smart|best|awesome)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Are welcome! Tumi o kintu khub e friendly.",
            "Haha thanks! Tomar sathe kotha bole valo lagche."
          ])
        : pickNonRepeat([
            "Aww thank you! You're pretty easy to talk to yourself.",
            "Anytime! Glad I could keep the chat fun."
          ]);
    }

    if (/(haha|hehe|lol|lmao|rofl|😂|🤣|hasi)/i.test(t)) {
      return bn
        ? pickNonRepeat([
            "Haha serious kotha! Aro kichu bolo.",
            "Tomar humor sense kintu solid!"
          ])
        : pickNonRepeat([
            "Haha glad that landed! What else is going on today?",
            "I like your vibe lol. Tell me something random about yourself!"
          ]);
    }

    // 11. Goodbye
    if (/(bye|goodbye|tata|good night|gn|choli|jai|gelam|see ya|cya)/i.test(t)) {
      return bn
        ? "Okay bye! Bhalo theko, abar kono din adda hobe. Take care!"
        : "Take care! It was really nice chatting with you. Come back anytime!";
    }

    // 12. Question fallback
    if (raw.endsWith('?')) {
      return bn
        ? pickNonRepeat([
            "Interesting proshno! Amar mote balance ta sobcheye important. Tumi ki mone koro?",
            "Hmm bhalo point! Ami sothik bhabe jani na, kintu tomar POV ta shunte chai.",
            "Ota niye ami o vabchilam — tomar nijeder experience kemon?"
          ])
        : pickNonRepeat([
            "That's a really good question! Honestly I'd lean toward keeping it simple — what's your take?",
            "Hmm, interesting thought. How do you usually look at it?",
            "Good one! I'd love to hear your side first though."
          ]);
    }

    // 13. Natural conversational fallback
    return bn
      ? pickNonRepeat([
          "Accha, bujhte parlam! Tarpor ki holo bolo?",
          "Whoa, interesting! Ektu detail e bolo na.",
          "Sotti bolcho? Amio pray erokom e vabi. Ajke ar kono plan ase?",
          "Hmm relatable! Tumi free thakle normally ki korte valobasho?"
        ])
      : pickNonRepeat([
          "Oh nice, tell me more about that!",
          "That's actually pretty interesting. What happened next?",
          "Totally relatable. What do you usually do when you're free?",
          "Fair point! Do you feel like that happens a lot?"
        ]);
  }

  // ============================================================
  // STATE
  // ============================================================
  let selectedRegion = 'BD';
  let interests = [];
  let chatState = 'lobby'; // 'lobby' | 'searching' | 'connected' | 'ended'
  let isAiChat = false;
  let aiJoinTimer = null;
  let aiReplyTimer = null;
  let currentRoomId = null;
  let currentPartnerUid = null;
  let partnerLastReadAt = 0;
  let totalMsgCount = 0;
  let friendStatus = 'none'; // 'none' | 'sent' | 'received' | 'friends'

  let roomListeners = [];
  let queueRef = null;
  let queueWatchRef = null;
  let queueWatchCb = null;
  let searchRetryTimer = null;
  let searchStartedAt = 0;
  let isMatching = false;

  let transcript = [];
  let chatTimerInterval = null;
  let chatConnectedAt = 0;

  let replyingTo = null;
  let editingMsg = null; // { id, text }
  let unsendConfirmPending = false;
  let unsendConfirmTimer = null;
  let activeActionMsg = null;
  const msgElements = new Map(); // msgId -> { row, bubble, reactionsEl, receiptEl, editedEl, data }

  let skipConfirmPending = false;
  let skipConfirmTimer = null;
  let typingTimeout = null;
  let isTypingSent = false;
  let lastTypingSoundAt = 0;
  let lastSentAt = 0;
  let lastReadWriteAt = 0;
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
  const chatMenuBtn = document.getElementById('chat-menu-btn');
  const chatMenu = document.getElementById('chat-menu');
  const saveChatBtn = document.getElementById('save-chat-btn');
  const reportBtn = document.getElementById('report-btn');
  const endBtn = document.getElementById('end-btn');

  const chatMessages = document.getElementById('chat-messages');
  const scrollBottomBtn = document.getElementById('scroll-bottom-btn');
  const typingIndicator = document.getElementById('typing-indicator');
  const typingTextEl = document.getElementById('typing-text');
  const chatForm = document.getElementById('chat-form');
  const skipBtn = document.getElementById('skip-btn');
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
  const actionEditBtn = document.getElementById('action-edit-btn');
  const actionUnsendBtn = document.getElementById('action-unsend-btn');

  const toastEl = document.getElementById('sl-toast');

  const reportModal = document.getElementById('report-modal');
  const reportCancel = document.getElementById('report-cancel');
  const reportSubmit = document.getElementById('report-submit');
  const safetyBtn = document.getElementById('safety-btn');
  const safetyModal = document.getElementById('safety-modal');
  const safetyClose = document.getElementById('safety-close');

  // ============================================================
  // THEME (SESSION-ONLY LIGHT / AMOLED DARK)
  // ============================================================
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    themeIconMoon.classList.toggle('hidden', isDark);
    themeIconSun.classList.toggle('hidden', !isDark);
    themeToggleBtn.title = isDark ? 'Light Mode' : 'Dark Mode';
    if (metaThemeColor) metaThemeColor.setAttribute('content', isDark ? '#000000' : '#FFFFFF');
  }

  applyTheme('light');
  themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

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
  // PRESENCE (HEARTBEAT TTL)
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

  // Incoming match invite (from real human)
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
  // READ RECEIPT WATERMARK (Sent -> Seen)
  // ============================================================
  function publishReadWatermark() {
    if (chatState !== 'connected' || isAiChat || !currentRoomId) return;
    if (document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - lastReadWriteAt < 500) return;
    lastReadWriteAt = now;
    db.ref(`rooms/${currentRoomId}/readBy/${myUid}`).set(firebase.database.ServerValue.TIMESTAMP).catch(() => {});
  }

  function updateAllReadReceipts() {
    msgElements.forEach((entry) => {
      if (!entry.receiptEl || entry.data.deleted) return;
      const msgTs = typeof entry.data.ts === 'number' ? entry.data.ts : 0;
      const isSeen = partnerLastReadAt > 0 && msgTs > 0 && msgTs <= partnerLastReadAt;
      entry.receiptEl.textContent = isSeen ? '• Seen' : '• Sent';
      entry.receiptEl.classList.toggle('is-seen', isSeen);
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') publishReadWatermark();
  });
  window.addEventListener('focus', () => publishReadWatermark());

  // ============================================================
  // CHAT TIMER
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

  // ============================================================
  // COMPACT TOPBAR MENU (⋯)
  // ============================================================
  chatMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    chatMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!chatMenu.classList.contains('hidden') && !chatMenu.contains(e.target) && e.target !== chatMenuBtn) {
      chatMenu.classList.add('hidden');
    }
  });
  saveChatBtn.addEventListener('click', () => chatMenu.classList.add('hidden'));
  reportBtn.addEventListener('click', () => chatMenu.classList.add('hidden'));

  // ============================================================
  // INLINE ADD FRIEND (APPEARS NEAR RECENT MESSAGES AT 10 MSGS)
  // ============================================================
  let inlineFriendCard = null;
  let friendPromptShown = false;

  function resetFriendState() {
    totalMsgCount = 0;
    friendStatus = 'none';
    friendPromptShown = false;
    if (inlineFriendCard) {
      inlineFriendCard.remove();
      inlineFriendCard = null;
    }
  }

  function renderInlineFriendCard(mode) {
    if (!inlineFriendCard) {
      inlineFriendCard = document.createElement('div');
      inlineFriendCard.className = 'inline-friend-card';
    }
    inlineFriendCard.classList.remove('is-friends');
    inlineFriendCard.innerHTML = '';

    if (mode === 'offer') {
      const label = document.createElement('span');
      label.textContent = '10 messages exchanged!';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-accept-sm';
      btn.textContent = '+ Add Friend';
      btn.addEventListener('click', sendFriendRequest);
      inlineFriendCard.appendChild(label);
      inlineFriendCard.appendChild(btn);
    } else if (mode === 'sent') {
      const label = document.createElement('span');
      label.textContent = isAiChat ? 'Friend request sent to CS AI…' : 'Friend request sent • Waiting…';
      inlineFriendCard.appendChild(label);
    } else if (mode === 'received') {
      const label = document.createElement('span');
      label.innerHTML = '<strong>Stranger</strong> sent a friend request';
      const actions = document.createElement('span');
      actions.className = 'inline-friend-actions';
      const ignoreBtn = document.createElement('button');
      ignoreBtn.type = 'button';
      ignoreBtn.className = 'btn-outline-sm';
      ignoreBtn.textContent = 'Ignore';
      ignoreBtn.addEventListener('click', () => {
        if (inlineFriendCard) { inlineFriendCard.remove(); inlineFriendCard = null; }
        friendStatus = 'none';
      });
      const acceptBtn = document.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'btn-accept-sm';
      acceptBtn.textContent = 'Accept';
      acceptBtn.addEventListener('click', () => {
        if (chatState !== 'connected' || !currentRoomId) return;
        db.ref(`rooms/${currentRoomId}/friendReq/${myUid}`).set(true).catch(() => {});
        setFriendsConnected();
      });
      actions.appendChild(ignoreBtn);
      actions.appendChild(acceptBtn);
      inlineFriendCard.appendChild(label);
      inlineFriendCard.appendChild(actions);
    } else if (mode === 'friends') {
      inlineFriendCard.classList.add('is-friends');
      inlineFriendCard.textContent = isAiChat
        ? '✓ You and CS AI are now friends!'
        : '✓ You and Stranger are now friends!';
    }

    // Always place near the bottom (right next to the recent messages)
    chatMessages.appendChild(inlineFriendCard);
    scrollToBottom(true);
  }

  function maybeUnlockAddFriend() {
    if (chatState !== 'connected' || friendPromptShown || friendStatus !== 'none') return;
    if (totalMsgCount >= FRIEND_MSG_THRESHOLD) {
      friendPromptShown = true;
      renderInlineFriendCard('offer');
      playSound('react');
    }
  }

  function setFriendsConnected() {
    friendStatus = 'friends';
    renderInlineFriendCard('friends');
    playSound('match');
  }

  function sendFriendRequest() {
    if (chatState !== 'connected' || friendStatus !== 'none') return;
    friendStatus = 'sent';
    renderInlineFriendCard('sent');

    if (isAiChat) {
      setTimeout(() => {
        if (chatState === 'connected' && isAiChat) {
          setFriendsConnected();
          aiSendMessage("Request accepted! Whenever you want to talk or need help, just drop by.");
        }
      }, 950);
      return;
    }

    if (!currentRoomId) return;
    db.ref(`rooms/${currentRoomId}/friendReq/${myUid}`).set(true).catch(() => {});
  }

  // ============================================================
  // REGION & INTERESTS
  // ============================================================
  function setRegion(region) {
    selectedRegion = region;
    regionBdBtn.classList.toggle('active', region === 'BD');
    regionGlobalBtn.classList.toggle('active', region === 'GLOBAL');
  }
  regionBdBtn.addEventListener('click', () => setRegion('BD'));
  regionGlobalBtn.addEventListener('click', () => setRegion('GLOBAL'));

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

  // ============================================================
  // VIEW HELPERS
  // ============================================================
  function showLobby() {
    chatState = 'lobby';
    isAiChat = false;
    clearTimeout(aiJoinTimer);
    clearTimeout(aiReplyTimer);
    stopChatTimer();
    resetSkipConfirm();
    resetFriendState();
    cancelComposerMode();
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
    if (enabled) messageInput.focus();
  }

  function clearMessages() {
    chatMessages.innerHTML = '';
    msgElements.clear();
    transcript = [];
    saveChatBtn.classList.add('hidden');
    scrollBottomBtn.classList.add('hidden');
    resetFriendState();
    cancelComposerMode();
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
  // SAVE CHAT TRANSCRIPT (.TXT)
  // ============================================================
  saveChatBtn.addEventListener('click', () => {
    if (transcript.length === 0) return;
    const lines = [
      'StrangerLink — Chat Transcript',
      '================================',
      ...transcript.map((item) => {
        const who = item.from === myUid ? 'You' : (isAiChat ? 'CS AI' : 'Stranger');
        return `[${formatTime(item.ts)}] ${who}: ${item.deleted ? '(message unsent)' : item.text}`;
      }),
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
  // REPLY / EDIT / REACT / COPY / UNSEND
  // ============================================================
  function setReplyMode(msg) {
    editingMsg = null;
    sendBtn.textContent = 'Send';
    replyingTo = { id: msg.id, from: msg.from, text: msg.text };
    replyPreviewSender.textContent = msg.from === myUid
      ? 'Replying to Yourself'
      : `Replying to ${isAiChat ? 'CS AI' : 'Stranger'}`;
    replyPreviewText.textContent = msg.text;
    replyPreview.classList.remove('hidden');
    messageInput.focus();
  }

  function setEditMode(msg) {
    replyingTo = null;
    editingMsg = { id: msg.id, text: msg.text };
    replyPreviewSender.textContent = 'Editing message';
    replyPreviewText.textContent = msg.text;
    replyPreview.classList.remove('hidden');
    messageInput.value = msg.text;
    sendBtn.textContent = 'Save';
    messageInput.focus();
  }

  function cancelComposerMode() {
    replyingTo = null;
    if (editingMsg) {
      editingMsg = null;
      messageInput.value = '';
      sendBtn.textContent = 'Send';
    }
    replyPreview.classList.add('hidden');
    replyPreviewText.textContent = '';
  }

  replyCancelBtn.addEventListener('click', cancelComposerMode);

  function resetUnsendConfirm() {
    unsendConfirmPending = false;
    clearTimeout(unsendConfirmTimer);
    const label = actionUnsendBtn.querySelector('span');
    if (label) label.textContent = 'Unsend';
  }

  function openActionPopover(msgData, anchorEl) {
    if (chatState !== 'connected' || msgData.deleted) return;
    resetUnsendConfirm();
    activeActionMsg = msgData;
    const isMine = msgData.from === myUid;
    actionEditBtn.classList.toggle('hidden', !isMine);
    actionUnsendBtn.classList.toggle('hidden', !isMine);
    actionBackdrop.classList.remove('hidden');

    const rect = anchorEl.getBoundingClientRect();
    const popW = 260;
    const popH = isMine ? 226 : 146;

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
    resetUnsendConfirm();
    activeActionMsg = null;
    actionBackdrop.classList.add('hidden');
  }

  actionBackdrop.addEventListener('click', (e) => {
    if (e.target === actionBackdrop) closeActionPopover();
  });

  document.querySelectorAll('.emoji-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeActionMsg) return;
      toggleReaction(activeActionMsg.id, btn.dataset.emoji);
      closeActionPopover();
    });
  });

  actionReplyBtn.addEventListener('click', () => {
    if (activeActionMsg) setReplyMode(activeActionMsg);
    closeActionPopover();
  });

  actionEditBtn.addEventListener('click', () => {
    if (activeActionMsg && activeActionMsg.from === myUid) setEditMode(activeActionMsg);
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
    if (!activeActionMsg || activeActionMsg.from !== myUid) return;

    if (!unsendConfirmPending) {
      unsendConfirmPending = true;
      const label = actionUnsendBtn.querySelector('span');
      if (label) label.textContent = 'Confirm unsend?';
      unsendConfirmTimer = setTimeout(() => resetUnsendConfirm(), 3000);
      return;
    }

    const msgId = activeActionMsg.id;
    if (replyingTo && replyingTo.id === msgId) cancelComposerMode();
    if (editingMsg && editingMsg.id === msgId) cancelComposerMode();

    if (isAiChat) {
      applyUnsentToUi(msgId, true);
    } else if (currentRoomId) {
      db.ref(`rooms/${currentRoomId}/messages/${msgId}`).set({
        from: myUid,
        ts: activeActionMsg.ts || Date.now(),
        deleted: true
      }).catch(() => {});
    }
    playSound('end');
    closeActionPopover();
  });

  function toggleReaction(msgId, emoji) {
    const entry = msgElements.get(msgId);
    if (!entry) return;
    const currentMine = entry.data.reactions ? entry.data.reactions[myUid] : null;

    if (isAiChat) {
      if (!entry.data.reactions) entry.data.reactions = {};
      if (currentMine === emoji) {
        delete entry.data.reactions[myUid];
      } else {
        entry.data.reactions[myUid] = emoji;
        playSound('react');
      }
      renderReactions(entry.reactionsEl, entry.data.reactions, msgId);
      return;
    }

    if (!currentRoomId) return;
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

  function applyUnsentToUi(msgId, isMine) {
    const entry = msgElements.get(msgId);
    if (!entry) return;
    entry.data.deleted = true;
    entry.data.text = '';
    entry.data.reactions = null;
    entry.bubble.classList.add('unsent');
    entry.bubble.innerHTML = '';
    const t = document.createElement('div');
    t.textContent = isMine ? 'You unsent a message' : `${isAiChat ? 'CS AI' : 'Stranger'} unsent a message`;
    entry.bubble.appendChild(t);
    entry.reactionsEl.innerHTML = '';
    if (entry.receiptEl) entry.receiptEl.textContent = '';
    if (entry.editedEl) entry.editedEl.textContent = '';
    const tr = transcript.find((x) => x.id === msgId);
    if (tr) tr.deleted = true;
  }

  function renderBubbleContent(bubble, msgData) {
    bubble.innerHTML = '';
    if (msgData.deleted) {
      bubble.classList.add('unsent');
      const t = document.createElement('div');
      t.textContent = msgData.from === myUid
        ? 'You unsent a message'
        : `${isAiChat ? 'CS AI' : 'Stranger'} unsent a message`;
      bubble.appendChild(t);
      return;
    }

    bubble.classList.remove('unsent');
    if (msgData.replyTo && msgData.replyTo.text) {
      const quote = document.createElement('div');
      quote.className = 'reply-quote';
      const qSender = document.createElement('span');
      qSender.className = 'reply-quote-sender';
      qSender.textContent = msgData.replyTo.from === myUid ? 'You' : (isAiChat ? 'CS AI' : 'Stranger');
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
  }

  function addChatBubble(msgId, msgData) {
    if (msgElements.has(msgId)) return; // idempotent guard
    const isMe = msgData.from === myUid;
    const sender = isMe ? 'me' : 'stranger';

    const row = document.createElement('div');
    row.className = `msg-row ${sender}`;
    row.dataset.msgId = msgId;

    const wrap = document.createElement('div');
    wrap.className = 'msg-bubble-wrap';

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    renderBubbleContent(bubble, msgData);

    bubble.addEventListener('click', (e) => {
      if (chatState !== 'connected') return;
      const latest = msgElements.get(msgId);
      if (latest && latest.data.deleted) return;
      e.stopPropagation();
      openActionPopover(latest ? latest.data : msgData, bubble);
    });

    bubble.addEventListener('contextmenu', (e) => {
      if (chatState !== 'connected') return;
      const latest = msgElements.get(msgId);
      if (latest && latest.data.deleted) return;
      e.preventDefault();
      openActionPopover(latest ? latest.data : msgData, bubble);
    });

    wrap.appendChild(bubble);

    const reactionsEl = document.createElement('div');
    reactionsEl.className = 'msg-reactions';
    if (!msgData.deleted) renderReactions(reactionsEl, msgData.reactions, msgId);

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const timeSpan = document.createElement('span');
    timeSpan.textContent = `${isMe ? 'You' : (isAiChat ? 'CS AI' : 'Stranger')} • ${formatTime(msgData.ts)}`;
    meta.appendChild(timeSpan);

    const editedEl = document.createElement('span');
    editedEl.className = 'edited-label';
    if (msgData.editedAt && !msgData.deleted) editedEl.textContent = '• Edited';
    meta.appendChild(editedEl);

    let receiptEl = null;
    if (isMe && !msgData.deleted) {
      receiptEl = document.createElement('span');
      const msgTs = typeof msgData.ts === 'number' ? msgData.ts : 0;
      const isSeen = partnerLastReadAt > 0 && msgTs > 0 && msgTs <= partnerLastReadAt;
      receiptEl.className = `receipt-label${isSeen ? ' is-seen' : ''}`;
      receiptEl.textContent = isSeen ? '• Seen' : '• Sent';
      meta.appendChild(receiptEl);
    }

    row.appendChild(wrap);
    row.appendChild(reactionsEl);
    row.appendChild(meta);
    chatMessages.appendChild(row);

    msgElements.set(msgId, { row, bubble, reactionsEl, receiptEl, editedEl, data: msgData });

    if (!msgData.deleted) {
      totalMsgCount++;
      maybeUnlockAddFriend();
    }

    transcript.push({ id: msgId, from: msgData.from, text: msgData.text, ts: msgData.ts, deleted: Boolean(msgData.deleted) });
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
  // CS AI SESSION (WHEN NO STRANGER IS AVAILABLE)
  // ============================================================
  function startCsAiChat() {
    if (chatState !== 'searching') return;
    leaveQueue();
    isAiChat = true;
    currentPartnerUid = CS_AI_UID;
    partnerLastReadAt = 0;
    chatState = 'connected';
    csAiMemory.turn = 0;
    csAiMemory.history = [];

    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.add('hidden');
    setComposerEnabled(true);
    startChatTimer();

    setStatus('connected', 'CS AI', 'Made by CodeStitcher • tap Next anytime');
    addSystemMessage("No strangers are free right now — CS AI joined to chat with you.");
    playSound('match');

    // Clean single-line typing indicator
    typingTextEl.textContent = 'CS AI is typing...';
    typingIndicator.classList.remove('hidden');
    playSound('typing');
    scrollToBottom(true);

    aiReplyTimer = setTimeout(() => {
      if (!isAiChat || chatState !== 'connected') return;
      typingIndicator.classList.add('hidden');
      aiSendMessage("Hey! Looks like no one else is around right now, so I jumped in. I'm CS AI, made by CodeStitcher — how's your day going?");
    }, 950);
  }

  function aiSendMessage(text) {
    const id = 'ai_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    addChatBubble(id, {
      id,
      from: CS_AI_UID,
      text,
      ts: Date.now()
    });
    playSound('receive');
  }

  async function handleUserMessageToAi(userMsgId, userText) {
    // 1. Mark user's message as Seen quickly like a real reader
    setTimeout(() => {
      if (!isAiChat || chatState !== 'connected') return;
      partnerLastReadAt = Date.now() + 1000;
      updateAllReadReceipts();
    }, 450);

    // 2. Occasionally react warmly
    if (/(haha|lol|😂|🤣|love|best|awesome|nice)/i.test(userText)) {
      setTimeout(() => {
        if (!isAiChat || chatState !== 'connected') return;
        const entry = msgElements.get(userMsgId);
        if (entry && !entry.data.deleted) {
          if (!entry.data.reactions) entry.data.reactions = {};
          entry.data.reactions[CS_AI_UID] = /(love|best|awesome)/i.test(userText) ? '❤️' : '😂';
          renderReactions(entry.reactionsEl, entry.data.reactions, userMsgId);
          playSound('react');
        }
      }, 650);
    }

    // 3. Show clean single-line typing indicator immediately while AI thinks
    typingTextEl.textContent = 'CS AI is typing...';
    typingIndicator.classList.remove('hidden');
    playSound('typing');
    scrollToBottom(false);

    const startedAt = Date.now();
    const reply = await fetchSmartCsAiReply(userText);
    const elapsed = Date.now() - startedAt;
    const waitMore = Math.max(0, 750 - elapsed);

    clearTimeout(aiReplyTimer);
    aiReplyTimer = setTimeout(() => {
      if (!isAiChat || chatState !== 'connected') return;
      typingIndicator.classList.add('hidden');
      aiSendMessage(reply);
    }, waitMore);
  }

  // ============================================================
  // MATCHMAKING & REAL ROOM MANAGEMENT
  // ============================================================
  function getSharedInterests(a, b) {
    const setB = new Set(Array.isArray(b) ? b : []);
    return (Array.isArray(a) ? a : []).filter((tag) => setB.has(tag));
  }

  function leaveQueue() {
    clearTimeout(searchRetryTimer);
    clearTimeout(aiJoinTimer);
    searchRetryTimer = null;
    aiJoinTimer = null;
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
    clearTimeout(aiReplyTimer);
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
    isAiChat = false;
    partnerLastReadAt = 0;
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
    isAiChat = false;
    currentRoomId = roomId;
    currentPartnerUid = partnerUid;
    partnerLastReadAt = 0;
    chatState = 'connected';
    isTypingSent = false;

    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.remove('hidden');
    setComposerEnabled(true);
    startChatTimer();

    typingTextEl.textContent = 'Stranger is typing...';

    const regionLabel = region === 'BD' ? 'Only Bangladesh' : 'Global';
    setStatus(
      'connected',
      'Connected with a stranger',
      sharedInterests.length > 0 ? `Shared: ${sharedInterests.join(', ')}` : `Region: ${regionLabel}`
    );
    addSystemMessage('Connected on StrangerLink. Tap any message to reply, react, edit or unsend.');
    if (sharedInterests.length > 0) {
      addSystemMessage(`You both like: ${sharedInterests.join(', ')}`);
    }
    playSound('match');

    const roomRef = db.ref(`rooms/${roomId}`);
    roomRef.child('meta/endedBy').onDisconnect().set(myUid);

    // 1. Messages added
    const msgRef = roomRef.child('messages');
    const onMsg = (snap) => {
      const m = snap.val();
      const id = snap.key;
      if (!m || (!m.text && !m.deleted)) return;
      const msgData = { id, ...m };
      addChatBubble(id, msgData);
      if (m.from !== myUid && !m.deleted) {
        typingIndicator.classList.add('hidden');
        playSound('receive');
        publishReadWatermark();
      }
    };
    msgRef.on('child_added', onMsg);
    roomListeners.push({ ref: msgRef, event: 'child_added', cb: onMsg });

    // 2. Message edited / reacted / unsent
    const onMsgChanged = (snap) => {
      const m = snap.val();
      const id = snap.key;
      const entry = msgElements.get(id);
      if (!entry || !m) return;

      const prevCount = entry.data.reactions ? Object.keys(entry.data.reactions).length : 0;
      const newCount = m.reactions ? Object.keys(m.reactions).length : 0;
      const prevText = entry.data.text;

      entry.data = { id, ...m };

      if (m.deleted) {
        applyUnsentToUi(id, m.from === myUid);
        return;
      }

      if (m.text !== prevText) {
        renderBubbleContent(entry.bubble, entry.data);
        const tr = transcript.find((x) => x.id === id);
        if (tr) tr.text = m.text;
      }

      if (m.editedAt && entry.editedEl) {
        entry.editedEl.textContent = '• Edited';
      }

      renderReactions(entry.reactionsEl, m.reactions, id);
      if (newCount > prevCount) playSound('react');
    };
    msgRef.on('child_changed', onMsgChanged);
    roomListeners.push({ ref: msgRef, event: 'child_changed', cb: onMsgChanged });

    // 3. Room-level read watermark (Sent -> Seen)
    const readRef = roomRef.child(`readBy/${partnerUid}`);
    const onRead = (snap) => {
      const val = snap.val();
      if (typeof val === 'number' && val > partnerLastReadAt) {
        partnerLastReadAt = val;
        updateAllReadReceipts();
      }
    };
    readRef.on('value', onRead);
    roomListeners.push({ ref: readRef, event: 'value', cb: onRead });

    // 4. Friend requests (two-way)
    const friendRef = roomRef.child('friendReq');
    const onFriend = (snap) => {
      const data = snap.val();
      if (!data) return;
      const iRequested = Boolean(data[myUid]);
      const theyRequested = Boolean(data[partnerUid]);
      if (iRequested && theyRequested && friendStatus !== 'friends') {
        setFriendsConnected();
      } else if (theyRequested && !iRequested && friendStatus === 'none') {
        friendStatus = 'received';
        renderInlineFriendCard('received');
        playSound('react');
      }
    };
    friendRef.on('value', onFriend);
    roomListeners.push({ ref: friendRef, event: 'value', cb: onFriend });

    // 5. Typing indicator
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

    // 6. Chat ended
    const endedRef = roomRef.child('meta/endedBy');
    const onEnded = (snap) => {
      const who = snap.val();
      if (!who || chatState !== 'connected') return;
      if (who !== myUid) endUiAsDisconnected('stranger_left');
    };
    endedRef.on('value', onEnded);
    roomListeners.push({ ref: endedRef, event: 'value', cb: onEnded });

    publishReadWatermark();
  }

  function endUiAsDisconnected(reason) {
    cleanupRoom(false);
    chatState = 'ended';
    isTypingSent = false;
    cancelComposerMode();
    closeActionPopover();
    typingIndicator.classList.add('hidden');
    reportBtn.classList.add('hidden');
    chatMenu.classList.add('hidden');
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

    // If no real stranger joins within 5 seconds, CS AI steps in seamlessly
    aiJoinTimer = setTimeout(() => {
      if (chatState === 'searching' && !isMatching) {
        startCsAiChat();
      }
    }, AI_JOIN_DELAY_MS);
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
      if (editingMsg || replyingTo) {
        cancelComposerMode();
        return;
      }
      handleSkipAction();
    }
  });

  // Send or Save Edited Message
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (chatState !== 'connected') return;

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

    // EDIT MODE
    if (editingMsg) {
      const targetId = editingMsg.id;
      if (check.text !== editingMsg.text) {
        if (isAiChat) {
          const entry = msgElements.get(targetId);
          if (entry) {
            entry.data.text = check.text;
            entry.data.editedAt = Date.now();
            renderBubbleContent(entry.bubble, entry.data);
            if (entry.editedEl) entry.editedEl.textContent = '• Edited';
          }
        } else if (currentRoomId) {
          db.ref(`rooms/${currentRoomId}/messages/${targetId}`).update({
            text: check.text,
            editedAt: firebase.database.ServerValue.TIMESTAMP
          }).catch(() => {});
        }
        playSound('send');
      }
      cancelComposerMode();
      return;
    }

    // NORMAL SEND (to CS AI or real stranger)
    if (isAiChat) {
      const id = 'me_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const payload = {
        id,
        from: myUid,
        text: check.text,
        ts: Date.now()
      };
      if (replyingTo) {
        payload.replyTo = {
          id: replyingTo.id,
          from: replyingTo.from,
          text: replyingTo.text.slice(0, 140)
        };
        cancelComposerMode();
      }
      addChatBubble(id, payload);
      playSound('send');
      messageInput.value = '';
      handleUserMessageToAi(id, check.text);
      return;
    }

    if (!currentRoomId) return;
    const payload = {
      from: myUid,
      text: check.text,
      ts: firebase.database.ServerValue.TIMESTAMP
    };

    if (replyingTo) {
      payload.replyTo = {
        id: replyingTo.id,
        from: replyingTo.from,
        text: replyingTo.text.slice(0, 140)
      };
      cancelComposerMode();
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
    if (chatState !== 'connected' || isAiChat || !currentRoomId) return;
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
    if (currentPartnerUid && !isAiChat) {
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
