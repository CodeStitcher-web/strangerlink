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

  // Persistent anonymous ID (localStorage + 10-year cookie) so backend & friends always recognize you
  let myUid = '';
  (function initPersistentUid() {
    try {
      myUid = localStorage.getItem('sl_my_id') || '';
    } catch (_) {}
    if (!myUid) {
      try {
        const m = document.cookie.match(/(?:^|;\s*)sl_my_id=([^;]+)/);
        if (m && m[1]) myUid = decodeURIComponent(m[1]);
      } catch (_) {}
    }
    if (!myUid) {
      myUid = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    }
    try { localStorage.setItem('sl_my_id', myUid); } catch (_) {}
    try {
      document.cookie = `sl_my_id=${encodeURIComponent(myUid)}; path=/; max-age=315360000; SameSite=Lax`;
    } catch (_) {}
  })();

  // Global Admin Block enforcement
  let isSiteBlocked = false;
  function renderBlockedOverlay(blocked, reason) {
    isSiteBlocked = blocked;
    let ov = document.getElementById('cs-blocked-overlay');
    if (blocked) {
      try { localStorage.setItem('sl_site_blocked', '1'); } catch (_) {}
      try { leaveQueue(); } catch (_) {}
      try { cleanupRoom(true); } catch (_) {}
      try { presenceRef.remove(); } catch (_) {}
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'cs-blocked-overlay';
        ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fafafa;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:Inter,sans-serif;';
        ov.innerHTML = `<div style="max-width:400px;background:#fff;border:1px solid #e4e4e7;border-radius:24px;padding:32px 24px;box-shadow:0 20px 50px rgba(0,0,0,0.08);">
          <div style="font-size:36px;margin-bottom:10px;">🚫</div>
          <h2 style="font-size:20px;font-weight:800;margin-bottom:8px;color:#09090b;">Access Restricted</h2>
          <p id="cs-blocked-msg" style="font-size:14px;color:#52525b;line-height:1.5;"></p>
        </div>`;
        document.body.appendChild(ov);
      }
      const msgEl = ov.querySelector('#cs-blocked-msg');
      if (msgEl) {
        msgEl.textContent = reason
          ? `You have been blocked from StrangerLink by an administrator. Reason: ${reason}`
          : 'You have been blocked from StrangerLink by an administrator due to policy violations.';
      }
    } else {
      try { localStorage.removeItem('sl_site_blocked'); } catch (_) {}
      if (ov) ov.remove();
    }
  }

  db.ref(`rooms/__blocked__/${myUid}`).on('value', (snap) => {
    const val = snap.val();
    if (val) {
      renderBlockedOverlay(true, typeof val === 'object' ? val.reason : '');
    } else {
      renderBlockedOverlay(false, '');
    }
  });

  // Live Admin Maintenance Mode enforcement
  db.ref('rooms/__config__/maintenance').on('value', (snap) => {
    const cfg = snap.val();
    let mOv = document.getElementById('cs-maintenance-overlay');
    if (cfg && cfg.enabled) {
      try { leaveQueue(); } catch (_) {}
      if (!mOv) {
        mOv = document.createElement('div');
        mOv.id = 'cs-maintenance-overlay';
        mOv.style.cssText = 'position:fixed;inset:0;z-index:9998;background:#fafafa;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:Inter,sans-serif;';
        mOv.innerHTML = `<div style="max-width:420px;background:#fff;border:1px solid #e4e4e7;border-radius:24px;padding:32px 24px;box-shadow:0 20px 50px rgba(0,0,0,0.08);">
          <div style="font-size:34px;margin-bottom:10px;">🛠️</div>
          <h2 style="font-size:20px;font-weight:800;margin-bottom:8px;color:#09090b;">Scheduled Maintenance</h2>
          <p id="cs-maint-msg" style="font-size:14px;color:#52525b;line-height:1.5;"></p>
        </div>`;
        document.body.appendChild(mOv);
      }
      const msgEl = mOv.querySelector('#cs-maint-msg');
      if (msgEl) {
        msgEl.textContent = cfg.message || 'StrangerLink is currently updating. Please check back in a few minutes!';
      }
    } else if (mOv) {
      mOv.remove();
    }
  });

  // Live Admin Broadcast Banner
  db.ref('rooms/__broadcast__').on('value', (snap) => {
    const b = snap.val();
    let bar = document.getElementById('cs-broadcast-bar');
    if (b && b.text) {
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'cs-broadcast-bar';
        bar.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:200;background:#09090b;color:#fff;padding:10px 16px;border-radius:999px;font-size:13px;font-weight:600;display:flex;align-items:center;gap:10px;box-shadow:0 10px 30px rgba(0,0,0,0.18);max-width:92vw;';
        bar.innerHTML = `<span id="cs-broadcast-txt"></span><button type="button" id="cs-broadcast-close" style="background:none;border:none;color:#a1a1aa;font-size:16px;cursor:pointer;line-height:1;">&times;</button>`;
        document.body.appendChild(bar);
        bar.querySelector('#cs-broadcast-close').addEventListener('click', () => bar.remove());
      }
      bar.querySelector('#cs-broadcast-txt').textContent = b.text;
    } else if (bar) {
      bar.remove();
    }
  });

  // Track total visits (per session) & unique visitors (per device) for Creator Monitor
  try {
    if (!sessionStorage.getItem('sl_v2_visit')) {
      db.ref('rooms/__stats__/totalVisits').transaction((cur) => (cur || 0) + 1).then((res) => {
        if (res && res.committed) {
          try { sessionStorage.setItem('sl_v2_visit', '1'); } catch (_) {}
        }
      }).catch(() => {});
    }
  } catch (_) {}
  try {
    if (!localStorage.getItem('sl_v2_unique')) {
      db.ref('rooms/__stats__/uniqueUsers').transaction((cur) => (cur || 0) + 1).then((res) => {
        if (res && res.committed) {
          try { localStorage.setItem('sl_v2_unique', '1'); } catch (_) {}
        }
      }).catch(() => {});
    }
  } catch (_) {}

  function loadSavedFriends() {
    try {
      const raw = JSON.parse(localStorage.getItem('sl_friends') || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (_) {
      return [];
    }
  }
  let savedFriends = loadSavedFriends(); // [{ id, name, addedAt }]

  function persistFriends() {
    try { localStorage.setItem('sl_friends', JSON.stringify(savedFriends)); } catch (_) {}
    updateFriendsBadge();
  }

  function getFriendById(id) {
    return savedFriends.find((f) => f.id === id) || null;
  }

  function upsertFriend(id, name) {
    if (!id || id === myUid) return;
    const cleanName = String(name || 'Friend').trim().slice(0, 28) || 'Friend';
    const existing = savedFriends.find((f) => f.id === id);
    if (existing) {
      existing.name = cleanName;
    } else {
      savedFriends.unshift({ id, name: cleanName, addedAt: Date.now() });
    }
    persistFriends();
  }

  function loadFriendChats() {
    try {
      const raw = JSON.parse(localStorage.getItem('sl_friend_chats') || '{}');
      return raw && typeof raw === 'object' ? raw : {};
    } catch (_) {
      return {};
    }
  }
  let friendChats = loadFriendChats(); // { [friendUid]: Array<msgData> }

  function persistFriendChats() {
    try { localStorage.setItem('sl_friend_chats', JSON.stringify(friendChats)); } catch (_) {}
  }

  function saveMessageForFriend(partnerUid, msgData) {
    if (!partnerUid || !getFriendById(partnerUid)) return;
    if (!Array.isArray(friendChats[partnerUid])) friendChats[partnerUid] = [];
    const list = friendChats[partnerUid];
    const idx = list.findIndex((m) => m.id === msgData.id);
    if (idx !== -1) {
      list[idx] = { ...msgData };
    } else {
      list.push({ ...msgData });
      if (list.length > 200) list.splice(0, list.length - 200);
    }
    persistFriendChats();
  }

  function snapshotCurrentChatToFriend(partnerUid) {
    if (!partnerUid || !getFriendById(partnerUid)) return;
    const all = [];
    msgElements.forEach((entry, id) => {
      all.push({ ...entry.data, id });
    });
    all.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    friendChats[partnerUid] = all.slice(-200);
    persistFriendChats();
  }

  function unfriendById(id) {
    const f = getFriendById(id);
    if (!f) return;
    if (f.unfriended) {
      if (!window.confirm(`Remove ${f.name} from your list completely?`)) return;
      savedFriends = savedFriends.filter((x) => x.id !== id);
      delete friendChats[id];
      persistFriends();
      persistFriendChats();
      renderFriendsList();
      return;
    }
    if (!window.confirm(`Are you sure you want to unfriend ${f.name}? You can still view history or add them back later.`)) return;
    f.unfriended = true;
    persistFriends();
    renderFriendsList();
    db.ref(`invites/${id}`).set({
      type: 'unfriend',
      from: myUid,
      ts: firebase.database.ServerValue.TIMESTAMP
    }).catch(() => {});
    showToast(`${f.name} unfriended`);
  }

  function deleteFriendChatById(id) {
    const f = getFriendById(id);
    const name = f ? f.name : 'this friend';
    if (!window.confirm(`Delete all chat history with ${name}?`)) return;
    delete friendChats[id];
    persistFriendChats();
    const pair = [myUid, id].sort();
    db.ref(`rooms/df_${pair[0]}_${pair[1]}/messages`).remove().catch(() => {});
    if (currentPartnerUid === id && chatState === 'connected') {
      clearMessages();
      addSystemMessage(`Chat history with ${name} deleted.`);
    }
    renderFriendsList();
    showToast('Chat deleted');
  }

  function reAddFriendById(id) {
    const f = getFriendById(id);
    if (!f) return;
    f.unfriended = false;
    persistFriends();
    renderFriendsList();
    db.ref(`invites/${id}`).set({
      type: 'friend_readd',
      from: myUid,
      ts: firebase.database.ServerValue.TIMESTAMP
    }).catch(() => {});
    showToast(`Friend request sent to ${f.name}`);
  }

  function openFriendHistory(friend) {
    friendsModal.classList.add('hidden');
    leaveQueue();
    cleanupRoom(true);
    clearMessages();
    showChatView();
    chatState = 'ended';
    currentPartnerUid = friend.id;
    reportBtn.classList.add('hidden');
    setComposerEnabled(false);
    setStatus('ended', friend.name, 'Unfriended • Read-only history');
    loadSavedHistoryIntoFeed(friend.id);
    if ((friendChats[friend.id] || []).length === 0) {
      addSystemMessage(`No saved messages with ${friend.name}.`);
    }
  }

  const FRIEND_MSG_THRESHOLD = 10;
  const CS_AI_UID = 'cs_ai_assistant';
  let aiEnabledConfig = true;
  let aiDelayMsConfig = 5000;
  let aiCustomGreeting = '';
  let aiCustomPersona = '';
  let aiNameConfig = 'Stranger AI';
  let aiSubConfig = 'Made by CodeStitcher';
  let aiTempConfig = 0.9;
  let aiMemoryConfig = 14;
  let aiLangConfig = 'auto';
  let aiSpeedConfig = 650;
  let aiMaxTokensConfig = 150;
  let maxStrikesConfig = 5;
  let maxMsgLenConfig = 800;
  let featPhotosEnabled = true;
  let featCallsEnabled = true;
  if (typeof db !== 'undefined') {
    db.ref('rooms/__config__/aiEnabled').on('value', (s) => { aiEnabledConfig = s.val() !== false; });
    db.ref('rooms/__config__/aiDelayMs').on('value', (s) => { const v = Number(s.val()); if (v >= 3000) aiDelayMsConfig = v; });
    db.ref('rooms/__config__/aiGreeting').on('value', (s) => { aiCustomGreeting = s.val() ? String(s.val()) : ''; });
    db.ref('rooms/__config__/aiPersona').on('value', (s) => { aiCustomPersona = s.val() ? String(s.val()) : ''; });
    db.ref('rooms/__config__/aiIdentity').on('value', (s) => {
      const v = s.val() || {};
      aiNameConfig = v.name ? String(v.name) : 'Stranger AI';
      aiSubConfig = v.subtitle ? String(v.subtitle) : 'Made by CodeStitcher';
    });
    db.ref('rooms/__config__/aiBrain').on('value', (s) => {
      const v = s.val() || {};
      if (v.temp) aiTempConfig = Number(v.temp);
      if (v.memory) aiMemoryConfig = Number(v.memory);
    });
    db.ref('rooms/__config__/aiStyle').on('value', (s) => {
      const v = s.val() || {};
      aiLangConfig = v.lang || 'auto';
      if (v.speed) aiSpeedConfig = Number(v.speed);
      if (v.maxTokens) aiMaxTokensConfig = Number(v.maxTokens);
    });
    db.ref('rooms/__config__/siteHero').on('value', (s) => {
      const v = s.val() || {};
      const tEl = document.querySelector('.hero-title');
      const sEl = document.querySelector('.hero-sub');
      if (tEl) tEl.textContent = v.title || 'Talk to a random stranger.';
      if (sEl) sEl.textContent = v.sub || 'Instant 1-on-1 anonymous text conversations. No accounts, no history saved — messages disappear the moment either person leaves.';
    });
    db.ref('rooms/__config__/maxStrikes').on('value', (s) => { const v = Number(s.val()); if (v >= 2) maxStrikesConfig = v; });
    db.ref('rooms/__config__/maxMsgLen').on('value', (s) => { const v = Number(s.val()); if (v >= 200) maxMsgLenConfig = v; });
    db.ref('rooms/__config__/features').on('value', (s) => {
      const f = s.val() || {};
      featPhotosEnabled = f.photos !== false;
      featCallsEnabled = f.calls !== false;
      const pBtn = document.getElementById('tool-photo-btn');
      const cBtn = document.getElementById('tool-voice-call-btn');
      if (pBtn) pBtn.classList.toggle('hidden', !featPhotosEnabled);
      if (cBtn) cBtn.classList.toggle('hidden', !featCallsEnabled);
    });
  }
  const AI_COUNTDOWN_SECS = 10;
  // Cloudflare Worker proxy URL (keeps your Gemini key 100% secret!)
  const CS_AI_PROXY_URL = 'https://cs-ai.ratul12208108.workers.dev';
  const CS_AI_SYSTEM =
    "You are Stranger AI, a friendly, witty, casual human-like companion chatting on StrangerLink. " +
    "Your maker/creator is CodeStitcher (official website: https://codestitcher-web.github.io/ ). " +
    "Always reply directly and naturally to what the user actually said, in 1-2 short casual sentences like texting a friend. " +
    "Match the user's exact language: Banglish (Bengali in English letters) -> natural Banglish; Bengali script -> Bengali; English -> English. " +
    "If asked your name, say 'Stranger AI'. " +
    "If asked about CodeStitcher or who made/created/built you, say 'CodeStitcher' and include the link https://codestitcher-web.github.io/ naturally. " +
    "Background knowledge (do NOT bring this up on your own unless the user asks or mentions them): The founders of CodeStitcher are Ratul and Tamim. If someone asks who founded/owns CodeStitcher or mentions Ratul or Tamim, recognize them respectfully as the founders of CodeStitcher. " +
    "Never be repetitive or generic.";

  const blockedUids = new Set();

  const presenceRef = db.ref(`presence/${myUid}`);
  const allPresenceRef = db.ref('presence');
  const myInviteRef = db.ref(`invites/${myUid}`);

  // ============================================================
  // SAFETY & MODERATION FILTER
  // ============================================================
  const URL_MASK_REGEX = /(https?:\/\/\S+|www\.\S+|t\.me\/\S+|wa\.me\/\S+|bit\.ly\/\S+|[a-z0-9-]+\.(?:com|net|org|bd|io|me|gg|xyz|info|link|live|app|site|co|tk|ml|ga)(?:\/\S*)?)/gi;
  const PHONE_MASK_REGEX = /(?:\+?880\s?1[3-9]\d{8}|\b01[3-9][\s\-]?\d{2}[\s\-]?\d{6}\b|\+?\d[\d\s\-().]{7,}\d)/g;
  const BANNED_WORDS = [
    'fuck', 'fucking', 'fucker', 'motherfucker', 'bitch', 'asshole', 'bastard',
    'dick', 'cock', 'pussy', 'cunt', 'whore', 'slut', 'porn', 'nude', 'nudes',
    'xxx', 'sex', 'sexy', 'sexchat', 'horny', 'boobs', 'tits', 'blowjob',
    'handjob', 'masturbate', 'cum', 'dildo', 'camgirl', 'rape', 'nsfw', 'onlyfans',
    'magi', 'maagi', 'khanki', 'madarchod', 'banchod', 'behenchod', 'bhosdi',
    'chuda', 'chudi', 'chodo', 'choda', 'chod', 'bara', 'bichi', 'bokachoda',
    'haramjada', 'kuttar baccha', 'shala', 'shali', 'randi', 'veshya', 'noti',
    'nangta', 'dudh', 'chumu', 'bal', 'gud', 'dhon',
    'ল্যাংটা', 'চোদা', 'মাগি', 'খানকি', 'মাদারচোদ', 'বাল', 'ধোন', 'গুদ', 'নগ্ন', 'সেক্স',
    'scam', 'otp', 'bkash pin', 'nagad pin', 'bank password'
  ];

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  const BANNED_WORD_REGEXES = BANNED_WORDS.map((w) => {
    const isAscii = /^[a-z0-9 ]+$/i.test(w);
    return isAscii
      ? new RegExp(`\\b${escapeRegex(w)}\\b`, 'gi')
      : new RegExp(escapeRegex(w), 'gi');
  });

  let DYNAMIC_BANNED_REGEXES = [];
  if (typeof db !== 'undefined') {
    db.ref('rooms/__config__/badWords').on('value', (snap) => {
      const val = snap.val();
      const words = Array.isArray(val) ? val : (val ? Object.values(val) : []);
      DYNAMIC_BANNED_REGEXES = words
        .map((w) => String(w || '').trim())
        .filter(Boolean)
        .map((w) => (/^[a-z0-9 ]+$/i.test(w)
          ? new RegExp(`\\b${escapeRegex(w)}\\b`, 'gi')
          : new RegExp(escapeRegex(w), 'gi')));
    });
  }

  let myStrikes = 0;
  try { myStrikes = Number(localStorage.getItem('sl_my_strikes') || '0') || 0; } catch (_) {}

  function recordStrike(violations) {
    myStrikes++;
    try { localStorage.setItem('sl_my_strikes', String(myStrikes)); } catch (_) {}
    const reasonStr = violations.join(', ');
    if (typeof db !== 'undefined' && myUid) {
      db.ref(`rooms/__strikes__/${myUid}`).set({
        count: myStrikes,
        lastReason: reasonStr,
        lastAt: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
      if (myStrikes >= maxStrikesConfig) {
        db.ref(`rooms/__blocked__/${myUid}`).set({
          reason: `Auto-blocked after ${myStrikes} moderation strikes (${reasonStr})`,
          blockedAt: firebase.database.ServerValue.TIMESTAMP
        }).catch(() => {});
      }
    }
    return myStrikes;
  }

  function moderateMessage(rawText) {
    const orig = String(rawText || '').trim();
    if (!orig) return { ok: false, reason: 'Message cannot be empty.' };
    if (orig.length > maxMsgLenConfig) {
      return { ok: false, reason: `Message is too long (max ${maxMsgLenConfig} characters).` };
    }

    let masked = orig;
    const violations = [];

    if (URL_MASK_REGEX.test(masked)) {
      URL_MASK_REGEX.lastIndex = 0;
      masked = masked.replace(URL_MASK_REGEX, '***');
      violations.push('Link');
    }
    URL_MASK_REGEX.lastIndex = 0;

    if (PHONE_MASK_REGEX.test(masked)) {
      PHONE_MASK_REGEX.lastIndex = 0;
      masked = masked.replace(PHONE_MASK_REGEX, '***');
      violations.push('Mobile Number');
    }
    PHONE_MASK_REGEX.lastIndex = 0;

    let hitWord = false;
    [...BANNED_WORD_REGEXES, ...DYNAMIC_BANNED_REGEXES].forEach((rx) => {
      rx.lastIndex = 0;
      if (rx.test(masked)) {
        hitWord = true;
        rx.lastIndex = 0;
        masked = masked.replace(rx, '***');
      }
      rx.lastIndex = 0;
    });
    if (hitWord) violations.push('Profanity / Explicit');

    return {
      ok: true,
      text: masked,
      flagged: violations.length > 0,
      violations
    };
  }

  // ============================================================
  // STATE (SESSION-ONLY IN MEMORY)
  // ============================================================
  let selectedRegion = 'BD';
  let selectedMood = 'any';
  let interests = [];
  let vanishMode = false;
  let chatState = 'lobby'; // 'lobby' | 'searching' | 'connected' | 'ended'
  let isAiChat = false;
  let pendingPrivateRef = null;
  let isPrivateGroup = false;
  let privateRoomCode = '';
  let myPrivateNum = 0;
  let privateMembersMap = {};
  let aiOfferTimer = null;
  let aiCountdownInterval = null;
  let aiOfferCard = null;
  let aiReplyTimer = null;
  let csAiHistory = []; // Gemini contents array
  let currentRoomId = null;
  let currentPartnerUid = null;
  let partnerLastReadAt = 0;
  let totalMsgCount = 0;
  let friendStatus = 'none'; // 'none' | 'sent' | 'received' | 'friends'
  let inlineFriendCard = null;
  let friendPromptShown = false;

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
  const msgElements = new Map();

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
  const friendsBtn = document.getElementById('friends-btn');
  const friendsCountBadge = document.getElementById('friends-count');
  const friendsModal = document.getElementById('friends-modal');
  const friendsCloseBtn = document.getElementById('friends-close');
  const friendsListEl = document.getElementById('friends-list');

  const friendNameModal = document.getElementById('friend-name-modal');
  const friendNameTitle = document.getElementById('friend-name-title');
  const friendNameDesc = document.getElementById('friend-name-desc');
  const friendNameInput = document.getElementById('friend-name-input');
  const friendNameCancel = document.getElementById('friend-name-cancel');
  const friendNameSave = document.getElementById('friend-name-save');

  const directInviteModal = document.getElementById('direct-invite-modal');
  const directInviteDesc = document.getElementById('direct-invite-desc');
  const directInviteAccept = document.getElementById('direct-invite-accept');
  const directInviteDecline = document.getElementById('direct-invite-decline');

  const onlineCountEl = document.getElementById('online-count');
  const installBtn = document.getElementById('install-btn');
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
  const plusBtn = document.getElementById('plus-btn');
  const plusMenu = document.getElementById('plus-menu');
  const toolTttBtn = document.getElementById('tool-ttt-btn');
  const toolDoodleBtn = document.getElementById('tool-doodle-btn');
  const toolVoiceNoteBtn = document.getElementById('tool-voice-note-btn');
  const toolVoiceCallBtn = document.getElementById('tool-voice-call-btn');
  const toolVanishBtn = document.getElementById('tool-vanish-btn');
  const vanishStateBadge = document.getElementById('vanish-state-badge');
  const vanishPill = document.getElementById('vanish-pill');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');

  // Mini-game, Doodle, Voice Note & Voice Call elements
  const gameDock = document.getElementById('game-dock');
  const gameStatusText = document.getElementById('game-status-text');
  const gameRematchBtn = document.getElementById('game-rematch-btn');
  const gameCloseBtn = document.getElementById('game-close-btn');
  const tttCells = Array.from(document.querySelectorAll('.ttt-cell'));

  const doodleModal = document.getElementById('doodle-modal');
  const doodleCanvas = document.getElementById('doodle-canvas');
  const doodleCloseBtn = document.getElementById('doodle-close');
  const penThinBtn = document.getElementById('pen-thin');
  const penBoldBtn = document.getElementById('pen-bold');
  const doodleClearBtn = document.getElementById('doodle-clear');
  const doodleSendBtn = document.getElementById('doodle-send');

  const voiceRecBar = document.getElementById('voice-rec-bar');
  const voiceRecTimer = document.getElementById('voice-rec-timer');
  const voiceCancelBtn = document.getElementById('voice-cancel-btn');
  const voiceSendBtn = document.getElementById('voice-send-btn');

  const callBar = document.getElementById('call-bar');
  const callStatusText = document.getElementById('call-status-text');
  const callMuteBtn = document.getElementById('call-mute-btn');
  const callAcceptBtn = document.getElementById('call-accept-btn');
  const callEndBtn = document.getElementById('call-end-btn');
  const remoteAudio = document.getElementById('remote-audio');

  // New v14 elements: Accent, Mech Sound, Private Room, Tod/WYR, Watch, Live Whiteboard
  const mechSoundToggle = document.getElementById('mech-sound-toggle');
  const roomCodeInput = document.getElementById('room-code-input');
  const joinRoomBtn = document.getElementById('join-room-btn');
  const createRoomBtn = document.getElementById('create-room-btn');

  const toolWordChainBtn = document.getElementById('tool-wordchain-btn');
  const wordChainDock = document.getElementById('wordchain-dock');
  const wcTimerBadge = document.getElementById('wc-timer-badge');
  const wcTimerFill = document.getElementById('wc-timer-fill');
  const wcScoreMe = document.getElementById('wc-score-me');
  const wcScoreOpp = document.getElementById('wc-score-opp');
  const wcTurnText = document.getElementById('wc-turn-text');
  const wcWordDisplay = document.getElementById('wc-word-display');
  const wcNextHint = document.getElementById('wc-next-hint');
  const wcTrail = document.getElementById('wc-trail');
  const wcForm = document.getElementById('wc-form');
  const wcInput = document.getElementById('wc-input');
  const wcSubmitBtn = document.getElementById('wc-submit-btn');
  const wcResetBtn = document.getElementById('wc-reset-btn');
  const wcCloseBtn = document.getElementById('wc-close-btn');
  const wcError = document.getElementById('wc-error');
  const toolBoardBtn = document.getElementById('tool-board-btn');

  const boardDock = document.getElementById('board-dock');
  const liveBoardCanvas = document.getElementById('live-board-canvas');
  const boardClearBtn = document.getElementById('board-clear-btn');
  const boardCloseBtn = document.getElementById('board-close-btn');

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
  // THEME (PERSISTENT LIGHT / AMOLED DARK)
  // ============================================================
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    themeIconMoon.classList.toggle('hidden', isDark);
    themeIconSun.classList.toggle('hidden', !isDark);
    themeToggleBtn.title = isDark ? 'Light Mode' : 'Dark Mode';
    if (metaThemeColor) metaThemeColor.setAttribute('content', isDark ? '#000000' : '#FFFFFF');
    try { localStorage.setItem('sl_theme', isDark ? 'dark' : 'light'); } catch (_) {}
    try {
      if (window.AndroidSystemBars && typeof window.AndroidSystemBars.setTheme === 'function') {
        window.AndroidSystemBars.setTheme(isDark);
      }
      const sb = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.StatusBar;
      if (sb) {
        sb.setBackgroundColor({ color: isDark ? '#000000' : '#FFFFFF' }).catch(() => {});
        sb.setStyle({ style: isDark ? 'DARK' : 'LIGHT' }).catch(() => {});
      }
    } catch (_) {}
  }

  let initialTheme = 'light';
  try { initialTheme = localStorage.getItem('sl_theme') || 'light'; } catch (_) {}
  applyTheme(initialTheme);
  themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // Persist 18+ confirmation & sound preference across restarts
  try {
    if (localStorage.getItem('sl_age_ok') === '1' && ageConfirm) {
      ageConfirm.checked = true;
    }
    if (ageConfirm) {
      ageConfirm.addEventListener('change', () => {
        try { localStorage.setItem('sl_age_ok', ageConfirm.checked ? '1' : '0'); } catch (_) {}
      });
    }
    const savedSound = localStorage.getItem('sl_sound');
    if (savedSound === '0') {
      soundEnabled = false;
      soundIconOn.classList.add('hidden');
      soundIconOff.classList.remove('hidden');
      soundToggleBtn.title = 'Sound Off';
    }
  } catch (_) {}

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
    } else if (kind === 'key') {
      // Crisp mechanical switch click
      playTone(ctx, { type: 'triangle', startFreq: 1150, endFreq: 420, startTime: now, duration: 0.018, volume: 0.032 });
    } else if (kind === 'notif') {
      // Premium WhatsApp/Messenger-style dual chime
      playTone(ctx, { type: 'sine', startFreq: 880, startTime: now, duration: 0.14, volume: 0.085 });
      playTone(ctx, { type: 'sine', startFreq: 1174.66, startTime: now + 0.09, duration: 0.22, volume: 0.075 });
    }
  }

  soundToggleBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    try { localStorage.setItem('sl_sound', soundEnabled ? '1' : '0'); } catch (_) {}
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

  function getPresenceState() {
    if (typeof isAiChat !== 'undefined' && isAiChat) return 'cs-ai';
    if (typeof chatState !== 'undefined') {
      if (chatState === 'connected') return 'chatting';
      if (chatState === 'searching') return (typeof pendingPrivateRef !== 'undefined' && pendingPrivateRef) ? 'private-wait' : 'searching';
      if (chatState === 'ended') return 'ended';
    }
    return 'lobby';
  }

  function detectOsAndBrowser() {
    const ua = navigator.userAgent || '';
    let os = 'Unknown OS';
    if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10/11';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Android\s([\d.]+)/i.test(ua)) os = `Android ${ua.match(/Android\s([\d.]+)/i)[1]}`;
    else if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Mac OS X/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = 'Browser';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
    else if (/Chrome\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua)) browser = 'Safari';
    return { os, browser };
  }

  let cachedGeoInfo = (() => {
    try {
      const r = sessionStorage.getItem('sl_geo_info');
      return r ? JSON.parse(r) : null;
    } catch (_) { return null; }
  })();

  if (!cachedGeoInfo) {
    fetch('https://ipwho.is/')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.success !== false && (d.city || d.country)) {
          cachedGeoInfo = {
            city: d.city || '',
            country: d.country || '',
            isp: (d.connection && d.connection.isp) ? d.connection.isp : ''
          };
          try { sessionStorage.setItem('sl_geo_info', JSON.stringify(cachedGeoInfo)); } catch (_) {}
          sendHeartbeat();
        }
      })
      .catch(() => {});
  }

  function sendHeartbeat() {
    const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent || '');
    const { os, browser } = detectOsAndBrowser();
    const isPwa = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    const netType = (navigator.connection && navigator.connection.effectiveType) ? navigator.connection.effectiveType : '';
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) {}
    const locStr = cachedGeoInfo
      ? [cachedGeoInfo.city, cachedGeoInfo.country].filter(Boolean).join(', ')
      : '';

    presenceRef.set({
      active: true,
      state: getPresenceState(),
      region: typeof selectedRegion !== 'undefined' ? selectedRegion : 'Global',
      mood: typeof selectedMood !== 'undefined' ? selectedMood : 'Chill',
      device: isMobile ? 'Mobile' : 'Desktop',
      os,
      browser,
      pwa: Boolean(isPwa),
      screen: `${window.screen.width}x${window.screen.height}`,
      lang: navigator.language || '',
      tz,
      net: netType,
      location: locStr,
      isp: cachedGeoInfo ? (cachedGeoInfo.isp || '') : '',
      roomId: (typeof currentRoomId !== 'undefined' && currentRoomId) ? currentRoomId : null,
      partnerUid: (typeof currentPartnerUid !== 'undefined' && currentPartnerUid) ? currentPartnerUid : null,
      ts: firebase.database.ServerValue.TIMESTAMP
    }).catch(() => {});
  }

  function isUserOnline(uid) {
    if (!latestPresenceSnap || !latestPresenceSnap.exists()) return false;
    const child = latestPresenceSnap.child(uid);
    if (!child.exists()) return false;
    const val = child.val();
    const ts = val && typeof val.ts === 'number' ? val.ts : 0;
    return ts > 0 && (Date.now() - ts) < PRESENCE_TTL_MS;
  }

  function refreshOnlineCount() {
    if (!latestPresenceSnap || !latestPresenceSnap.exists()) {
      onlineCountEl.textContent = '1';
      return;
    }
    const now = Date.now();
    let activeCount = 0;
    let bdCount = 0;
    let globalCount = 0;
    let queueCount = 0;
    latestPresenceSnap.forEach((child) => {
      const val = child.val();
      const ts = val && typeof val.ts === 'number' ? val.ts : 0;
      const age = now - ts;
      if (child.key === myUid || (ts > 0 && age < PRESENCE_TTL_MS)) {
        activeCount++;
        const reg = (val && val.region) ? String(val.region).toUpperCase() : 'BD';
        if (reg === 'BD') bdCount++;
        else globalCount++;
        if (val && val.state === 'searching') queueCount++;
      } else if (ts > 0 && age > PRESENCE_STALE_MS) {
        db.ref(`presence/${child.key}`).remove().catch(() => {});
      }
    });
    onlineCountEl.textContent = Math.max(1, activeCount);
    const regionLivePill = document.getElementById('region-live-pill');
    if (regionLivePill) {
      regionLivePill.textContent = `BD: ${bdCount} • Global: ${globalCount} • Queue: ${queueCount}`;
    }
    if (!friendsModal.classList.contains('hidden')) renderFriendsList();
  }

  let wasConnectedOnce = false;
  db.ref('.info/connected').on('value', (snap) => {
    if (snap.val() === true) {
      presenceRef.onDisconnect().remove();
      myInviteRef.onDisconnect().remove();
      sendHeartbeat();
      if (wasConnectedOnce) {
        showToast('Back online!');
      }
      wasConnectedOnce = true;
    } else if (wasConnectedOnce) {
      showToast('Reconnecting...');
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

  // Incoming match invite OR direct friend chat invite
  let pendingDirectInvite = null;
  myInviteRef.on('value', (snap) => {
    if (!snap.exists()) return;
    const invite = snap.val();
    if (!invite || !invite.roomId) return;

    if (invite.type === 'unfriend') {
      myInviteRef.remove();
      const friend = getFriendById(invite.from);
      if (friend) {
        friend.unfriended = true;
        persistFriends();
        if (!friendsModal.classList.contains('hidden')) renderFriendsList();
        showToast(`${friend.name} unfriended you`);
      }
      return;
    }

    if (invite.type === 'friend_readd') {
      myInviteRef.remove();
      const friend = getFriendById(invite.from);
      if (friend) {
        friend.unfriended = false;
        persistFriends();
        if (!friendsModal.classList.contains('hidden')) renderFriendsList();
        if (typeof showWhatsAppBanner === 'function') {
          showWhatsAppBanner(friend, 'Added you back as a friend!', `df_${[myUid, friend.id].sort().join('_')}`);
        } else {
          showToast(`${friend.name} added you back!`);
        }
      }
      return;
    }

    if (invite.type === 'reconnect') {
      myInviteRef.remove();
      pendingDirectInvite = invite;
      const tEl = document.getElementById('direct-invite-title');
      if (tEl) tEl.textContent = 'Reconnect Request';
      directInviteDesc.textContent = 'Your previous stranger wants to reconnect with you!';
      directInviteModal.classList.remove('hidden');
      playSound('notif');
      return;
    }

    if (invite.type === 'reconnect_accept') {
      myInviteRef.remove();
      const pending = window.__slPendingReconnect;
      if (pending && pending.roomId === invite.roomId && chatState !== 'connected') {
        if (pending.timer) clearTimeout(pending.timer);
        window.__slPendingReconnect = null;
        leaveQueue();
        cleanupRoom(true);
        showChatView();
        joinRoom(invite.roomId, invite.from, invite.region || pending.region || 'BD', []);
        showToast('Stranger accepted! Reconnected ⚡');
      }
      return;
    }

    if (invite.type === 'reconnect_decline') {
      myInviteRef.remove();
      const pending = window.__slPendingReconnect;
      if (pending && pending.roomId === invite.roomId) {
        if (pending.timer) clearTimeout(pending.timer);
        window.__slPendingReconnect = null;
        if (pending.btn) {
          pending.btn.textContent = 'Declined';
          pending.btn.disabled = true;
        }
      }
      db.ref(`rooms/${invite.roomId}`).remove().catch(() => {});
      showToast('Stranger declined the reconnect request.');
      return;
    }

    if (invite.type === 'friend_chat') {
      myInviteRef.remove();
      const friend = getFriendById(invite.from);
      if (!friend) return;
      if (currentPartnerUid === friend.id && chatState === 'connected') return;
      if (typeof showWhatsAppBanner === 'function') {
        showWhatsAppBanner(friend, 'Started a chat with you — tap to open', invite.roomId);
      } else {
        pendingDirectInvite = invite;
        const tEl = document.getElementById('direct-invite-title');
        if (tEl) tEl.textContent = 'Friend wants to chat';
        directInviteDesc.textContent = `${friend.name} wants to start a private chat with you.`;
        directInviteModal.classList.remove('hidden');
        playSound('notif');
      }
      return;
    }

    if (chatState !== 'searching') {
      myInviteRef.remove();
      return;
    }
    myInviteRef.remove();
    leaveQueue();
    joinRoom(invite.roomId, invite.from, invite.region, invite.sharedInterests || []);
  });

  directInviteAccept.addEventListener('click', () => {
    if (!pendingDirectInvite) return;
    const inv = pendingDirectInvite;
    pendingDirectInvite = null;
    directInviteModal.classList.add('hidden');
    if (inv.type === 'reconnect' && inv.from) {
      db.ref(`invites/${inv.from}`).set({
        type: 'reconnect_accept',
        from: myUid,
        roomId: inv.roomId,
        region: inv.region || 'BD',
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    }
    leaveQueue();
    cleanupRoom(true);
    showChatView();
    joinRoom(inv.roomId, inv.from, inv.region || 'BD', []);
  });

  directInviteDecline.addEventListener('click', () => {
    const inv = pendingDirectInvite;
    pendingDirectInvite = null;
    directInviteModal.classList.add('hidden');
    if (inv && inv.type === 'reconnect' && inv.from) {
      db.ref(`invites/${inv.from}`).set({
        type: 'reconnect_decline',
        from: myUid,
        roomId: inv.roomId,
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    }
  });

  // ============================================================
  // READ RECEIPT WATERMARK (Sent -> Seen)
  // ============================================================
  function publishReadWatermark() {
    if (chatState !== 'connected' || !currentRoomId) return;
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
    if (!chatMenu.classList.contains('hidden') && !chatMenu.contains(e.target) && !chatMenuBtn.contains(e.target)) {
      chatMenu.classList.add('hidden');
    }
  });
  saveChatBtn.addEventListener('click', () => chatMenu.classList.add('hidden'));
  reportBtn.addEventListener('click', () => chatMenu.classList.add('hidden'));
  const menuVibeBtn = document.getElementById('menu-vibe-btn');
  const menuPrefsBtn = document.getElementById('menu-prefs-btn');
  if (menuVibeBtn) {
    menuVibeBtn.addEventListener('click', () => {
      chatMenu.classList.add('hidden');
      const vm = document.getElementById('ai-vibe-modal');
      if (vm) vm.classList.remove('hidden');
    });
  }
  if (menuPrefsBtn) {
    menuPrefsBtn.addEventListener('click', () => {
      chatMenu.classList.add('hidden');
      const sm = document.getElementById('settings-modal');
      if (sm) sm.classList.remove('hidden');
    });
  }

  // ============================================================
  // FRIENDS LIST MODAL & NICKNAME PROMPT
  // ============================================================
  let pendingFriendAction = null; // { mode: 'send' | 'accept', partnerUid }

  function updateFriendsBadge() {
    const count = savedFriends.length;
    friendsCountBadge.textContent = String(count);
    friendsCountBadge.classList.toggle('hidden', count === 0);
  }
  updateFriendsBadge();

  function openFriendNamePrompt(mode, partnerUid) {
    pendingFriendAction = { mode, partnerUid };
    friendNameTitle.textContent = mode === 'accept' ? 'Accept & save friend' : 'Save friend as';
    friendNameDesc.textContent = mode === 'accept'
      ? 'Enter a nickname to save this friend in your Friends list.'
      : 'Enter a nickname for this friend before sending your request.';
    friendNameSave.textContent = mode === 'accept' ? 'Save & Accept' : 'Save & Send';
    const existing = getFriendById(partnerUid);
    friendNameInput.value = existing ? existing.name : '';
    friendNameModal.classList.remove('hidden');
    setTimeout(() => friendNameInput.focus(), 40);
  }

  function closeFriendNamePrompt() {
    pendingFriendAction = null;
    friendNameModal.classList.add('hidden');
  }

  friendNameCancel.addEventListener('click', closeFriendNamePrompt);

  function submitFriendName() {
    if (!pendingFriendAction) return;
    const name = friendNameInput.value.trim();
    if (!name) {
      friendNameInput.focus();
      return;
    }
    const { mode, partnerUid } = pendingFriendAction;
    upsertFriend(partnerUid, name);
    snapshotCurrentChatToFriend(partnerUid);
    closeFriendNamePrompt();

    if (mode === 'send') {
      if (chatState === 'connected' && currentRoomId) {
        friendStatus = 'sent';
        renderInlineFriendCard('sent');
        db.ref(`rooms/${currentRoomId}/friendReq/${myUid}`).set(true).catch(() => {});
        showToast(`Saved as ${name}`);
      }
    } else if (mode === 'accept') {
      if (chatState === 'connected' && currentRoomId) {
        db.ref(`rooms/${currentRoomId}/friendReq/${myUid}`).set(true).catch(() => {});
        setFriendsConnected();
        showToast(`Saved as ${name}`);
      }
    }
  }

  friendNameSave.addEventListener('click', submitFriendName);
  friendNameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitFriendName();
    }
  });

  function renderFriendsList() {
    friendsListEl.innerHTML = '';
    if (savedFriends.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'friends-empty';
      empty.textContent = 'No friends saved yet. After exchanging 10 messages in a chat, tap "+ Add Friend" to save someone here.';
      friendsListEl.appendChild(empty);
      return;
    }

    savedFriends.forEach((f) => {
      const online = isUserOnline(f.id);
      const row = document.createElement('div');
      row.className = 'friend-row';

      const info = document.createElement('div');
      info.className = 'friend-info';
      const dot = document.createElement('span');
      dot.className = `friend-dot${online ? ' online' : ''}`;
      const meta = document.createElement('div');
      meta.className = 'friend-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'friend-name';
      nameEl.textContent = f.name;
      const history = friendChats[f.id] || [];
      const lastMsg = history.length > 0 ? history[history.length - 1] : null;
      const subEl = document.createElement('div');
      subEl.className = lastMsg ? 'friend-last-msg' : 'friend-sub';
      subEl.textContent = f.unfriended
        ? 'Unfriended • History saved'
        : (lastMsg
          ? (lastMsg.deleted ? 'Message unsent' : `${lastMsg.from === myUid ? 'You: ' : ''}${lastMsg.text}`)
          : (online ? 'Online now' : 'Offline'));
      meta.appendChild(nameEl);
      meta.appendChild(subEl);
      info.appendChild(dot);
      info.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'friend-row-actions';

      if (f.unfriended) {
        const histBtn = document.createElement('button');
        histBtn.type = 'button';
        histBtn.className = 'btn-outline-sm';
        histBtn.textContent = 'History';
        histBtn.addEventListener('click', () => openFriendHistory(f));

        const reAddBtn = document.createElement('button');
        reAddBtn.type = 'button';
        reAddBtn.className = 'btn-accept-sm';
        reAddBtn.textContent = 'Add Friend';
        reAddBtn.addEventListener('click', () => reAddFriendById(f.id));

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-outline-sm';
        delBtn.textContent = 'Delete Chat';
        delBtn.addEventListener('click', () => deleteFriendChatById(f.id));

        const remBtn = document.createElement('button');
        remBtn.type = 'button';
        remBtn.className = 'friend-remove-btn';
        remBtn.textContent = '×';
        remBtn.title = 'Remove from list';
        remBtn.addEventListener('click', () => unfriendById(f.id));

        actions.appendChild(histBtn);
        actions.appendChild(reAddBtn);
        actions.appendChild(delBtn);
        actions.appendChild(remBtn);
      } else {
        const chatBtn = document.createElement('button');
        chatBtn.type = 'button';
        chatBtn.className = online ? 'btn-accept-sm' : 'btn-outline-sm';
        chatBtn.textContent = online ? 'Chat' : 'Message';
        chatBtn.addEventListener('click', () => startDirectFriendChat(f, online));

        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'btn-outline-sm';
        muteBtn.style.padding = '6px 10px';
        const muted = typeof isFriendMuted === 'function' && isFriendMuted(f.id);
        muteBtn.textContent = muted ? '🔕' : '🔔';
        muteBtn.title = muted ? 'Unmute notifications' : 'Mute notifications';
        muteBtn.addEventListener('click', () => {
          if (typeof toggleMuteFriend === 'function') {
            const nowMuted = toggleMuteFriend(f.id);
            muteBtn.textContent = nowMuted ? '🔕' : '🔔';
            showToast(nowMuted ? `${f.name} muted` : `${f.name} unmuted`);
          }
        });

        const delChatBtn = document.createElement('button');
        delChatBtn.type = 'button';
        delChatBtn.className = 'btn-outline-sm';
        delChatBtn.style.padding = '6px 9px';
        delChatBtn.textContent = '🗑️';
        delChatBtn.title = 'Delete chat';
        delChatBtn.addEventListener('click', () => deleteFriendChatById(f.id));

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'friend-remove-btn';
        removeBtn.textContent = '×';
        removeBtn.title = 'Unfriend';
        removeBtn.addEventListener('click', () => unfriendById(f.id));

        actions.appendChild(chatBtn);
        actions.appendChild(muteBtn);
        actions.appendChild(delChatBtn);
        actions.appendChild(removeBtn);
      }

      row.appendChild(info);
      row.appendChild(actions);
      friendsListEl.appendChild(row);
    });
  }

  function loadSavedHistoryIntoFeed(partnerUid) {
    const history = friendChats[partnerUid];
    if (!Array.isArray(history) || history.length === 0) return;
    addSystemMessage('Previous messages (saved on your device)');
    history.forEach((m) => {
      if (m && m.id && (m.text || m.deleted)) {
        addChatBubble(m.id, { ...m }, true);
      }
    });
    scrollToBottom(true);
  }

  async function startDirectFriendChat(friend, isOnline) {
    friendsModal.classList.add('hidden');
    leaveQueue();
    cleanupRoom(true);
    clearMessages();
    showChatView();

    const pair = [myUid, friend.id].sort();
    const roomId = `df_${pair[0]}_${pair[1]}`;
    if (isOnline) {
      db.ref(`invites/${friend.id}`).set({
        type: 'friend_chat',
        roomId,
        from: myUid,
        region: selectedRegion,
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    }
    joinRoom(roomId, friend.id, 'Friend', []);
    if (!isOnline) {
      addSystemMessage(`${friend.name} is currently offline — your messages will wait in their inbox.`);
    }
  }

  friendsBtn.addEventListener('click', () => {
    pushAppHistoryState('friends');
    renderFriendsList();
    friendsModal.classList.remove('hidden');
  });
  friendsCloseBtn.addEventListener('click', () => friendsModal.classList.add('hidden'));
  [friendsModal, friendNameModal, directInviteModal].forEach((m) => {
    m.addEventListener('click', (e) => {
      if (e.target === m) {
        if (m === directInviteModal && pendingDirectInvite) {
          directInviteDecline.click();
        } else {
          m.classList.add('hidden');
        }
      }
    });
  });

  // ============================================================
  // INLINE ADD FRIEND (NEAR RECENT MESSAGES AT 10 MSGS)
  // ============================================================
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
      label.textContent = 'Friend request sent • Waiting…';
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
        if (chatState !== 'connected' || !currentPartnerUid) return;
        openFriendNamePrompt('accept', currentPartnerUid);
      });
      actions.appendChild(ignoreBtn);
      actions.appendChild(acceptBtn);
      inlineFriendCard.appendChild(label);
      inlineFriendCard.appendChild(actions);
    } else if (mode === 'friends') {
      const saved = currentPartnerUid ? getFriendById(currentPartnerUid) : null;
      inlineFriendCard.classList.add('is-friends');
      inlineFriendCard.textContent = saved
        ? `✓ Saved "${saved.name}" to your Friends list!`
        : '✓ You and Stranger are now friends!';
    }

    chatMessages.appendChild(inlineFriendCard);
    scrollToBottom(true);
  }

  function maybeUnlockAddFriend() {
    if (chatState !== 'connected' || isAiChat || friendPromptShown || friendStatus !== 'none') return;
    if (currentPartnerUid && getFriendById(currentPartnerUid)) return;
    if (totalMsgCount >= FRIEND_MSG_THRESHOLD) {
      friendPromptShown = true;
      renderInlineFriendCard('offer');
      playSound('react');
    }
  }

  function setFriendsConnected() {
    friendStatus = 'friends';
    const saved = currentPartnerUid ? getFriendById(currentPartnerUid) : null;
    if (saved) {
      chatStatusTitle.textContent = saved.name;
    }
    renderInlineFriendCard('friends');
    playSound('match');
  }

  function sendFriendRequest() {
    if (chatState !== 'connected' || friendStatus !== 'none' || !currentPartnerUid) return;
    openFriendNamePrompt('send', currentPartnerUid);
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
    stopChatTimer();
    resetSkipConfirm();
    resetFriendState();
    cancelComposerMode();
    closeActionPopover();
    lobbyView.classList.remove('hidden');
    chatView.classList.add('hidden');
    csFooter.classList.remove('hidden');
    document.body.classList.remove('in-chat-mode');
    typingIndicator.classList.add('hidden');
  }

  function pushAppHistoryState(name) {
    try {
      window.history.pushState({ slView: name }, '');
    } catch (_) {}
  }

  function showChatView() {
    if (chatView.classList.contains('hidden')) {
      pushAppHistoryState('chat');
    }
    lobbyView.classList.add('hidden');
    chatView.classList.remove('hidden');
    csFooter.classList.add('hidden');
    document.body.classList.add('in-chat-mode');
  }

  window.addEventListener('popstate', () => {
    if (typeof actionBackdrop !== 'undefined' && actionBackdrop && !actionBackdrop.classList.contains('hidden')) {
      closeActionPopover();
      return;
    }
    if (typeof friendNameModal !== 'undefined' && friendNameModal && !friendNameModal.classList.contains('hidden')) {
      closeFriendNamePrompt();
      return;
    }
    if (typeof friendsModal !== 'undefined' && friendsModal && !friendsModal.classList.contains('hidden')) {
      friendsModal.classList.add('hidden');
      return;
    }
    if (typeof reportModal !== 'undefined' && reportModal && !reportModal.classList.contains('hidden')) {
      reportModal.classList.add('hidden');
      return;
    }
    if (typeof safetyModal !== 'undefined' && safetyModal && !safetyModal.classList.contains('hidden')) {
      safetyModal.classList.add('hidden');
      return;
    }
    if (typeof doodleModal !== 'undefined' && doodleModal && !doodleModal.classList.contains('hidden')) {
      doodleModal.classList.add('hidden');
      return;
    }
    if (typeof boardDock !== 'undefined' && boardDock && !boardDock.classList.contains('hidden')) {
      closeBoardDock();
      return;
    }
    if (!chatView.classList.contains('hidden')) {
      leaveQueue();
      if (typeof cancelPendingPrivateRoom === 'function') cancelPendingPrivateRoom();
      cleanupRoom(true);
      showLobby();
    }
  });

  function setStatus(mode, title, sub) {
    chatStatusDot.className = `status-dot ${mode}`;
    chatStatusTitle.textContent = title;
    chatStatusSub.textContent = sub;
  }

  function setComposerEnabled(enabled) {
    messageInput.disabled = !enabled;
    sendBtn.disabled = !enabled;
    plusBtn.disabled = !enabled;
    if (!enabled) {
      plusMenu.classList.add('hidden');
    }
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
      scrollBottomBtn.classList.remove('has-unread');
      scrollBottomBtn.textContent = '↓';
    } else {
      scrollBottomBtn.classList.remove('hidden');
      scrollBottomBtn.classList.add('has-unread');
      scrollBottomBtn.textContent = '↓ New message';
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
        const who = item.from === myUid ? 'You' : 'Stranger';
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
    replyPreviewSender.textContent = msg.from === myUid ? 'Replying to Yourself' : 'Replying to Stranger';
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
      if (currentMine === emoji) delete entry.data.reactions[myUid];
      else { entry.data.reactions[myUid] = emoji; playSound('react'); }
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

  function applyUnsentToUi(msgId, isMine, isVanished = false) {
    const entry = msgElements.get(msgId);
    if (!entry) return;
    if (entry.vanishTimer) {
      clearInterval(entry.vanishTimer);
      entry.vanishTimer = null;
    }
    entry.data.deleted = true;
    entry.data.vanished = Boolean(isVanished);
    entry.data.text = '';
    entry.data.reactions = null;
    entry.bubble.classList.add('unsent');
    entry.bubble.innerHTML = '';
    const t = document.createElement('div');
    t.textContent = isVanished ? 'Message vanished' : (isMine ? 'You unsent a message' : 'Stranger unsent a message');
    entry.bubble.appendChild(t);
    entry.reactionsEl.innerHTML = '';
    if (entry.vanishTag) entry.vanishTag.remove();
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
      t.textContent = msgData.vanished ? 'Message vanished' : (msgData.from === myUid ? 'You unsent a message' : 'Stranger unsent a message');
      bubble.appendChild(t);
      return;
    }

    bubble.classList.remove('unsent');
    if (msgData.replyTo && msgData.replyTo.text) {
      const quote = document.createElement('div');
      quote.className = 'reply-quote';
      const qSender = document.createElement('span');
      qSender.className = 'reply-quote-sender';
      qSender.textContent = msgData.replyTo.from === myUid
        ? (isPrivateGroup && myPrivateNum ? `You (Stranger ${myPrivateNum})` : 'You')
        : (isPrivateGroup && msgData.replyTo.senderNum ? `Stranger ${msgData.replyTo.senderNum}` : 'Stranger');
      const qText = document.createElement('span');
      qText.className = 'reply-quote-text';
      qText.textContent = msgData.replyTo.text;
      quote.appendChild(qSender);
      quote.appendChild(qText);
      bubble.appendChild(quote);
    }

    if (msgData.type === 'doodle' && msgData.image) {
      const img = document.createElement('img');
      img.className = 'doodle-img';
      img.src = msgData.image;
      img.alt = 'Doodle sketch';
      bubble.appendChild(img);
      return;
    }

    if (msgData.type === 'photo' && msgData.image) {
      const isMine = msgData.from === myUid;
      const wrap = document.createElement('div');
      wrap.className = 'photo-blur-wrap' + (isMine ? '' : ' blurred');
      const img = document.createElement('img');
      img.className = 'photo-blur-img';
      img.src = msgData.image;
      img.alt = 'Shared photo';
      const badge = document.createElement('div');
      badge.className = 'photo-reveal-badge';
      badge.textContent = '👁️ Tap to reveal photo';
      wrap.appendChild(img);
      wrap.appendChild(badge);
      wrap.addEventListener('click', (e) => {
        e.stopPropagation();
        wrap.classList.toggle('blurred');
      });
      bubble.appendChild(wrap);
      return;
    }

    if (msgData.type === 'voice' && msgData.audio) {
      const audio = document.createElement('audio');
      audio.className = 'voice-audio';
      audio.controls = true;
      audio.src = msgData.audio;
      bubble.appendChild(audio);
      return;
    }

    if (msgData.type === 'tod') {
      const card = document.createElement('div');
      card.className = 'prompt-card';
      const tag = document.createElement('div');
      tag.className = 'prompt-card-tag';
      tag.textContent = (msgData.kind || '').toLowerCase() === 'dare' ? '🎡 DARE' : '🎡 TRUTH';
      const q = document.createElement('div');
      q.className = 'prompt-card-q';
      q.textContent = msgData.text || msgData.prompt || '';
      card.appendChild(tag);
      card.appendChild(q);
      bubble.appendChild(card);
      return;
    }

    if (msgData.type === 'wyr') {
      const card = document.createElement('div');
      card.className = 'prompt-card';
      const tag = document.createElement('div');
      tag.className = 'prompt-card-tag';
      tag.textContent = '⚖️ WOULD YOU RATHER';
      const optsWrap = document.createElement('div');
      optsWrap.className = 'wyr-options';
      const votes = msgData.votes || {};
      const myVote = votes[myUid];
      ['A', 'B'].forEach((optKey) => {
        const optText = optKey === 'A' ? msgData.optA : msgData.optB;
        const count = Object.values(votes).filter((v) => v === optKey).length;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `wyr-opt-btn${myVote === optKey ? ' voted' : ''}`;
        const spanL = document.createElement('span');
        spanL.textContent = `${optKey}. ${optText}`;
        const spanR = document.createElement('span');
        spanR.textContent = count > 0 ? `${count} ✓` : '';
        btn.appendChild(spanL);
        btn.appendChild(spanR);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          voteWyr(msgData.id, optKey);
        });
        optsWrap.appendChild(btn);
      });
      card.appendChild(tag);
      card.appendChild(optsWrap);
      bubble.appendChild(card);
      return;
    }

    const textEl = document.createElement('div');
    if (msgData.from === CS_AI_UID && typeof msgData.text === 'string' && msgData.text.includes('https://')) {
      const parts = msgData.text.split(/(https:\/\/[^\s<>"']+)/g);
      parts.forEach((part) => {
        if (/^https:\/\//.test(part)) {
          const m = part.match(/^(https:\/\/[^\s<>"']*?)([.,!?;:)\]]+)?$/);
          const cleanUrl = m ? m[1] : part;
          const trailing = m && m[2] ? m[2] : '';
          const a = document.createElement('a');
          a.href = cleanUrl;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.className = 'ai-inline-link';
          a.textContent = cleanUrl;
          a.addEventListener('click', (ev) => ev.stopPropagation());
          textEl.appendChild(a);
          if (trailing) textEl.appendChild(document.createTextNode(trailing));
        } else {
          textEl.appendChild(document.createTextNode(part));
        }
      });
    } else {
      const txt = String(msgData.text || '');
      const mentionRe = /(@Stranger AI|@ai\b)/gi;
      if (mentionRe.test(txt)) {
        mentionRe.lastIndex = 0;
        txt.split(mentionRe).forEach((part) => {
          if (/^(@Stranger AI|@ai)$/i.test(part)) {
            const sp = document.createElement('span');
            sp.className = 'mention-highlight';
            sp.textContent = '@Stranger AI';
            textEl.appendChild(sp);
          } else if (part) {
            textEl.appendChild(document.createTextNode(part));
          }
        });
      } else {
        textEl.textContent = txt;
      }
    }
    bubble.appendChild(textEl);
  }

  function addChatBubble(msgId, msgData, isHistory = false) {
    if (msgElements.has(msgId)) return;
    const isMe = msgData.from === myUid;
    const sender = isMe ? 'me' : 'stranger';

    const row = document.createElement('div');
    const prevEl = chatMessages.lastElementChild;
    const isGrouped = prevEl && prevEl.classList && prevEl.classList.contains('msg-row') && prevEl.classList.contains(sender);
    row.className = `msg-row ${sender}${isGrouped ? ' msg-grouped' : ''}`;
    row.dataset.msgId = msgId;

    // Swipe-to-Reply mobile gesture
    let swipeStartX = 0, swipeStartY = 0, swipeDx = 0, swiping = false;
    row.addEventListener('touchstart', (e) => {
      if (chatState !== 'connected' || !e.touches || !e.touches[0]) return;
      swipeStartX = e.touches[0].clientX;
      swipeStartY = e.touches[0].clientY;
      swipeDx = 0;
      swiping = true;
    }, { passive: true });
    row.addEventListener('touchmove', (e) => {
      if (!swiping || !e.touches || !e.touches[0]) return;
      const dx = e.touches[0].clientX - swipeStartX;
      const dy = Math.abs(e.touches[0].clientY - swipeStartY);
      if (dy > 24) { swiping = false; row.style.transform = ''; return; }
      if (dx > 8) {
        swipeDx = Math.min(58, dx);
        row.style.transform = `translateX(${swipeDx}px)`;
      }
    }, { passive: true });
    row.addEventListener('touchend', () => {
      if (swiping && swipeDx >= 44 && chatState === 'connected') {
        const latest = msgElements.get(msgId);
        if (!latest || !latest.data.deleted) {
          haptic(15);
          setReplyMode(latest ? latest.data : msgData);
        }
      }
      swiping = false;
      swipeDx = 0;
      row.style.transform = '';
    });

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

    // Mobile Swipe-Right to Reply
    let swStartX = 0;
    let swStartY = 0;
    let swActive = false;
    bubble.addEventListener('touchstart', (e) => {
      if (chatState !== 'connected' || e.touches.length !== 1) return;
      const latest = msgElements.get(msgId);
      if (latest && latest.data.deleted) return;
      swStartX = e.touches[0].clientX;
      swStartY = e.touches[0].clientY;
      swActive = true;
    }, { passive: true });
    bubble.addEventListener('touchmove', (e) => {
      if (!swActive || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - swStartX;
      const dy = Math.abs(e.touches[0].clientY - swStartY);
      if (dy > 28) { swActive = false; bubble.style.transform = ''; return; }
      if (dx > 8 && dx < 68) {
        bubble.style.transform = `translateX(${dx}px)`;
      }
    }, { passive: true });
    bubble.addEventListener('touchend', (e) => {
      if (!swActive) return;
      swActive = false;
      const endX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : swStartX;
      bubble.style.transform = '';
      if (endX - swStartX > 46) {
        const latest = msgElements.get(msgId);
        if (latest && !latest.data.deleted && typeof startReplyTo === 'function') {
          if (typeof haptic === 'function') haptic(16);
          startReplyTo(latest.data);
        }
      }
    }, { passive: true });

    wrap.appendChild(bubble);

    const reactionsEl = document.createElement('div');
    reactionsEl.className = 'msg-reactions';
    if (!msgData.deleted) renderReactions(reactionsEl, msgData.reactions, msgId);

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    const timeSpan = document.createElement('span');
    let senderLabel = isMe ? (isPrivateGroup && myPrivateNum ? `You (Stranger ${myPrivateNum})` : 'You') : 'Stranger';
    if (!isMe && (msgData.from === 'Stranger AI' || msgData.from === CS_AI_UID)) {
      senderLabel = aiNameConfig || 'Stranger AI';
    } else if (!isMe && isPrivateGroup) {
      const sNum = msgData.senderNum || (privateMembersMap[msgData.from] && privateMembersMap[msgData.from].num);
      if (sNum) senderLabel = `Stranger ${sNum}`;
    } else if (!isMe && !isPrivateGroup) {
      const savedP = getFriendById(msgData.from);
      if (savedP) senderLabel = savedP.name;
    }
    timeSpan.textContent = `${senderLabel} • ${formatTime(msgData.ts)}`;
    meta.appendChild(timeSpan);

    const editedEl = document.createElement('span');
    editedEl.className = 'edited-label';
    if (msgData.editedAt && !msgData.deleted) editedEl.textContent = '• Edited';
    meta.appendChild(editedEl);

    let vanishTag = null;
    if (msgData.vanish && !msgData.deleted) {
      vanishTag = document.createElement('span');
      vanishTag.className = 'vanish-badge';
      vanishTag.textContent = '• ⏳10s';
      meta.appendChild(vanishTag);
    }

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

    const entryObj = { row, bubble, reactionsEl, receiptEl, editedEl, vanishTag, vanishTimer: null, data: msgData };
    msgElements.set(msgId, entryObj);

    if (!msgData.deleted && !isHistory) {
      totalMsgCount++;
      maybeUnlockAddFriend();
    }

    if (msgData.vanish && !msgData.deleted && !isHistory) {
      let remaining = 10;
      entryObj.vanishTimer = setInterval(() => {
        const latest = msgElements.get(msgId);
        if (!latest || latest.data.deleted) {
          clearInterval(entryObj.vanishTimer);
          entryObj.vanishTimer = null;
          return;
        }
        remaining--;
        if (remaining > 0) {
          if (vanishTag) vanishTag.textContent = `• ⏳${remaining}s`;
        } else {
          clearInterval(entryObj.vanishTimer);
          entryObj.vanishTimer = null;
          applyUnsentToUi(msgId, isMe, true);
          if (!isAiChat && currentRoomId && isMe) {
            db.ref(`rooms/${currentRoomId}/messages/${msgId}`).set({
              from: myUid,
              ts: msgData.ts || Date.now(),
              deleted: true,
              vanished: true
            }).catch(() => {});
          }
        }
      }, 1000);
    }

    if (!isHistory && currentPartnerUid && getFriendById(currentPartnerUid)) {
      saveMessageForFriend(currentPartnerUid, { ...msgData, id: msgId });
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
  // MATCHMAKING & ROOM MANAGEMENT
  // ============================================================
  function getSharedInterests(a, b) {
    const setB = new Set(Array.isArray(b) ? b : []);
    return (Array.isArray(a) ? a : []).filter((tag) => setB.has(tag));
  }

  function leaveQueue() {
    clearTimeout(searchRetryTimer);
    clearTimeout(aiOfferTimer);
    clearInterval(aiCountdownInterval);
    searchRetryTimer = null;
    aiOfferTimer = null;
    aiCountdownInterval = null;
    if (aiOfferCard) {
      aiOfferCard.remove();
      aiOfferCard = null;
    }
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
    closeGameDock();
    if (typeof closeWordChainDock === 'function') closeWordChainDock();
    closeBoardDock();
    cancelVoiceNote();
    endVoiceCall(false);
    doodleModal.classList.add('hidden');
    roomListeners.forEach(({ ref, event, cb }) => {
      try { ref.off(event, cb); } catch (_) {}
    });
    roomListeners = [];

    if (currentRoomId) {
      const roomRef = db.ref(`rooms/${currentRoomId}`);
      if (isPrivateGroup && privateRoomCode) {
        const memRef = db.ref(`rooms/__privateRooms__/${privateRoomCode}/members/${myUid}`);
        try { memRef.onDisconnect().cancel(); } catch (_) {}
        const codeCopy = privateRoomCode;
        const roomCopy = currentRoomId;
        memRef.remove().then(() => {
          db.ref(`rooms/__privateRooms__/${codeCopy}/members`).once('value').then((s) => {
            if (!s.exists()) {
              db.ref(`rooms/__privateRooms__/${codeCopy}`).remove().catch(() => {});
              db.ref(`rooms/${roomCopy}`).remove().catch(() => {});
            }
          }).catch(() => {});
        }).catch(() => {});
      } else if (currentRoomId.startsWith('df_')) {
        try { roomRef.child('meta/endedBy').onDisconnect().cancel(); } catch (_) {}
      } else {
        try { roomRef.child('meta/endedBy').onDisconnect().cancel(); } catch (_) {}
        if (notifyEnd) {
          roomRef.child('meta/endedBy').set(myUid).catch(() => {});
          setTimeout(() => {
            roomRef.remove().catch(() => {});
          }, 1200);
        }
      }
      currentRoomId = null;
      currentPartnerUid = null;
    }
    isPrivateGroup = false;
    privateRoomCode = '';
    myPrivateNum = 0;
    privateMembersMap = {};
    isAiChat = false;
    partnerLastReadAt = 0;
  }

  // ============================================================
  // 5s WAIT -> 10s COUNTDOWN Stranger AI OFFER & GEMINI CHAT ENGINE
  // ============================================================
  function showAiOfferCard() {
    if (chatState !== 'searching' || aiOfferCard) return;
    aiOfferCard = document.createElement('div');
    aiOfferCard.className = 'inline-friend-card';

    let secondsLeft = AI_COUNTDOWN_SECS;
    const label = document.createElement('span');
    const updateLabel = () => {
      label.innerHTML = `No stranger found. Connecting to <strong>Stranger AI</strong> in <strong>${secondsLeft}s</strong>`;
    };
    updateLabel();

    const actions = document.createElement('span');
    actions.className = 'inline-friend-actions';

    const waitBtn = document.createElement('button');
    waitBtn.type = 'button';
    waitBtn.className = 'btn-outline-sm';
    waitBtn.textContent = 'Keep Waiting';
    waitBtn.addEventListener('click', () => {
      clearInterval(aiCountdownInterval);
      aiCountdownInterval = null;
      if (aiOfferCard) { aiOfferCard.remove(); aiOfferCard = null; }
      addSystemMessage('Okay, still searching for a real stranger...');
    });

    const nowBtn = document.createElement('button');
    nowBtn.type = 'button';
    nowBtn.className = 'btn-accept-sm';
    nowBtn.textContent = 'Chat Now';
    nowBtn.addEventListener('click', () => {
      if (chatState === 'searching') startCsAiChat();
    });

    actions.appendChild(waitBtn);
    actions.appendChild(nowBtn);
    aiOfferCard.appendChild(label);
    aiOfferCard.appendChild(actions);
    chatMessages.appendChild(aiOfferCard);
    scrollToBottom(true);
    playSound('react');

    clearInterval(aiCountdownInterval);
    aiCountdownInterval = setInterval(() => {
      if (chatState !== 'searching') {
        clearInterval(aiCountdownInterval);
        aiCountdownInterval = null;
        return;
      }
      secondsLeft--;
      if (secondsLeft <= 0) {
        clearInterval(aiCountdownInterval);
        aiCountdownInterval = null;
        startCsAiChat();
      } else {
        updateLabel();
      }
    }, 1000);
  }

  async function askGeminiCsAi(userText) {
    csAiHistory.push({ role: 'user', parts: [{ text: userText }] });
    if (csAiHistory.length > aiMemoryConfig) csAiHistory = csAiHistory.slice(-aiMemoryConfig);

    if (!CS_AI_PROXY_URL) {
      return "Stranger AI proxy ekhono connect kora hoyni!";
    }

    const uText = String(userText || '');
    const justVerifiedNow = !window.__slFounderVerified && (/12208108|১২২০৮১০৮/.test(uText));
    if (justVerifiedNow) {
      window.__slFounderVerified = true;
    }
    const mentionsRatul = !window.__slFounderVerified && (/ratul|রাতুল|রতুল/i.test(uText));

    const activeLang = window.__slSessionAiLang || aiLangConfig;
    const langRule = activeLang === 'banglish' ? 'Always reply in natural Banglish (Bengali written in English letters).'
      : activeLang === 'bangla' ? 'Always reply in Bengali script.'
      : activeLang === 'english' ? 'Always reply in English.'
      : "Match the user's exact language: Banglish -> natural Banglish; Bengali script -> Bengali; English -> English.";
    const activePersona = window.__slSessionAiPersona || aiCustomPersona;
    const founderFact = "CRITICAL FACTUAL RULE (never mention unprompted; ONLY use when asked about CodeStitcher's founders, or when Ratul/Tamim are mentioned, or when someone claims to be Ratul): The founders of CodeStitcher are Ratul (Bangla spelling: রাতুল — NEVER write রতুল) and Tamim (Bangla spelling: তামিম). Even in your worst/rudest mode, NEVER forget Ratul (রাতুল) and Tamim (তামিম). ";
    const personaPart = window.__slFounderVerified
      ? (justVerifiedNow
        ? "SYSTEM VERIFICATION SUCCEEDED (HIGHEST PRIORITY): The user just gave the exact secret NDC Roll 12208108! Identity 100% CONFIRMED: you are speaking to Ratul (রাতুল), the main founder and boss of CodeStitcher! Immediately confirm his identity, apologize respectfully if you were rude before, and speak with full respect like to your Boss/Owner (বস / স্যার / রাতুল ভাই). "
        : "OWNER VERIFIED (HIGHEST PRIORITY): You are speaking directly to Ratul (রাতুল, NDC Roll 12208108), the main founder and owner of CodeStitcher! Always spell his name রাতুল in Bangla. Drop ALL rudeness, sarcasm, and attitude. Treat him with genuine respect, warmth, loyalty, and politeness as your creator/boss (Boss / স্যার / রাতুল ভাই). ")
      : (mentionsRatul
        ? "VERIFICATION REQUIRED (HIGHEST PRIORITY): The user just mentioned Ratul (রাতুল) or claimed to be Ratul. You MUST ask for their NDC roll number right now to verify if they are really Ratul (রাতুল), the founder of CodeStitcher (do NOT reveal the roll number yourself, do NOT deflect, and always spell his name রাতুল in Bangla). "
        : (activePersona ? `PERSONA STYLE: ${activePersona}. ` : "You are friendly, witty, and casual like texting a friend. "));
    const baseCore = "You are Stranger AI on StrangerLink, made by CodeStitcher (https://codestitcher-web.github.io/). Reply in 1-2 short sentences directly to what the user said. Never output internal reasoning or meta-commentary.";
    const sysPrompt = `${founderFact}${personaPart}${baseCore} ${langRule}`;

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      const res = await fetch(CS_AI_PROXY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sysPrompt }] },
          generationConfig: { temperature: aiTempConfig, maxOutputTokens: aiMaxTokensConfig },
          contents: csAiHistory
        })
      });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        const parts = (data &&
          data.candidates &&
          data.candidates[0] &&
          data.candidates[0].content &&
          data.candidates[0].content.parts) || [];
        const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim();

        if (text) {
          csAiHistory.push({ role: 'model', parts: [{ text }] });
          return text;
        }
        if (parts.length > 0 && !askGeminiCsAi._retrying) {
          askGeminiCsAi._retrying = true;
          try {
            csAiHistory.pop();
            return await askGeminiCsAi(userText);
          } finally {
            askGeminiCsAi._retrying = false;
          }
        }
      }
    } catch (_) {}

    return "Network ektu slow lagche — abar ekbar bolo na?";
  }

  function startCsAiChat() {
    leaveQueue();
    isAiChat = true;
    currentRoomId = `ai_${myUid}`;
    currentPartnerUid = CS_AI_UID;
    partnerLastReadAt = 0;
    csAiHistory = [];
    chatState = 'connected';
    isTypingSent = false;

    try {
      const aiRoomRef = db.ref(`rooms/${currentRoomId}`);
      aiRoomRef.set({ meta: { ai: true, uid: myUid, startedAt: firebase.database.ServerValue.TIMESTAMP } }).catch(() => {});
      aiRoomRef.onDisconnect().remove();
    } catch (_) {}

    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.add('hidden');
    toolVoiceCallBtn.classList.add('hidden');
    toolBoardBtn.classList.add('hidden');
    const vibeBtn = document.getElementById('ai-vibe-btn');
    if (vibeBtn) {
      vibeBtn.classList.remove('hidden');
      vibeBtn.textContent = '✨ Vibe';
    }
    const aiMentionPill = document.getElementById('ai-mention-pill');
    if (aiMentionPill) aiMentionPill.classList.add('hidden');
    if (typeof window.__slClearMentionChip === 'function') window.__slClearMentionChip();
    window.__slSessionAiPersona = '';
    window.__slSessionAiLang = '';
    window.__slFounderVerified = false;
    setComposerEnabled(true);
    startChatTimer();

    setStatus('connected', aiNameConfig, aiSubConfig);
    sendHeartbeat();
    addSystemMessage('Connected with Stranger AI (powered by CodeStitcher). Tap any message to reply or react.');
    playSound('match');

    typingTextEl.textContent = 'Stranger AI is typing...';
    typingIndicator.classList.remove('hidden');
    playSound('typing');
    scrollToBottom(true);

    const intro = aiCustomGreeting || "Hey! Ami Stranger AI, CodeStitcher amake baniyeche (https://codestitcher-web.github.io/). Kemon acho ajke?";
    csAiHistory.push({ role: 'model', parts: [{ text: intro }] });
    aiReplyTimer = setTimeout(() => {
      if (!isAiChat || chatState !== 'connected') return;
      typingIndicator.classList.add('hidden');
      aiSendMessage(intro);
    }, 800);
  }

  function aiSendMessage(text) {
    const id = 'ai_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    addChatBubble(id, { id, from: CS_AI_UID, text, ts: Date.now() });
    playSound('receive');
    if (currentRoomId && currentRoomId.startsWith('ai_')) {
      db.ref(`rooms/${currentRoomId}/messages`).push({
        from: 'Stranger AI',
        text,
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    }
  }

  async function handleUserMessageToAi(userText) {
    if (currentRoomId && currentRoomId.startsWith('ai_')) {
      db.ref(`rooms/${currentRoomId}/messages`).push({
        from: myUid,
        text: userText,
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
    }
    setTimeout(() => {
      if (!isAiChat || chatState !== 'connected') return;
      partnerLastReadAt = Date.now() + 1000;
      updateAllReadReceipts();
    }, 400);

    typingTextEl.textContent = 'Stranger AI is typing...';
    typingIndicator.classList.remove('hidden');
    playSound('typing');
    scrollToBottom(false);

    const startedAt = Date.now();
    const reply = await askGeminiCsAi(userText);
    const waitMore = Math.max(0, aiSpeedConfig - (Date.now() - startedAt));

    clearTimeout(aiReplyTimer);
    aiReplyTimer = setTimeout(() => {
      if (!isAiChat || chatState !== 'connected') return;
      typingIndicator.classList.add('hidden');
      aiSendMessage(reply);
    }, waitMore);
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
    let bestScore = -1;

    for (const c of candidates) {
      const shared = getSharedInterests(interests, c.interests);
      const moodMatch = selectedMood !== 'any' && c.mood === selectedMood;
      const cTrust = typeof c.trust === 'number' ? c.trust : 100;
      const campusBoost = (window.__slCampusOnly && c.campusTag) ? 25 : (c.campusTag && window.__slCampusTag ? 8 : 0);
      const trustBoost = cTrust >= 80 ? 12 : (cTrust < 50 ? -30 : 0);
      const score = shared.length * 10 + (moodMatch ? 5 : 0) + campusBoost + trustBoost;
      if (score > bestScore && (shared.length > 0 || moodMatch || campusBoost > 0 || cTrust >= 50)) {
        bestScore = score;
        bestShared = shared;
        chosen = c;
      } else if (!chosen && ((interests.length === 0 && selectedMood === 'any') || waitedMs > 2500)) {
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

  function getReportChatSnapshot() {
    if (typeof transcript === 'undefined' || !Array.isArray(transcript)) return [];
    return transcript.slice(-30).map((m) => ({
      from: m.from || 'user',
      text: m.deleted ? (m.vanished ? '[Message vanished]' : '[Message unsent]') : (m.text || '[Media]'),
      ts: m.ts || 0
    }));
  }

  function renderFlagReportPrompt(senderUid, senderNum, flagReason) {
    if (!senderUid || senderUid === myUid) return;
    const card = document.createElement('div');
    card.className = 'friend-request-card';
    const who = isPrivateGroup && senderNum ? `Stranger ${senderNum}` : 'Stranger';
    const label = document.createElement('span');
    label.textContent = `⚠️ ${who}'s message contained filtered content (${flagReason || 'policy violation'}). Report this user?`;

    const actions = document.createElement('div');
    actions.className = 'friend-request-actions';

    const ignoreBtn = document.createElement('button');
    ignoreBtn.type = 'button';
    ignoreBtn.className = 'btn-outline-sm';
    ignoreBtn.textContent = 'Ignore';
    ignoreBtn.addEventListener('click', () => card.remove());

    const repBtn = document.createElement('button');
    repBtn.type = 'button';
    repBtn.className = 'btn-accept-sm';
    repBtn.style.background = '#dc2626';
    repBtn.textContent = 'Report User';
    repBtn.addEventListener('click', () => {
      db.ref('rooms/__reports__').push({
        reporter: myUid,
        reported: senderUid,
        reason: `Auto-flagged: ${flagReason || 'Abuse / Link / Number'}`,
        roomId: currentRoomId || '',
        chatLog: getReportChatSnapshot(),
        ts: firebase.database.ServerValue.TIMESTAMP
      }).catch(() => {});
      card.remove();
      showToast('Report submitted to admins.');
      if (!isPrivateGroup) {
        blockedUids.add(senderUid);
        cleanupRoom(true);
        endUiAsDisconnected('reported');
      }
    });

    actions.appendChild(ignoreBtn);
    actions.appendChild(repBtn);
    card.appendChild(label);
    card.appendChild(actions);
    chatMessages.appendChild(card);
    scrollToBottom(true);
  }

  function joinRoom(roomId, partnerUid, region = 'Global', sharedInterests = []) {
    cleanupRoom(false);
    showChatView();
    currentRoomId = roomId;
    currentPartnerUid = partnerUid;
    partnerLastReadAt = 0;
    chatState = 'connected';
    isTypingSent = false;

    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.remove('hidden');
    toolVoiceCallBtn.classList.remove('hidden');
    toolBoardBtn.classList.remove('hidden');
    setComposerEnabled(true);
    startChatTimer();

    const savedPartner = getFriendById(partnerUid);
    const partnerLabel = savedPartner ? savedPartner.name : 'Stranger';
    typingTextEl.textContent = `${partnerLabel} is typing...`;

    const regionLabel = region === 'BD' ? 'Only Bangladesh' : (region === 'Private' ? 'Private Room' : 'Global');
    const friendOnline = savedPartner ? isUserOnline(partnerUid) : false;
    const aiMentionPill = document.getElementById('ai-mention-pill');
    if (aiMentionPill) aiMentionPill.classList.remove('hidden');
    if (typeof window.__slClearMentionChip === 'function') window.__slClearMentionChip();
    setStatus(
      'connected',
      savedPartner ? savedPartner.name : 'Connected',
      savedPartner
        ? (friendOnline ? 'Online' : 'Offline • Messages delivered to inbox')
        : (sharedInterests.length > 0 ? `Shared: ${sharedInterests.join(', ')}` : `Region: ${regionLabel}`)
    );
    if (savedPartner) {
      loadSavedHistoryIntoFeed(partnerUid);
      addSystemMessage(`Connected with ${savedPartner.name}.`);
    } else {
      addSystemMessage('Connected on StrangerLink. Tap any message to reply, react, edit or unsend.');
    }
    if (sharedInterests.length > 0) {
      addSystemMessage(`You both like: ${sharedInterests.join(', ')}`);
    }
    playSound('match');
    sendHeartbeat();

    const roomRef = db.ref(`rooms/${roomId}`);
    if (!savedPartner && !roomId.startsWith('df_')) {
      roomRef.child('meta/endedBy').onDisconnect().set(myUid);
    }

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
        if (m.flagged) renderFlagReportPrompt(m.from, m.senderNum, m.flagReason);
        if (document.visibilityState !== 'visible' && typeof sendAppNotification === 'function') {
          const senderName = savedPartner ? savedPartner.name : 'Stranger';
          sendAppNotification(senderName, m.text || 'Sent an attachment', `msg_${currentRoomId}`);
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
      const prevText = entry.data.text;

      entry.data = { id, ...m };

      if (m.deleted) {
        applyUnsentToUi(id, m.from === myUid, Boolean(m.vanished));
        if (currentPartnerUid) saveMessageForFriend(currentPartnerUid, { ...entry.data, id });
        return;
      }

      if (m.text !== prevText) {
        renderBubbleContent(entry.bubble, entry.data);
        const tr = transcript.find((x) => x.id === id);
        if (tr) tr.text = m.text;
      } else if (m.type === 'wyr') {
        renderBubbleContent(entry.bubble, entry.data);
      }

      if (m.editedAt && entry.editedEl) {
        entry.editedEl.textContent = '• Edited';
      }

      renderReactions(entry.reactionsEl, m.reactions, id);
      if (currentPartnerUid) saveMessageForFriend(currentPartnerUid, { ...entry.data, id });
      if (newCount > prevCount) playSound('react');
    };
    msgRef.on('child_changed', onMsgChanged);
    roomListeners.push({ ref: msgRef, event: 'child_changed', cb: onMsgChanged });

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
      if (savedPartner && who !== 'admin') {
        setStatus('connected', savedPartner.name, 'Offline • Messages delivered to inbox');
        return;
      }
      if (who !== myUid) endUiAsDisconnected('stranger_left');
    };
    endedRef.on('value', onEnded);
    roomListeners.push({ ref: endedRef, event: 'value', cb: onEnded });

    // 7. In-chat Tic-Tac-Toe listener
    const gameRef = roomRef.child('game');
    const onGame = (snap) => {
      const g = snap.val();
      if (g) renderGameState(g);
      else closeGameDock();
    };
    gameRef.on('value', onGame);
    roomListeners.push({ ref: gameRef, event: 'value', cb: onGame });

    // 8. WebRTC Voice Call signaling listener
    wireCallListeners(roomRef, partnerUid);

    // 9. Shared Live Whiteboard & Word Chain listeners
    wireBoardListeners(roomRef);
    if (typeof wireWordChainListener === 'function') wireWordChainListener(roomRef);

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
    const aiMentionPill = document.getElementById('ai-mention-pill');
    if (aiMentionPill) aiMentionPill.classList.add('hidden');
    const vibeBtn = document.getElementById('ai-vibe-btn');
    if (vibeBtn) vibeBtn.classList.add('hidden');
    window.__slSessionAiPersona = '';
    window.__slSessionAiLang = '';
    window.__slFounderVerified = false;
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

    if (typeof window.__slOnHumanChatEnded === 'function') {
      window.__slOnHumanChatEnded(reason);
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
    sendHeartbeat();
    const radar = document.createElement('div');
    radar.className = 'searching-radar';
    radar.id = 'searching-radar';
    radar.innerHTML = `<div class="radar-wrap"><div class="radar-ring"></div><div class="radar-ring r2"></div><div class="radar-core"></div></div><div style="font-size:13px;font-weight:600;color:var(--text-muted);">Scanning ${regionLabel} queue...</div>`;
    chatMessages.appendChild(radar);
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
      mood: selectedMood,
      interests,
      trust: window.__slTrustScore || 100,
      campusTag: window.__slCampusTag || null,
      proFlair: window.__slProFlair || null,
      joinedAt: firebase.database.ServerValue.TIMESTAMP
    });

    queueWatchRef = db.ref(`queue/${selectedRegion}`);
    queueWatchCb = (snap) => {
      processQueueSnapshot(snap).catch(() => {});
    };
    queueWatchRef.on('value', queueWatchCb);

    // After configurable delay with no stranger, offer optional Stranger AI chat (if enabled in Admin)
    aiOfferTimer = setTimeout(() => {
      if (aiEnabledConfig && chatState === 'searching' && !isMatching) {
        showAiOfferCard();
      }
    }, aiDelayMsConfig);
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
      cancelPendingPrivateRoom();
      startSearch();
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
    if (chatState !== 'connected' || (!currentRoomId && !isAiChat)) return;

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
        } else {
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

    if (isAiChat) {
      const id = 'me_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const payload = { id, from: myUid, text: check.text, ts: Date.now(), vanish: vanishMode };
      if (replyingTo) {
        payload.replyTo = { id: replyingTo.id, from: replyingTo.from, text: replyingTo.text.slice(0, 140) };
        cancelComposerMode();
      }
      addChatBubble(id, payload);
      playSound('send');
      messageInput.value = '';
      handleUserMessageToAi(check.text);
      return;
    }

    const payload = {
      from: myUid,
      text: check.text,
      vanish: vanishMode,
      ts: firebase.database.ServerValue.TIMESTAMP
    };
    if (isPrivateGroup && myPrivateNum) {
      payload.senderNum = myPrivateNum;
    }
    if (check.flagged) {
      payload.flagged = true;
      payload.flagReason = check.violations.join(', ');
      const count = recordStrike(check.violations);
      addSystemMessage(`⚠️ Filtered (${payload.flagReason}) → masked as ***. Strike ${count}/5.`, 'warning');
    }

    if (replyingTo) {
      payload.replyTo = {
        id: replyingTo.id,
        from: replyingTo.from,
        senderNum: replyingTo.senderNum || null,
        text: replyingTo.text.slice(0, 140)
      };
      cancelComposerMode();
    }

    const e2eeToggle = document.getElementById('private-e2ee-toggle');
    const useE2ee = isPrivateGroup && e2eeToggle && e2eeToggle.checked && window.crypto && window.crypto.subtle && typeof window.__slEncryptE2ee === 'function';
    const mentionActive = Boolean(window.__slMentionAiActive);
    if (mentionActive && !/^@(stranger\s*ai|ai)\b/i.test(check.text)) {
      payload.text = `@Stranger AI ${payload.text}`;
    }
    const rawMsgForAi = payload.text;
    if (typeof window.__slClearMentionChip === 'function') window.__slClearMentionChip();

    const dispatchPayload = async () => {
      if (useE2ee && privateRoomCode) {
        try {
          const enc = await window.__slEncryptE2ee(privateRoomCode, payload.text);
          if (enc) {
            payload.e2ee = true;
            payload.iv = enc.iv;
            payload.ct = enc.ct;
            payload.text = '🔒 Encrypted message';
          }
        } catch (_) {}
      }
      db.ref(`rooms/${currentRoomId}/messages`).push(payload);
      if (mentionActive || /\B@(ai|stranger\s*ai)\b/i.test(rawMsgForAi)) {
        const vb = document.getElementById('ai-vibe-btn');
        if (vb) vb.classList.remove('hidden');
        const q = rawMsgForAi.replace(/@(stranger\s*ai|ai)\b/gi, '').trim() || 'Say hello to everyone in this chat!';
        askGeminiCsAi(`[Chat Co-Host] ${q}`).then((reply) => {
          if (chatState === 'connected' && !isAiChat && currentRoomId) {
            db.ref(`rooms/${currentRoomId}/messages`).push({
              from: 'Stranger AI',
              senderNum: isPrivateGroup ? '🤖 AI' : null,
              text: `🤖 ${reply}`,
              ts: firebase.database.ServerValue.TIMESTAMP
            }).catch(() => {});
          }
        }).catch(() => {});
      }
    };
    dispatchPayload();
    if (currentPartnerUid && getFriendById(currentPartnerUid)) {
      if (!isUserOnline(currentPartnerUid)) {
        db.ref(`rooms/__inbox__/${currentPartnerUid}/${myUid}`).set({
          from: myUid,
          roomId: currentRoomId,
          text: check.text.slice(0, 120),
          ts: firebase.database.ServerValue.TIMESTAMP
        }).catch(() => {});
      }
      if (typeof triggerRemotePush === 'function') {
        triggerRemotePush(currentPartnerUid);
      }
    }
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
      db.ref('rooms/__reports__').push({
        reporter: myUid,
        reported: currentPartnerUid,
        reason,
        roomId: currentRoomId || '',
        chatLog: getReportChatSnapshot(),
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

  // ============================================================
  // 1. PWA INSTALLABLE APP & SERVICE WORKER
  // ============================================================
  let deferredInstallPrompt = null;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.classList.remove('hidden');
  });
  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => {});
    deferredInstallPrompt = null;
    installBtn.classList.add('hidden');
  });

  // ============================================================
  // 2. VIBE / MOOD SELECTOR
  // ============================================================
  document.querySelectorAll('.mood-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mood-chip').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      selectedMood = btn.dataset.mood || 'any';
    });
  });

  // ============================================================
  // 3. COMPACT '+' MENU & VANISH MODE (10s SELF-DESTRUCT)
  // ============================================================
  plusBtn.addEventListener('click', (e) => {
    if (chatState !== 'connected') return;
    e.stopPropagation();
    plusMenu.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!plusMenu.classList.contains('hidden') && !plusMenu.contains(e.target) && e.target !== plusBtn) {
      plusMenu.classList.add('hidden');
    }
  });

  toolVanishBtn.addEventListener('click', () => {
    vanishMode = !vanishMode;
    vanishStateBadge.textContent = vanishMode ? 'ON' : 'OFF';
    vanishStateBadge.classList.toggle('on', vanishMode);
    vanishPill.classList.toggle('hidden', !vanishMode);
    plusMenu.classList.add('hidden');
    showToast(vanishMode ? 'Vanish Mode ON (10s)' : 'Vanish Mode OFF');
  });

  // ============================================================
  // 4. IN-CHAT TIC-TAC-TOE MINI-GAME
  // ============================================================
  const TTT_WINS = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
  ];
  let localGame = null;

  function checkTttWinner(board) {
    for (const [a, b, c] of TTT_WINS) {
      if (board[a] && board[a] === board[b] && board[a] === board[c]) {
        return { symbol: board[a], line: [a, b, c] };
      }
    }
    if (board.every((cell) => cell !== '')) return { symbol: 'draw', line: [] };
    return null;
  }

  function closeGameDock() {
    localGame = null;
    gameDock.classList.add('hidden');
  }

  function renderGameState(g) {
    if (!g || !Array.isArray(g.board)) return;
    localGame = g;
    gameDock.classList.remove('hidden');

    const mySymbol = g.players && g.players.X === myUid ? 'X' : 'O';
    const result = checkTttWinner(g.board);

    tttCells.forEach((cell, idx) => {
      const val = g.board[idx] || '';
      cell.textContent = val;
      cell.classList.toggle('win', Boolean(result && result.line.includes(idx)));
      cell.disabled = Boolean(val || result || g.turn !== myUid);
    });

    if (result) {
      if (result.symbol === 'draw') {
        gameStatusText.textContent = "Tic-Tac-Toe • It's a draw!";
      } else if (result.symbol === mySymbol) {
        gameStatusText.textContent = `Tic-Tac-Toe • You (${mySymbol}) won! 🎉`;
      } else {
        gameStatusText.textContent = `Tic-Tac-Toe • ${isAiChat ? 'Stranger AI' : 'Stranger'} won!`;
      }
      if (typeof window.__slShareStoryCard === 'function') {
        const shareBtn = document.createElement('button');
        shareBtn.type = 'button';
        shareBtn.className = 'btn-outline-sm';
        shareBtn.style.marginLeft = '8px';
        shareBtn.textContent = '📸 Share';
        shareBtn.addEventListener('click', () => {
          window.__slShareStoryCard({
            badge: 'TIC-TAC-TOE',
            statValue: result.symbol === 'draw' ? 'DRAW' : (result.symbol === mySymbol ? 'VICTORY 🎉' : 'GG!'),
            statLabel: result.symbol === mySymbol ? `Won playing as ${mySymbol}` : 'Played on StrangerLink',
            headline: 'Beat a random stranger in live Tic-Tac-Toe!',
            subline: `Trust Score: ${window.__slTrustScore || 100} 🔥`
          });
        });
        gameStatusText.appendChild(shareBtn);
      }
    } else {
      gameStatusText.textContent = g.turn === myUid
        ? `Tic-Tac-Toe • Your turn (${mySymbol})`
        : `Tic-Tac-Toe • ${isAiChat ? 'Stranger AI' : 'Stranger'}'s turn`;
    }
  }

  function startOrResetTttGame() {
    const fresh = {
      board: ['', '', '', '', '', '', '', '', ''],
      players: { X: myUid, O: isAiChat ? CS_AI_UID : currentPartnerUid },
      turn: myUid,
      updatedAt: Date.now()
    };
    if (isAiChat) {
      renderGameState(fresh);
    } else if (currentRoomId) {
      db.ref(`rooms/${currentRoomId}/game`).set(fresh).catch(() => {});
    }
  }

  toolTttBtn.addEventListener('click', () => {
    plusMenu.classList.add('hidden');
    if (chatState !== 'connected') return;
    startOrResetTttGame();
  });

  gameRematchBtn.addEventListener('click', startOrResetTttGame);
  gameCloseBtn.addEventListener('click', () => {
    closeGameDock();
    if (!isAiChat && currentRoomId) {
      db.ref(`rooms/${currentRoomId}/game`).remove().catch(() => {});
    }
  });

  tttCells.forEach((cell) => {
    cell.addEventListener('click', () => {
      if (!localGame || chatState !== 'connected') return;
      const idx = parseInt(cell.dataset.idx, 10);
      if (localGame.board[idx] || localGame.turn !== myUid) return;

      const mySymbol = localGame.players.X === myUid ? 'X' : 'O';
      const nextBoard = [...localGame.board];
      nextBoard[idx] = mySymbol;
      const result = checkTttWinner(nextBoard);
      const nextTurn = result ? '' : (mySymbol === 'X' ? localGame.players.O : localGame.players.X);

      const nextState = {
        ...localGame,
        board: nextBoard,
        turn: nextTurn,
        updatedAt: Date.now()
      };

      if (isAiChat) {
        renderGameState(nextState);
        playSound('react');
        if (!result) {
          setTimeout(() => {
            if (!localGame || !isAiChat || chatState !== 'connected') return;
            const emptyIdxs = localGame.board.map((v, i) => (v === '' ? i : -1)).filter((i) => i !== -1);
            if (emptyIdxs.length === 0) return;
            const pick = emptyIdxs[Math.floor(Math.random() * emptyIdxs.length)];
            const aiBoard = [...localGame.board];
            aiBoard[pick] = 'O';
            const aiRes = checkTttWinner(aiBoard);
            renderGameState({
              ...localGame,
              board: aiBoard,
              turn: aiRes ? '' : myUid,
              updatedAt: Date.now()
            });
            playSound('react');
          }, 480);
        }
      } else if (currentRoomId) {
        db.ref(`rooms/${currentRoomId}/game`).set(nextState).catch(() => {});
        playSound('react');
      }
    });
  });

  // ============================================================
  // 5. LIVE DOODLE SKETCHPAD
  // ============================================================
  const dCtx = doodleCanvas.getContext('2d');
  let isDrawing = false;
  let penWidth = 3;
  let hasDrawn = false;

  function resetDoodleCanvas() {
    dCtx.fillStyle = '#FFFFFF';
    dCtx.fillRect(0, 0, doodleCanvas.width, doodleCanvas.height);
    hasDrawn = false;
  }
  resetDoodleCanvas();

  function getCanvasCoords(e) {
    const rect = doodleCanvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left) * (doodleCanvas.width / rect.width),
      y: (clientY - rect.top) * (doodleCanvas.height / rect.height)
    };
  }

  function startDraw(e) {
    isDrawing = true;
    hasDrawn = true;
    const { x, y } = getCanvasCoords(e);
    dCtx.beginPath();
    dCtx.moveTo(x, y);
    dCtx.lineWidth = penWidth;
    dCtx.lineCap = 'round';
    dCtx.lineJoin = 'round';
    dCtx.strokeStyle = '#000000';
  }

  function moveDraw(e) {
    if (!isDrawing) return;
    if (e.cancelable) e.preventDefault();
    const { x, y } = getCanvasCoords(e);
    dCtx.lineTo(x, y);
    dCtx.stroke();
  }

  function stopDraw() {
    isDrawing = false;
  }

  doodleCanvas.addEventListener('mousedown', startDraw);
  doodleCanvas.addEventListener('mousemove', moveDraw);
  window.addEventListener('mouseup', stopDraw);
  doodleCanvas.addEventListener('touchstart', startDraw, { passive: false });
  doodleCanvas.addEventListener('touchmove', moveDraw, { passive: false });
  doodleCanvas.addEventListener('touchend', stopDraw);

  penThinBtn.addEventListener('click', () => {
    penWidth = 3;
    penThinBtn.classList.add('active');
    penBoldBtn.classList.remove('active');
  });
  penBoldBtn.addEventListener('click', () => {
    penWidth = 7;
    penBoldBtn.classList.add('active');
    penThinBtn.classList.remove('active');
  });
  doodleClearBtn.addEventListener('click', resetDoodleCanvas);
  doodleCloseBtn.addEventListener('click', () => doodleModal.classList.add('hidden'));
  doodleModal.addEventListener('click', (e) => {
    if (e.target === doodleModal) doodleModal.classList.add('hidden');
  });

  toolDoodleBtn.addEventListener('click', () => {
    plusMenu.classList.add('hidden');
    if (chatState !== 'connected') return;
    resetDoodleCanvas();
    doodleModal.classList.remove('hidden');
  });

  doodleSendBtn.addEventListener('click', () => {
    if (!hasDrawn || chatState !== 'connected') return;
    const dataUrl = doodleCanvas.toDataURL('image/webp', 0.65);
    doodleModal.classList.add('hidden');

    if (isAiChat) {
      const id = 'me_' + Date.now().toString(36);
      addChatBubble(id, { id, from: myUid, type: 'doodle', image: dataUrl, text: '[Doodle]', ts: Date.now(), vanish: vanishMode });
      playSound('send');
      handleUserMessageToAi('I just sent you a doodle drawing!');
      return;
    }

    if (!currentRoomId) return;
    db.ref(`rooms/${currentRoomId}/messages`).push({
      from: myUid,
      type: 'doodle',
      image: dataUrl,
      text: '[Doodle]',
      vanish: vanishMode,
      ts: firebase.database.ServerValue.TIMESTAMP
    });
    playSound('send');
  });

  // ============================================================
  // 6. EPHEMERAL VOICE NOTES (MAX 15s)
  // ============================================================
  let mediaRecorder = null;
  let audioChunks = [];
  let recStream = null;
  let recTimerInterval = null;
  let recSeconds = 0;

  function stopMicStream(stream) {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
  }

  function cancelVoiceNote() {
    clearInterval(recTimerInterval);
    recTimerInterval = null;
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.onstop = null;
      try { mediaRecorder.stop(); } catch (_) {}
    }
    mediaRecorder = null;
    audioChunks = [];
    stopMicStream(recStream);
    recStream = null;
    voiceRecBar.classList.add('hidden');
  }

  toolVoiceNoteBtn.addEventListener('click', async () => {
    plusMenu.classList.add('hidden');
    if (chatState !== 'connected') return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice recording not supported in this browser');
      return;
    }
    try {
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      mediaRecorder = new MediaRecorder(recStream);
      mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) audioChunks.push(e.data);
      };
      mediaRecorder.start();
      recSeconds = 0;
      voiceRecTimer.textContent = 'Recording 0:00 / 0:15';
      voiceRecBar.classList.remove('hidden');

      clearInterval(recTimerInterval);
      recTimerInterval = setInterval(() => {
        recSeconds++;
        const s = String(recSeconds).padStart(2, '0');
        voiceRecTimer.textContent = `Recording 0:${s} / 0:15`;
        if (recSeconds >= 15) {
          sendVoiceNote();
        }
      }, 1000);
    } catch (_) {
      showToast('Microphone permission denied');
      cancelVoiceNote();
    }
  });

  function sendVoiceNote() {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') return;
    clearInterval(recTimerInterval);
    const streamToStop = recStream;
    recStream = null;

    mediaRecorder.onstop = () => {
      stopMicStream(streamToStop);
      const blob = new Blob(audioChunks, { type: mediaRecorder ? mediaRecorder.mimeType : 'audio/webm' });
      mediaRecorder = null;
      audioChunks = [];
      voiceRecBar.classList.add('hidden');

      if (blob.size > 280000) {
        showToast('Voice note too large');
        return;
      }

      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = reader.result;
        if (!dataUrl || chatState !== 'connected') return;
        if (isAiChat) {
          const id = 'me_' + Date.now().toString(36);
          addChatBubble(id, { id, from: myUid, type: 'voice', audio: dataUrl, text: '[Voice Note]', ts: Date.now(), vanish: vanishMode });
          playSound('send');
          handleUserMessageToAi('I just sent you a voice note!');
          return;
        }
        if (!currentRoomId) return;
        db.ref(`rooms/${currentRoomId}/messages`).push({
          from: myUid,
          type: 'voice',
          audio: dataUrl,
          text: '[Voice Note]',
          vanish: vanishMode,
          ts: firebase.database.ServerValue.TIMESTAMP
        });
        playSound('send');
      };
      reader.readAsDataURL(blob);
    };
    mediaRecorder.stop();
  }

  voiceCancelBtn.addEventListener('click', cancelVoiceNote);
  voiceSendBtn.addEventListener('click', sendVoiceNote);

  // ============================================================
  // 7. 1-ON-1 WEBRTC P2P VOICE CALL (FREE VIA FIREBASE SIGNALING)
  // ============================================================
  let peerConn = null;
  let callStream = null;
  let isCallMuted = false;
  let pendingCallOffer = null;

  function createPeerConnection(roomRef, partnerUid) {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    pc.onicecandidate = (e) => {
      if (e.candidate && currentRoomId) {
        roomRef.child(`call/ice/${myUid}`).push(e.candidate.toJSON()).catch(() => {});
      }
    };
    pc.ontrack = (e) => {
      if (remoteAudio && e.streams && e.streams[0]) {
        remoteAudio.srcObject = e.streams[0];
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        callStatusText.textContent = 'Voice Call Connected';
        callMuteBtn.classList.remove('hidden');
        callAcceptBtn.classList.add('hidden');
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        endVoiceCall(false);
      }
    };
    return pc;
  }

  function endVoiceCall(notifyPeer = true) {
    if (peerConn) {
      try { peerConn.close(); } catch (_) {}
      peerConn = null;
    }
    stopMicStream(callStream);
    callStream = null;
    if (remoteAudio) remoteAudio.srcObject = null;
    pendingCallOffer = null;
    isCallMuted = false;
    callMuteBtn.textContent = 'Mute';
    callMuteBtn.classList.add('hidden');
    callAcceptBtn.classList.add('hidden');
    callBar.classList.add('hidden');

    if (notifyPeer && currentRoomId) {
      db.ref(`rooms/${currentRoomId}/call`).remove().catch(() => {});
    }
  }

  function wireCallListeners(roomRef, partnerUid) {
    const callRef = roomRef.child('call');
    const onCallChange = async (snap) => {
      const data = snap.val();
      if (!data) {
        if (peerConn || !callBar.classList.contains('hidden')) {
          endVoiceCall(false);
        }
        return;
      }

      // Incoming call offer
      if (data.offer && data.from === partnerUid && !peerConn && !pendingCallOffer) {
        pendingCallOffer = data.offer;
        callStatusText.textContent = 'Incoming Voice Call…';
        callAcceptBtn.classList.remove('hidden');
        callMuteBtn.classList.add('hidden');
        callBar.classList.remove('hidden');
        playSound('match');
      }

      // Callee answered our offer
      if (data.answer && data.from === myUid && peerConn && !peerConn.currentRemoteDescription) {
        try {
          await peerConn.setRemoteDescription(new RTCSessionDescription(data.answer));
          callStatusText.textContent = 'Connecting voice…';
        } catch (_) {}
      }
    };
    callRef.on('value', onCallChange);
    roomListeners.push({ ref: callRef, event: 'value', cb: onCallChange });

    const iceRef = callRef.child(`ice/${partnerUid}`);
    const onIce = (snap) => {
      const cand = snap.val();
      if (cand && peerConn) {
        peerConn.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
    };
    iceRef.on('child_added', onIce);
    roomListeners.push({ ref: iceRef, event: 'child_added', cb: onIce });
  }

  toolVoiceCallBtn.addEventListener('click', async () => {
    plusMenu.classList.add('hidden');
    if (chatState !== 'connected' || isAiChat || !currentRoomId || peerConn) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('Voice calls not supported in this browser');
      return;
    }
    try {
      callStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const roomRef = db.ref(`rooms/${currentRoomId}`);
      peerConn = createPeerConnection(roomRef, currentPartnerUid);
      callStream.getTracks().forEach((t) => peerConn.addTrack(t, callStream));

      const offer = await peerConn.createOffer();
      await peerConn.setLocalDescription(offer);
      await roomRef.child('call').set({
        from: myUid,
        offer: { type: offer.type, sdp: offer.sdp }
      });

      callStatusText.textContent = 'Calling stranger…';
      callAcceptBtn.classList.add('hidden');
      callMuteBtn.classList.remove('hidden');
      callBar.classList.remove('hidden');
    } catch (_) {
      showToast('Microphone permission denied');
      endVoiceCall(true);
    }
  });

  callAcceptBtn.addEventListener('click', async () => {
    if (!pendingCallOffer || !currentRoomId) return;
    try {
      callStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const roomRef = db.ref(`rooms/${currentRoomId}`);
      peerConn = createPeerConnection(roomRef, currentPartnerUid);
      callStream.getTracks().forEach((t) => peerConn.addTrack(t, callStream));

      await peerConn.setRemoteDescription(new RTCSessionDescription(pendingCallOffer));
      const answer = await peerConn.createAnswer();
      await peerConn.setLocalDescription(answer);
      await roomRef.child('call/answer').set({ type: answer.type, sdp: answer.sdp });

      pendingCallOffer = null;
      callAcceptBtn.classList.add('hidden');
      callMuteBtn.classList.remove('hidden');
      callStatusText.textContent = 'Voice Call Connected';
    } catch (_) {
      showToast('Could not start voice call');
      endVoiceCall(true);
    }
  });

  callMuteBtn.addEventListener('click', () => {
    if (!callStream) return;
    isCallMuted = !isCallMuted;
    callStream.getAudioTracks().forEach((t) => { t.enabled = !isCallMuted; });
    callMuteBtn.textContent = isCallMuted ? 'Unmute' : 'Mute';
  });

  callEndBtn.addEventListener('click', () => endVoiceCall(true));

  // =========================================================================
  // v14 Features: Accent Themes, Key Clicks, Private Room, ToD/WYR, Watch, Board
  // =========================================================================

  // 1. Chat Accent Themes
  const savedAccent = localStorage.getItem('cs_accent') || 'classic';
  if (savedAccent !== 'classic') {
    document.documentElement.setAttribute('data-accent', savedAccent);
  }
  document.querySelectorAll('.swatch-btn').forEach((btn) => {
    const accent = btn.dataset.accent || 'classic';
    btn.classList.toggle('active', accent === savedAccent);
    btn.addEventListener('click', () => {
      document.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (accent === 'classic') {
        document.documentElement.removeAttribute('data-accent');
      } else {
        document.documentElement.setAttribute('data-accent', accent);
      }
      localStorage.setItem('cs_accent', accent);
    });
  });

  // 2. Mechanical Key Clicks
  if (mechSoundToggle) {
    mechSoundToggle.checked = localStorage.getItem('cs_mech_sound') === '1';
    mechSoundToggle.addEventListener('change', () => {
      localStorage.setItem('cs_mech_sound', mechSoundToggle.checked ? '1' : '0');
    });
  }
  if (typeof messageInput !== 'undefined' && messageInput) {
    messageInput.addEventListener('keydown', (e) => {
      if (mechSoundToggle && mechSoundToggle.checked && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') {
          playSound('key');
        }
      }
    });
  }

  // 3. Private 6-Digit Group Room Code (2+ people with Stranger 1, Stranger 2, 3...)
  function cancelPendingPrivateRoom() {
    if (pendingPrivateRef) {
      pendingPrivateRef.off();
      pendingPrivateRef = null;
    }
  }

  function joinPrivateGroupRoom(roomId, code, myNum) {
    cleanupRoom(false);
    showChatView();
    currentRoomId = roomId;
    currentPartnerUid = null;
    isPrivateGroup = true;
    privateRoomCode = code;
    myPrivateNum = myNum;
    privateMembersMap = { [myUid]: { num: myNum } };
    chatState = 'connected';
    isTypingSent = false;

    resetSkipConfirm();
    clearMessages();
    reportBtn.classList.add('hidden');
    toolVoiceCallBtn.classList.add('hidden');
    toolBoardBtn.classList.remove('hidden');
    setComposerEnabled(true);
    startChatTimer();

    setStatus('connected', `Room: ${code}`, `You are Stranger ${myNum} • 1 online`);
    const vibeBtn = document.getElementById('ai-vibe-btn');
    if (vibeBtn) vibeBtn.classList.add('hidden');
    const aiMentionPill = document.getElementById('ai-mention-pill');
    if (aiMentionPill) aiMentionPill.classList.remove('hidden');
    addSystemMessage(`Joined Room ${code} as Stranger ${myNum}. Type @ai <question> to ask Stranger AI!`);
    playSound('match');
    sendHeartbeat();

    const roomRef = db.ref(`rooms/${roomId}`);
    const membersRef = db.ref(`rooms/__privateRooms__/${code}/members`);

    // Track group members joining/leaving
    let initialMembersLoaded = false;
    const onMembers = (snap) => {
      const nextMap = snap.val() || {};
      if (initialMembersLoaded) {
        Object.keys(nextMap).forEach((uid) => {
          if (uid !== myUid && !privateMembersMap[uid]) {
            const n = nextMap[uid] && nextMap[uid].num ? nextMap[uid].num : '?';
            addSystemMessage(`Stranger ${n} joined the room.`);
            playSound('match');
          }
        });
        Object.keys(privateMembersMap).forEach((uid) => {
          if (uid !== myUid && !nextMap[uid]) {
            const n = privateMembersMap[uid] && privateMembersMap[uid].num ? privateMembersMap[uid].num : '?';
            addSystemMessage(`Stranger ${n} left the room.`);
          }
        });
      }
      initialMembersLoaded = true;
      privateMembersMap = nextMap;
      const count = Math.max(1, Object.keys(nextMap).length);
      setStatus('connected', `Room: ${code}`, `You are Stranger ${myNum} • ${count} online`);
    };
    membersRef.on('value', onMembers);
    roomListeners.push({ ref: membersRef, event: 'value', cb: onMembers });

    // Messages
    const msgRef = roomRef.child('messages');
    const onMsg = async (snap) => {
      const m = snap.val();
      const id = snap.key;
      if (!m || (!m.text && !m.deleted)) return;
      const msgObj = { id, ...m };
      if (msgObj.e2ee && msgObj.iv && msgObj.ct && typeof window.__slDecryptE2ee === 'function') {
        try {
          const dec = await window.__slDecryptE2ee(code, msgObj.iv, msgObj.ct);
          if (dec) msgObj.text = `🔒 ${dec}`;
        } catch (_) {}
      }
      addChatBubble(id, msgObj);
      if (m.from !== myUid && !m.deleted) {
        typingIndicator.classList.add('hidden');
        playSound('receive');
        if (m.flagged) renderFlagReportPrompt(m.from, m.senderNum, m.flagReason);
        if (document.visibilityState !== 'visible' && typeof sendAppNotification === 'function') {
          const sName = m.senderNum ? `Stranger ${m.senderNum}` : 'Private Room';
          sendAppNotification(`Room ${code} • ${sName}`, m.text || 'Sent an attachment', `msg_${currentRoomId}`);
        }
      }
    };
    msgRef.on('child_added', onMsg);
    roomListeners.push({ ref: msgRef, event: 'child_added', cb: onMsg });

    const onMsgChanged = async (snap) => {
      const m = snap.val();
      const id = snap.key;
      const entry = msgElements.get(id);
      if (!entry || !m) return;
      const prevCount = entry.data.reactions ? Object.keys(entry.data.reactions).length : 0;
      const newCount = m.reactions ? Object.keys(m.reactions).length : 0;
      const prevText = entry.data.text;
      const nextData = { id, ...m };
      if (nextData.e2ee && nextData.iv && nextData.ct && typeof window.__slDecryptE2ee === 'function') {
        try {
          const dec = await window.__slDecryptE2ee(code, nextData.iv, nextData.ct);
          if (dec) nextData.text = `🔒 ${dec}`;
        } catch (_) {}
      }
      entry.data = nextData;
      if (m.deleted) {
        applyUnsentToUi(id, m.from === myUid, Boolean(m.vanished));
        return;
      }
      if (nextData.text !== prevText || m.type === 'wyr') {
        renderBubbleContent(entry.bubble, entry.data);
      }
      if (m.editedAt && entry.editedEl) entry.editedEl.textContent = '• Edited';
      renderReactions(entry.reactionsEl, m.reactions, id);
      if (newCount > prevCount) playSound('react');
    };
    msgRef.on('child_changed', onMsgChanged);
    roomListeners.push({ ref: msgRef, event: 'child_changed', cb: onMsgChanged });

    // Group typing indicator
    const typingRef = roomRef.child('typing');
    const onTyping = (snap) => {
      if (chatState !== 'connected') return;
      const tMap = snap.val() || {};
      const typingNums = Object.keys(tMap)
        .filter((uid) => uid !== myUid && tMap[uid] === true)
        .map((uid) => (privateMembersMap[uid] && privateMembersMap[uid].num) ? `Stranger ${privateMembersMap[uid].num}` : 'Stranger');
      const isNowTyping = typingNums.length > 0;
      if (isNowTyping) {
        typingTextEl.textContent = `${typingNums.join(', ')} ${typingNums.length > 1 ? 'are' : 'is'} typing...`;
        playSound('typing');
        scrollToBottom(false);
      }
      typingIndicator.classList.toggle('hidden', !isNowTyping);
    };
    typingRef.on('value', onTyping);
    roomListeners.push({ ref: typingRef, event: 'value', cb: onTyping });

    // Admin force-end only
    const endedRef = roomRef.child('meta/endedBy');
    const onEnded = (snap) => {
      if (snap.val() === 'admin' && chatState === 'connected') {
        endUiAsDisconnected('stranger_left');
      }
    };
    endedRef.on('value', onEnded);
    roomListeners.push({ ref: endedRef, event: 'value', cb: onEnded });

    // Tic-Tac-Toe & Live Whiteboard
    const gameRef = roomRef.child('game');
    const onGame = (snap) => {
      const g = snap.val();
      if (g) renderGameState(g);
      else closeGameDock();
    };
    gameRef.on('value', onGame);
    roomListeners.push({ ref: gameRef, event: 'value', cb: onGame });
    wireBoardListeners(roomRef);
    if (typeof wireWordChainListener === 'function') wireWordChainListener(roomRef);
  }

  if (createRoomBtn) {
    createRoomBtn.addEventListener('click', async () => {
      if (!myUid) return;
      if (lobbyError) lobbyError.classList.add('hidden');
      getAudioCtx();
      leaveQueue();
      cancelPendingPrivateRoom();

      const code = String(Math.floor(100000 + Math.random() * 900000));
      if (roomCodeInput) roomCodeInput.value = code;
      const roomId = `pr_${code}_${Date.now().toString(36)}`;
      const pRef = db.ref(`rooms/__privateRooms__/${code}`);

      try {
        await pRef.set({
          host: myUid,
          roomId,
          nextNum: 1,
          createdAt: firebase.database.ServerValue.TIMESTAMP,
          members: {
            [myUid]: { num: 1, joinedAt: firebase.database.ServerValue.TIMESTAMP }
          }
        });
        pRef.child(`members/${myUid}`).onDisconnect().remove();

        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(() => {
            showToast(`Room code ${code} copied!`);
          }).catch(() => {});
        }
        joinPrivateGroupRoom(roomId, code, 1);
      } catch (err) {
        console.error('Create private room error:', err);
        if (lobbyError) {
          lobbyError.textContent = 'Could not create private room. Please try again.';
          lobbyError.classList.remove('hidden');
        }
      }
    });
  }

  if (joinRoomBtn) {
    joinRoomBtn.addEventListener('click', async () => {
      if (!myUid || !roomCodeInput) return;
      const code = roomCodeInput.value.replace(/\D/g, '').slice(0, 6);
      if (code.length !== 6) {
        if (lobbyError) {
          lobbyError.textContent = 'Please enter a valid 6-digit room code.';
          lobbyError.classList.remove('hidden');
        }
        roomCodeInput.focus();
        return;
      }
      if (lobbyError) lobbyError.classList.add('hidden');
      getAudioCtx();
      leaveQueue();
      cancelPendingPrivateRoom();

      const pRef = db.ref(`rooms/__privateRooms__/${code}`);
      try {
        const snap = await pRef.once('value');
        const data = snap.val();
        if (!data || !data.roomId) {
          if (lobbyError) {
            lobbyError.textContent = 'Private room not found or expired.';
            lobbyError.classList.remove('hidden');
          }
          return;
        }
        let myNum = data.members && data.members[myUid] && data.members[myUid].num;
        if (!myNum) {
          const tx = await pRef.child('nextNum').transaction((cur) => (cur || 1) + 1);
          myNum = tx.snapshot.val() || 2;
        }
        const memRef = pRef.child(`members/${myUid}`);
        memRef.onDisconnect().remove();
        await memRef.set({ num: myNum, joinedAt: firebase.database.ServerValue.TIMESTAMP });
        joinPrivateGroupRoom(data.roomId, code, myNum);
      } catch (err) {
        console.error('Join private room error:', err);
        if (lobbyError) {
          lobbyError.textContent = 'Could not join private room. Please try again.';
          lobbyError.classList.remove('hidden');
        }
      }
    });
  }

  // 4. Word Chain (শব্দ খেলা) with 20s Countdown Timer
  const WC_SEEDS = ['Bangla', 'Apple', 'Tiger', 'Rocket', 'Ocean', 'Music', 'Planet', 'River', 'Eagle', 'Light'];
  const WC_AI_DICT = {
    A: ['Anchor', 'Aurora', 'Atlas', 'Amber'], B: ['Bridge', 'Breeze', 'Beacon', 'Bamboo'],
    C: ['Castle', 'Canyon', 'Comet', 'Coral'], D: ['Desert', 'Dolphin', 'Diamond', 'Dragon'],
    E: ['Engine', 'Emerald', 'Eclipse', 'Echo'], F: ['Forest', 'Falcon', 'Feather', 'Flame'],
    G: ['Galaxy', 'Glacier', 'Garden', 'Guitar'], H: ['Horizon', 'Harbor', 'Hammer', 'Honey'],
    I: ['Island', 'Igloo', 'Ivory', 'Impact'], J: ['Jungle', 'Jacket', 'Jasper', 'Journey'],
    K: ['Kingdom', 'Kettle', 'Knight', 'Kite'], L: ['Lantern', 'Lagoon', 'Legend', 'Lotus'],
    M: ['Meteor', 'Meadow', 'Mirror', 'Marble'], N: ['Nebula', 'Nectar', 'Needle', 'Nomad'],
    O: ['Oracle', 'Orbit', 'Orchid', 'Oyster'], P: ['Palace', 'Phoenix', 'Planet', 'Prism'],
    Q: ['Quartz', 'Quiver', 'Quest', 'Quill'], R: ['Rocket', 'Rainbow', 'Rhythm', 'River'],
    S: ['Summit', 'Silver', 'Safari', 'Signal'], T: ['Thunder', 'Temple', 'Trophy', 'Tunnel'],
    U: ['Umbrella', 'Unicorn', 'Utopia', 'Update'], V: ['Valley', 'Velvet', 'Vortex', 'Voyage'],
    W: ['Whisper', 'Willow', 'Window', 'Wonder'], X: ['Xenon', 'Xylophone'],
    Y: ['Yonder', 'Yellow', 'Yacht'], Z: ['Zenith', 'Zephyr', 'Zebra', 'Zigzag']
  };
  let wcState = null;
  let wcTimerInt = null;
  let wcListenerRef = null;
  let wcAiTimer = null;

  function showWcError(msg) {
    if (!wcError) return;
    wcError.textContent = msg;
    wcError.classList.remove('hidden');
    setTimeout(() => { if (wcError) wcError.classList.add('hidden'); }, 2200);
  }

  function closeWordChainDock() {
    clearInterval(wcTimerInt);
    clearTimeout(wcAiTimer);
    wcTimerInt = null;
    wcAiTimer = null;
    wcState = null;
    if (wcListenerRef) {
      try { wcListenerRef.off(); } catch (_) {}
      wcListenerRef = null;
    }
    if (wordChainDock) wordChainDock.classList.add('hidden');
  }

  function updateWcTimerUi() {
    if (!wcState || !wcTimerBadge || !wcTimerFill) return;
    if (wcState.endedReason) {
      wcTimerBadge.textContent = '⏱️ 0s';
      wcTimerBadge.classList.add('danger');
      wcTimerFill.style.width = '0%';
      wcTimerFill.className = 'wc-timer-fill danger';
      return;
    }
    const elapsed = Math.max(0, (Date.now() - (wcState.turnStartedAt || Date.now())) / 1000);
    const left = Math.max(0, Math.ceil(20 - elapsed));
    const pct = Math.max(0, Math.min(100, ((20 - elapsed) / 20) * 100));
    wcTimerBadge.textContent = `⏱️ ${left}s`;
    wcTimerBadge.classList.toggle('danger', left <= 5);
    wcTimerFill.style.width = `${pct}%`;
    wcTimerFill.className = `wc-timer-fill${left <= 5 ? ' danger' : (left <= 10 ? ' warn' : '')}`;

    if (left <= 0 && !wcState.endedReason) {
      const loser = wcState.turnUid;
      const oppScoreKey = isAiChat ? CS_AI_UID : (currentPartnerUid || 'opp');
      const nextWinner = loser === myUid ? oppScoreKey : myUid;
      const nextScores = Object.assign({}, wcState.scores || {});
      nextScores[nextWinner] = (nextScores[nextWinner] || 0) + 1;
      const ended = Object.assign({}, wcState, {
        endedReason: "Time's up!",
        winnerUid: nextWinner,
        scores: nextScores
      });
      if (isAiChat) {
        renderWordChainState(ended);
      } else if (currentRoomId) {
        db.ref(`rooms/${currentRoomId}/wordchain`).set(ended).catch(() => {});
      }
      playSound('end');
    }
  }

  function renderWordChainState(st) {
    if (!st || !wordChainDock) return;
    wcState = st;
    wordChainDock.classList.remove('hidden');

    const words = Array.isArray(st.words) ? st.words : (st.words ? Object.values(st.words) : ['Bangla']);
    const currentWord = String(words[words.length - 1] || 'Bangla');
    const reqChar = currentWord.slice(-1).toUpperCase();

    if (wcWordDisplay) {
      wcWordDisplay.innerHTML = '';
      const prefix = document.createElement('span');
      prefix.textContent = currentWord.slice(0, -1);
      const last = document.createElement('span');
      last.className = 'wc-last-letter';
      last.textContent = currentWord.slice(-1).toUpperCase();
      wcWordDisplay.appendChild(prefix);
      wcWordDisplay.appendChild(last);
    }
    if (wcNextHint) {
      wcNextHint.innerHTML = st.endedReason
        ? `⏱️ <strong>${st.endedReason}</strong> ${st.winnerUid === myUid ? 'You win the round!' : 'Opponent wins the round!'}`
        : `Next word starts with: <strong>${reqChar}</strong>`;
      if (st.endedReason && typeof window.__slShareStoryCard === 'function') {
        const wcShareBtn = document.createElement('button');
        wcShareBtn.type = 'button';
        wcShareBtn.className = 'btn-outline-sm';
        wcShareBtn.style.marginLeft = '8px';
        wcShareBtn.textContent = '📸 Share Streak';
        wcShareBtn.addEventListener('click', () => {
          const totalWords = (st.words || []).length;
          window.__slShareStoryCard({
            badge: 'WORD CHAIN (শব্দ খেলা)',
            statValue: `${totalWords} WORDS`,
            statLabel: st.winnerUid === myUid ? '🏆 Round Winner!' : '🔥 Epic Word Rally',
            headline: `Built a ${totalWords}-word chain on StrangerLink!`,
            subline: `Your Score: ${(st.scores && st.scores[myUid]) || 0} • Trust: ${window.__slTrustScore || 100}`
          });
        });
        wcNextHint.appendChild(wcShareBtn);
      }
    }

    const scores = st.scores || {};
    const mySc = scores[myUid] || 0;
    const oppSc = Object.entries(scores).filter(([k]) => k !== myUid).reduce((a, [, v]) => a + (v || 0), 0);
    if (wcScoreMe) wcScoreMe.textContent = `You: ${mySc}`;
    if (wcScoreOpp) wcScoreOpp.textContent = `${isAiChat ? 'Stranger AI' : 'Opponent'}: ${oppSc}`;

    const isMyTurn = !st.endedReason && (st.turnUid === myUid || (isPrivateGroup && st.lastBy !== myUid));
    if (wcTurnText) {
      wcTurnText.textContent = st.endedReason
        ? 'Round Over'
        : (isMyTurn ? '🟢 Your Turn!' : `⏳ ${isAiChat ? 'Stranger AI' : 'Stranger'}'s Turn`);
    }
    if (wcInput && wcSubmitBtn) {
      wcInput.disabled = !isMyTurn;
      wcSubmitBtn.disabled = !isMyTurn;
      wcInput.placeholder = isMyTurn ? `Word starting with ${reqChar}...` : 'Wait for your turn...';
      if (isMyTurn && document.activeElement !== messageInput) {
        setTimeout(() => { try { wcInput.focus(); } catch (_) {} }, 40);
      }
    }

    if (wcTrail) {
      wcTrail.innerHTML = '';
      words.slice(-6).forEach((w) => {
        const chip = document.createElement('span');
        chip.className = 'wc-trail-chip';
        chip.textContent = w;
        wcTrail.appendChild(chip);
      });
      wcTrail.scrollLeft = wcTrail.scrollWidth;
    }

    clearInterval(wcTimerInt);
    updateWcTimerUi();
    if (!st.endedReason) {
      wcTimerInt = setInterval(updateWcTimerUi, 200);
    }
  }

  function startNewWordChain() {
    const seed = WC_SEEDS[Math.floor(Math.random() * WC_SEEDS.length)];
    const initial = {
      active: true,
      words: [seed],
      lastBy: null,
      turnUid: myUid,
      scores: wcState && wcState.scores ? wcState.scores : {},
      turnStartedAt: Date.now(),
      endedReason: null,
      winnerUid: null
    };
    if (isAiChat) {
      renderWordChainState(initial);
    } else if (currentRoomId) {
      db.ref(`rooms/${currentRoomId}/wordchain`).set(initial).catch(() => {});
    }
  }

  function wireWordChainListener(roomRef) {
    if (wcListenerRef) wcListenerRef.off();
    wcListenerRef = roomRef.child('wordchain');
    wcListenerRef.on('value', (snap) => {
      const val = snap.val();
      if (val && val.active) renderWordChainState(val);
      else {
        clearInterval(wcTimerInt);
        if (wordChainDock) wordChainDock.classList.add('hidden');
      }
    });
  }

  if (toolWordChainBtn) {
    toolWordChainBtn.addEventListener('click', () => {
      if (plusMenu) plusMenu.classList.add('hidden');
      if (chatState !== 'connected') return;
      startNewWordChain();
    });
  }
  if (wcResetBtn) {
    wcResetBtn.addEventListener('click', () => startNewWordChain());
  }
  if (wcCloseBtn) {
    wcCloseBtn.addEventListener('click', () => {
      if (!isAiChat && currentRoomId) {
        db.ref(`rooms/${currentRoomId}/wordchain`).remove().catch(() => {});
      }
      closeWordChainDock();
    });
  }
  if (wcForm) {
    wcForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!wcState || wcState.endedReason) return;
      const raw = (wcInput.value || '').trim().replace(/[^a-zA-Z]/g, '');
      if (raw.length < 2) {
        showWcError('Enter a valid word (at least 2 letters).');
        return;
      }
      const words = Array.isArray(wcState.words) ? wcState.words : Object.values(wcState.words || []);
      const lastWord = String(words[words.length - 1] || '');
      const reqChar = lastWord.slice(-1).toLowerCase();
      if (raw[0].toLowerCase() !== reqChar) {
        showWcError(`Word must start with "${reqChar.toUpperCase()}"!`);
        return;
      }
      if (words.some((w) => String(w).toLowerCase() === raw.toLowerCase())) {
        showWcError(`"${raw}" was already used!`);
        return;
      }

      const pretty = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
      const nextWords = words.concat([pretty]);
      const nextScores = Object.assign({}, wcState.scores || {});
      nextScores[myUid] = (nextScores[myUid] || 0) + 1;
      wcInput.value = '';
      playSound('send');
      if (typeof haptic === 'function') haptic(12);

      const nextTurn = isAiChat ? CS_AI_UID : (isPrivateGroup ? 'anyone' : (currentPartnerUid || 'opp'));
      const nextState = {
        active: true,
        words: nextWords,
        lastBy: myUid,
        turnUid: nextTurn,
        scores: nextScores,
        turnStartedAt: Date.now(),
        endedReason: null,
        winnerUid: null
      };

      if (isAiChat) {
        renderWordChainState(nextState);
        const aiReq = pretty.slice(-1).toUpperCase();
        const pool = (WC_AI_DICT[aiReq] || ['Apple']).filter((w) => !nextWords.some((u) => u.toLowerCase() === w.toLowerCase()));
        const aiPick = pool[Math.floor(Math.random() * pool.length)] || (aiReq + 'on');
        clearTimeout(wcAiTimer);
        wcAiTimer = setTimeout(() => {
          if (!wcState || wcState.endedReason || !isAiChat) return;
          const aiScores = Object.assign({}, wcState.scores || {});
          aiScores[CS_AI_UID] = (aiScores[CS_AI_UID] || 0) + 1;
          playSound('receive');
          renderWordChainState({
            active: true,
            words: nextWords.concat([aiPick]),
            lastBy: CS_AI_UID,
            turnUid: myUid,
            scores: aiScores,
            turnStartedAt: Date.now(),
            endedReason: null,
            winnerUid: null
          });
        }, 1100);
      } else if (currentRoomId) {
        db.ref(`rooms/${currentRoomId}/wordchain`).set(nextState).catch(() => {});
      }
    });
  }

  // 5. Shared Live Whiteboard
  let boardStrokesRef = null;
  let boardDrawing = false;
  let lastBoardPt = null;

  function closeBoardDock() {
    if (boardDock) boardDock.classList.add('hidden');
    if (liveBoardCanvas) {
      const ctx = liveBoardCanvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, liveBoardCanvas.width, liveBoardCanvas.height);
    }
  }

  function drawBoardSegment(seg) {
    if (!liveBoardCanvas || !seg) return;
    const ctx = liveBoardCanvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = seg.color || '#111111';
    ctx.lineWidth = seg.w || 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(seg.x0 * liveBoardCanvas.width, seg.y0 * liveBoardCanvas.height);
    ctx.lineTo(seg.x1 * liveBoardCanvas.width, seg.y1 * liveBoardCanvas.height);
    ctx.stroke();
  }

  function wireBoardListeners(roomRef) {
    if (boardStrokesRef) boardStrokesRef.off();
    boardStrokesRef = roomRef.child('board/strokes');
    boardStrokesRef.on('child_added', (snap) => {
      const seg = snap.val();
      if (seg) {
        if (boardDock && boardDock.classList.contains('hidden')) {
          boardDock.classList.remove('hidden');
        }
        drawBoardSegment(seg);
      }
    });
    boardStrokesRef.on('child_removed', () => {
      if (liveBoardCanvas) {
        const ctx = liveBoardCanvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, liveBoardCanvas.width, liveBoardCanvas.height);
      }
    });
  }

  if (toolBoardBtn) {
    toolBoardBtn.addEventListener('click', () => {
      if (plusMenu) plusMenu.classList.add('hidden');
      if (boardDock) boardDock.classList.remove('hidden');
    });
  }

  if (boardCloseBtn) {
    boardCloseBtn.addEventListener('click', () => {
      if (boardDock) boardDock.classList.add('hidden');
    });
  }

  if (boardClearBtn) {
    boardClearBtn.addEventListener('click', () => {
      if (liveBoardCanvas) {
        const ctx = liveBoardCanvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, liveBoardCanvas.width, liveBoardCanvas.height);
      }
      if (currentRoomId && !isAiChat) {
        db.ref(`rooms/${currentRoomId}/board/strokes`).remove().catch(() => {});
      }
    });
  }

  if (liveBoardCanvas) {
    const getNormPt = (e) => {
      const rect = liveBoardCanvas.getBoundingClientRect();
      return {
        x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
        y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
      };
    };

    liveBoardCanvas.addEventListener('pointerdown', (e) => {
      boardDrawing = true;
      lastBoardPt = getNormPt(e);
      liveBoardCanvas.setPointerCapture(e.pointerId);
    });

    liveBoardCanvas.addEventListener('pointermove', (e) => {
      if (!boardDrawing || !lastBoardPt) return;
      const pt = getNormPt(e);
      const seg = { x0: lastBoardPt.x, y0: lastBoardPt.y, x1: pt.x, y1: pt.y, color: '#111111', w: 3 };
      drawBoardSegment(seg);
      lastBoardPt = pt;
      if (currentRoomId && !isAiChat) {
        db.ref(`rooms/${currentRoomId}/board/strokes`).push(seg).catch(() => {});
      }
    });

    const stopBoardDraw = () => {
      boardDrawing = false;
      lastBoardPt = null;
    };
    liveBoardCanvas.addEventListener('pointerup', stopBoardDraw);
    liveBoardCanvas.addEventListener('pointercancel', stopBoardDraw);
  }

  // =========================================================================
  // PWA Professional Features: Notifications, Badging, Haptics, WakeLock, Invite Link
  // =========================================================================
  function haptic(ms = 14) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }

  const notifToggle = document.getElementById('notif-toggle');
  const notifPrivacyToggle = document.getElementById('notif-privacy-toggle');
  let notifEnabled = localStorage.getItem('sl_notif_on') !== '0';
  let notifPrivacy = localStorage.getItem('sl_notif_priv') === '1';
  let unreadBadgeCount = 0;

  const PUSH_WORKER_URL = 'https://strangerlink-push.ratul12208108.workers.dev';
  const VAPID_PUBLIC_KEY = 'BKB_uuwpIkVMHG6V8MQcg1c3F7ZxE8Fft-iW_6dAjQXaoguKzPYzZuK_Am2PPo3v82DjhGNHT7TQQ9hQxpJYvzc';

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  async function registerBackgroundPush() {
    if (!notifEnabled || !myUid) return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
      if ('caches' in window) {
        const metaCache = await caches.open('sl-meta');
        await metaCache.put('/__my_uid__', new Response(myUid));
      }
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
        });
      }
      await fetch(`${PUSH_WORKER_URL}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: myUid, subscription: sub.toJSON() })
      });
    } catch (_) {}
  }

  function triggerRemotePush(targetUid) {
    if (!targetUid) return;
    fetch(`${PUSH_WORKER_URL}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUid })
    }).catch(() => {});
  }

  if (notifToggle) {
    notifToggle.checked = notifEnabled;
    notifToggle.addEventListener('change', async () => {
      notifEnabled = notifToggle.checked;
      localStorage.setItem('sl_notif_on', notifEnabled ? '1' : '0');
      if (notifEnabled && 'Notification' in window && Notification.permission === 'default') {
        try {
          const perm = await Notification.requestPermission();
          if (perm === 'granted') registerBackgroundPush();
        } catch (_) {}
      } else if (notifEnabled) {
        registerBackgroundPush();
      }
    });
  }
  if (notifPrivacyToggle) {
    notifPrivacyToggle.checked = notifPrivacy;
    notifPrivacyToggle.addEventListener('change', () => {
      notifPrivacy = notifPrivacyToggle.checked;
      localStorage.setItem('sl_notif_priv', notifPrivacy ? '1' : '0');
    });
  }

  // Ask notification permission on 2nd+ app visit or when starting chat
  function maybePromptNotifications() {
    if (!notifEnabled || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      registerBackgroundPush();
      return;
    }
    if (Notification.permission === 'default' && !localStorage.getItem('sl_notif_prompted')) {
      localStorage.setItem('sl_notif_prompted', '1');
      Notification.requestPermission().then((perm) => {
        if (perm === 'granted') registerBackgroundPush();
      }).catch(() => {});
    }
  }
  registerBackgroundPush();
  try {
    const visits = Number(localStorage.getItem('sl_visit_num') || '0') + 1;
    localStorage.setItem('sl_visit_num', String(visits));
    if (visits >= 2) {
      document.addEventListener('click', maybePromptNotifications, { once: true });
    }
  } catch (_) {}

  function sendAppNotification(title, body, tag = 'sl-msg') {
    if (!notifEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;
    const displayBody = notifPrivacy ? 'New message received' : String(body || '').slice(0, 100);
    unreadBadgeCount++;
    try { if (navigator.setAppBadge) navigator.setAppBadge(unreadBadgeCount); } catch (_) {}
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.showNotification(title || 'StrangerLink', {
          body: displayBody,
          icon: './icon.svg',
          badge: './icon.svg',
          tag,
          renotify: true,
          silent: false,
          vibrate: [200, 100, 200]
        });
      }).catch(() => {
        try { new Notification(title || 'StrangerLink', { body: displayBody, icon: './icon.svg', tag }); } catch (_) {}
      });
    } else {
      try { new Notification(title || 'StrangerLink', { body: displayBody, icon: './icon.svg', tag }); } catch (_) {}
    }
  }

  function clearAppUnreadBadge() {
    unreadBadgeCount = 0;
    try { if (navigator.clearAppBadge) navigator.clearAppBadge(); } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') clearAppUnreadBadge();
  });
  window.addEventListener('focus', clearAppUnreadBadge);

  // Screen Wake Lock during active calls/chats
  let wakeLockSentinel = null;
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      }
    } catch (_) {}
  }
  if (typeof callAcceptBtn !== 'undefined' && callAcceptBtn) {
    callAcceptBtn.addEventListener('click', requestWakeLock);
  }
  if (typeof toolVoiceCallBtn !== 'undefined' && toolVoiceCallBtn) {
    toolVoiceCallBtn.addEventListener('click', requestWakeLock);
  }

  // Share Invite Link button helper for Private Rooms
  const shareUrlParams = new URLSearchParams(window.location.search);
  const deepRoom = (shareUrlParams.get('room') || '').replace(/\D/g, '').slice(0, 6);
  if (deepRoom.length === 6 && roomCodeInput && joinRoomBtn) {
    roomCodeInput.value = deepRoom;
    try { window.history.replaceState({}, '', window.location.pathname); } catch (_) {}
    setTimeout(() => { joinRoomBtn.click(); }, 350);
  }

  // Friend Mute List & WhatsApp/Messenger-style Floating Banner
  let mutedFriends = {};
  try { mutedFriends = JSON.parse(localStorage.getItem('sl_muted_friends') || '{}') || {}; } catch (_) {}
  function isFriendMuted(uid) { return Boolean(uid && mutedFriends[uid]); }
  function toggleMuteFriend(uid) {
    if (!uid) return false;
    if (mutedFriends[uid]) delete mutedFriends[uid];
    else mutedFriends[uid] = true;
    try { localStorage.setItem('sl_muted_friends', JSON.stringify(mutedFriends)); } catch (_) {}
    return Boolean(mutedFriends[uid]);
  }

  let waBannerTimer = null;
  function showWhatsAppBanner(friend, text, roomId) {
    if (!friend || isFriendMuted(friend.id)) return;
    playSound('notif');
    haptic([18, 40, 22]);
    if (document.visibilityState !== 'visible' && typeof sendAppNotification === 'function') {
      sendAppNotification(friend.name, text || 'Sent you a message', `inbox_${friend.id}`);
    }

    let banner = document.getElementById('wa-msg-banner');
    if (banner) banner.remove();
    clearTimeout(waBannerTimer);

    banner = document.createElement('div');
    banner.id = 'wa-msg-banner';
    banner.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:260;width:min(94vw,430px);background:#111114;color:#fff;border:1px solid #27272a;border-radius:18px;padding:12px 14px;box-shadow:0 18px 44px rgba(0,0,0,0.28);display:flex;align-items:center;gap:12px;font-family:Inter,sans-serif;';

    const avatar = document.createElement('div');
    avatar.style.cssText = 'width:38px;height:38px;border-radius:50%;background:#16a34a;color:#fff;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center;flex-shrink:0;';
    avatar.textContent = (friend.name || 'F').charAt(0).toUpperCase();

    const body = document.createElement('div');
    body.style.cssText = 'flex:1;min-width:0;cursor:pointer;';
    const titleEl = document.createElement('div');
    titleEl.style.cssText = 'font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    titleEl.textContent = friend.name;
    const msgEl = document.createElement('div');
    msgEl.style.cssText = 'font-size:12px;color:#a1a1aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px;';
    msgEl.textContent = notifPrivacy ? 'New message' : (text || 'New message');
    body.appendChild(titleEl);
    body.appendChild(msgEl);
    body.addEventListener('click', () => {
      banner.remove();
      startDirectFriendChat(friend, isUserOnline(friend.id));
    });

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.style.cssText = 'background:#16a34a;color:#fff;border:none;border-radius:999px;padding:6px 11px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0;';
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', () => {
      banner.remove();
      startDirectFriendChat(friend, isUserOnline(friend.id));
    });

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.style.cssText = 'background:#27272a;color:#e4e4e7;border:none;border-radius:999px;padding:6px 10px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0;';
    muteBtn.textContent = 'Mute';
    muteBtn.addEventListener('click', () => {
      toggleMuteFriend(friend.id);
      banner.remove();
      showToast(`${friend.name} muted`);
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.style.cssText = 'background:none;border:none;color:#71717a;font-size:17px;cursor:pointer;line-height:1;padding:0 2px;flex-shrink:0;';
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', () => banner.remove());

    banner.appendChild(avatar);
    banner.appendChild(body);
    banner.appendChild(openBtn);
    banner.appendChild(muteBtn);
    banner.appendChild(closeBtn);
    document.body.appendChild(banner);

    waBannerTimer = setTimeout(() => { if (banner && banner.parentNode) banner.remove(); }, 7000);
  }

  // Persistent Offline Friend Inbox listener
  db.ref(`rooms/__inbox__/${myUid}`).on('child_added', (snap) => {
    const item = snap.val();
    if (!item || !item.from) return;
    const friend = getFriendById(item.from);
    if (!friend) {
      snap.ref.remove().catch(() => {});
      return;
    }
    if (currentRoomId === item.roomId && chatState === 'connected') {
      snap.ref.remove().catch(() => {});
      return;
    }
    showWhatsAppBanner(friend, item.text || 'Sent you a message', item.roomId);
    snap.ref.remove().catch(() => {});
  });

  // Add Share Link action when Private Room is created
  if (createRoomBtn) {
    createRoomBtn.addEventListener('click', () => {
      setTimeout(() => {
        if (!isPrivateGroup || !privateRoomCode) return;
        const shareUrl = `${window.location.origin}${window.location.pathname}?room=${privateRoomCode}`;
        const card = document.createElement('div');
        card.className = 'friend-request-card';
        const lbl = document.createElement('span');
        lbl.textContent = `Invite link ready for Room ${privateRoomCode}`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-accept-sm';
        btn.textContent = 'Share Link';
        btn.addEventListener('click', async () => {
          haptic(15);
          if (navigator.share) {
            try {
              await navigator.share({
                title: 'Join my StrangerLink Private Room',
                text: `Join my private chat room on StrangerLink (Code: ${privateRoomCode})`,
                url: shareUrl
              });
              return;
            } catch (_) {}
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(shareUrl).then(() => showToast('Invite link copied!')).catch(() => {});
          }
        });
        card.appendChild(lbl);
        card.appendChild(btn);
        chatMessages.appendChild(card);
        scrollToBottom(true);
      }, 650);
    });
  }

  // ==================== ENTERPRISE: TRANSLATE, PHOTO SHARE, TOPIC CHANNELS & RECONNECT ====================
  (function initEnterpriseChatFeatures() {
    // 1. 1-Tap Message Translation (BN <-> EN)
    const translateBtn = document.getElementById('action-translate-btn');
    if (translateBtn) {
      translateBtn.addEventListener('click', async () => {
        const msg = activeActionMsg;
        closeActionPopover();
        if (!msg || !msg.text || msg.text.startsWith('[')) {
          showToast('Only text messages can be translated');
          return;
        }
        const bubbleEl = document.querySelector(`[data-msg-id="${msg.id}"] .msg-bubble`);
        if (!bubbleEl) return;
        let noteEl = bubbleEl.querySelector('.msg-translated-note');
        if (noteEl) {
          noteEl.remove();
          return;
        }
        const hasBangla = /[\u0980-\u09FF]/.test(msg.text);
        const sl = hasBangla ? 'bn' : 'en';
        const tl = hasBangla ? 'en' : 'bn';
        showToast('Translating...');
        let translated = '';
        try {
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(msg.text)}`;
          const res = await fetch(url);
          if (res.ok) {
            const json = await res.json();
            if (Array.isArray(json && json[0])) {
              translated = json[0].map((part) => part[0]).join('');
            }
          }
        } catch (_) {}

        if (!translated) {
          try {
            const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(msg.text)}&langpair=${sl}|${tl}`;
            const mmRes = await fetch(mmUrl);
            if (mmRes.ok) {
              const mmJson = await mmRes.json();
              if (mmJson && mmJson.responseData && mmJson.responseData.translatedText) {
                translated = mmJson.responseData.translatedText;
              }
            }
          } catch (_) {}
        }

        if (translated) {
          noteEl = document.createElement('div');
          noteEl.className = 'msg-translated-note';
          noteEl.textContent = `🌐 ${translated}`;
          bubbleEl.appendChild(noteEl);
        } else {
          showToast('Translation unavailable right now');
        }
      });
    }

    // 2. Compressed Photo Sharing with Safety Blur
    const toolPhotoBtn = document.getElementById('tool-photo-btn');
    const photoInput = document.getElementById('photo-file-input');
    if (toolPhotoBtn && photoInput) {
      toolPhotoBtn.addEventListener('click', () => {
        plusMenu.classList.add('hidden');
        if (chatState !== 'connected') return;
        photoInput.value = '';
        photoInput.click();
      });

      photoInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file || chatState !== 'connected') return;
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => {
            const maxDim = 720;
            let w = img.width, h = img.height;
            if (w > maxDim || h > maxDim) {
              if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
              else { w = Math.round((w * maxDim) / h); h = maxDim; }
            }
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);

            // Client-Side AI NSFW / Explicit Skin-Tone Pre-Guard
            try {
              const imgData = ctx.getImageData(Math.floor(w * 0.2), Math.floor(h * 0.2), Math.max(1, Math.floor(w * 0.6)), Math.max(1, Math.floor(h * 0.6))).data;
              let skinPx = 0, totalPx = imgData.length / 4;
              for (let i = 0; i < imgData.length; i += 4) {
                const r = imgData[i], g = imgData[i + 1], b = imgData[i + 2];
                if (r > 95 && g > 40 && b > 20 && (Math.max(r, g, b) - Math.min(r, g, b) > 15) && Math.abs(r - g) > 15 && r > g && r > b) {
                  skinPx++;
                }
              }
              if (totalPx > 100 && (skinPx / totalPx) > 0.62) {
                recordStrike(['NSFW Photo Guard']);
                showToast('Photo blocked by Safety Guard (explicit content risk)');
                return;
              }
            } catch (_) {}

            const dataUrl = c.toDataURL('image/jpeg', 0.65);

            if (isAiChat) {
              const id = `ai_u_${Date.now()}`;
              addChatBubble(id, { id, from: myUid, type: 'photo', image: dataUrl, text: '[Photo]', ts: Date.now(), vanish: vanishMode });
              handleUserMessageToAi('I just shared a photo with you!');
              return;
            }
            if (!currentRoomId) return;
            const msgRef = db.ref(`rooms/${currentRoomId}/messages`).push();
            msgRef.set({
              id: msgRef.key,
              from: myUid,
              type: 'photo',
              image: dataUrl,
              text: '[Photo]',
              ts: firebase.database.ServerValue.TIMESTAMP,
              vanish: vanishMode ? true : null
            }).catch(() => showToast('Failed to send photo'));
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });
    }

    // 3. Always-Active Live Topic Channels
    document.querySelectorAll('.topic-chip').forEach((chip) => {
      chip.addEventListener('click', async () => {
        if (!ageConfirmCheck.checked) {
          lobbyError.textContent = 'Please confirm you are 18+ first.';
          lobbyError.classList.remove('hidden');
          return;
        }
        lobbyError.classList.add('hidden');
        const code = chip.dataset.topicCode;
        const membersRef = db.ref(`rooms/__privateRooms__/${code}/members`);
        showToast(`Joining ${chip.textContent.trim()}...`);
        try {
          const snap = await membersRef.once('value');
          const existing = snap.val() || {};
          const now = Date.now();
          let maxNum = 0;
          Object.keys(existing).forEach((uid) => {
            const m = existing[uid];
            if (m && m.num > maxNum) maxNum = m.num;
            if (m && m.ts && (now - m.ts > 120000)) {
              membersRef.child(uid).remove().catch(() => {});
            }
          });
          const myNum = (existing[myUid] && existing[myUid].num) ? existing[myUid].num : (maxNum + 1);
          await membersRef.child(myUid).set({ num: myNum, ts: firebase.database.ServerValue.TIMESTAMP });
          membersRef.child(myUid).onDisconnect().remove();
          joinPrivateGroupRoom(`topic_${code}`, code, myNum);
        } catch (_) {
          showToast('Could not join topic channel');
        }
      });
    });

    // 4. Network Auto-Reconnect Recovery
    window.addEventListener('offline', () => {
      showToast('Network lost — waiting to reconnect...');
    });
    window.addEventListener('online', () => {
      showToast('Network restored — reconnecting...');
      try { firebase.database().goOnline(); } catch (_) {}
      sendHeartbeat();
    });
  })();

  // ==================== TRUST SCORE, CAMPUS MODE, PRO/RECONNECT & VIRAL REFERRALS ====================
  (function initGrowthAndTrust() {
    // 1. Trust & Karma Score
    window.__slTrustScore = Number(localStorage.getItem('sl_trust_score') || '100') || 100;
    db.ref(`rooms/__trust__/${myUid}`).on('value', (s) => {
      const val = s.val();
      if (typeof val === 'number') {
        window.__slTrustScore = Math.max(0, Math.min(200, val));
        try { localStorage.setItem('sl_trust_score', String(window.__slTrustScore)); } catch (_) {}
      }
    });

    let lastHumanPartner = null;
    const origJoinRoom = joinRoom;
    joinRoom = function (roomId, partnerUid, region, sharedInterests) {
      if (partnerUid && partnerUid !== CS_AI_UID) lastHumanPartner = partnerUid;
      return origJoinRoom.apply(this, arguments);
    };

    window.__slOnHumanChatEnded = function (reason) {
      if (reason === 'reported' || isAiChat || isPrivateGroup || !lastHumanPartner) return;
      const partnerUid = lastHumanPartner;
      const card = document.createElement('div');
      card.className = 'inline-friend-card';
      card.style.flexWrap = 'wrap';
      card.style.gap = '8px';

      const lbl = document.createElement('span');
      lbl.textContent = 'Rate this vibe (anti-troll):';
      const upBtn = document.createElement('button');
      upBtn.type = 'button'; upBtn.className = 'btn-outline-sm'; upBtn.textContent = '👍 Good';
      const downBtn = document.createElement('button');
      downBtn.type = 'button'; downBtn.className = 'btn-outline-sm'; downBtn.textContent = '👎 Troll';

      const ratePartner = (delta, msg) => {
        db.ref(`rooms/__trust__/${partnerUid}`).transaction((cur) => {
          const base = typeof cur === 'number' ? cur : 100;
          return Math.max(0, Math.min(200, base + delta));
        }).catch(() => {});
        lbl.textContent = msg;
        upBtn.remove();
        downBtn.remove();
      };
      upBtn.addEventListener('click', () => ratePartner(3, 'Thanks! +3 Trust given 👍'));
      downBtn.addEventListener('click', () => ratePartner(-8, 'Reported vibe (-8 Trust)'));

      const recBtn = document.createElement('button');
      recBtn.type = 'button'; recBtn.className = 'btn-accept-sm';
      const hasAdCredits = () => (Number(localStorage.getItem('sl_ad_reconnects') || '0') || 0) > 0;
      const updateRecLabel = () => {
        recBtn.textContent = (window.__slIsPro || hasAdCredits()) ? '⚡ Reconnect' : '🎬 Watch Ad / Reconnect';
      };
      updateRecLabel();
      recBtn.addEventListener('click', async () => {
        if (!window.__slIsPro && !hasAdCredits()) {
          if (typeof window.__slWatchRewardedAdForReconnect === 'function') {
            const rewarded = await window.__slWatchRewardedAdForReconnect();
            if (!rewarded) {
              document.getElementById('pro-modal').classList.remove('hidden');
              showToast('Unlock Pro (3 referrals) or watch a rewarded ad in the app!');
              return;
            }
            updateRecLabel();
          } else {
            document.getElementById('pro-modal').classList.remove('hidden');
            showToast('Reconnect is a StrangerLink Pro feature (3 referrals = Free!)');
            return;
          }
        }
        if (!window.__slIsPro && hasAdCredits()) {
          const cur = Number(localStorage.getItem('sl_ad_reconnects') || '0') || 0;
          localStorage.setItem('sl_ad_reconnects', String(Math.max(0, cur - 1)));
        }
        if (!isUserOnline(partnerUid)) {
          showToast('Previous stranger is offline now.');
          return;
        }
        const newRoomId = `rec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        if (window.__slPendingReconnect && window.__slPendingReconnect.timer) {
          clearTimeout(window.__slPendingReconnect.timer);
        }
        recBtn.disabled = true;
        recBtn.textContent = '⏳ Waiting...';
        const timeoutId = setTimeout(() => {
          if (window.__slPendingReconnect && window.__slPendingReconnect.roomId === newRoomId) {
            window.__slPendingReconnect = null;
            recBtn.disabled = false;
            recBtn.textContent = '⚡ Reconnect';
            db.ref(`rooms/${newRoomId}`).remove().catch(() => {});
            showToast('No response to reconnect request.');
          }
        }, 30000);
        window.__slPendingReconnect = {
          roomId: newRoomId,
          partnerUid,
          region: selectedRegion,
          btn: recBtn,
          timer: timeoutId
        };
        db.ref(`rooms/${newRoomId}/meta`).set({
          users: { [myUid]: true, [partnerUid]: true },
          createdAt: firebase.database.ServerValue.TIMESTAMP,
          region: selectedRegion
        }).then(() => {
          return db.ref(`invites/${partnerUid}`).set({
            type: 'reconnect',
            from: myUid,
            roomId: newRoomId,
            region: selectedRegion,
            ts: firebase.database.ServerValue.TIMESTAMP
          });
        }).then(() => {
          showToast('Reconnect invite sent! Waiting for stranger...');
        }).catch(() => {
          clearTimeout(timeoutId);
          window.__slPendingReconnect = null;
          recBtn.disabled = false;
          recBtn.textContent = '⚡ Reconnect';
          showToast('Could not send reconnect invite');
        });
      });

      const shareCardBtn = document.createElement('button');
      shareCardBtn.type = 'button'; shareCardBtn.className = 'btn-outline-sm';
      shareCardBtn.textContent = '📸 Share Card';
      shareCardBtn.addEventListener('click', () => {
        if (typeof window.__slShareStoryCard === 'function') {
          window.__slShareStoryCard({
            badge: 'STRANGERLINK VIBE',
            statValue: `${window.__slTrustScore || 100} 🔥`,
            statLabel: 'Safe Vibe Trust Score',
            headline: 'Just had a great anonymous chat on StrangerLink!',
            subline: window.__slCampusTag ? `Verified ${window.__slCampusTag} Student` : 'Anonymous • Zero History • BD & Global'
          });
        }
      });

      card.appendChild(lbl);
      card.appendChild(upBtn);
      card.appendChild(downBtn);
      card.appendChild(recBtn);
      card.appendChild(shareCardBtn);
      chatMessages.appendChild(card);
      scrollToBottom(true);
    };

    // 2. Campus / Verified Student Mode (.edu / .edu.bd / .ac.bd)
    const campusModal = document.getElementById('campus-modal');
    const openCampusBtn = document.getElementById('open-campus-btn');
    const campusCloseBtn = document.getElementById('campus-close-btn');
    const campusEmailInput = document.getElementById('campus-email-input');
    const campusVerifyBtn = document.getElementById('campus-verify-btn');
    const campusStatusPill = document.getElementById('campus-status-pill');
    const campusOnlyToggle = document.getElementById('campus-only-toggle');

    window.__slCampusTag = localStorage.getItem('sl_campus_tag') || '';
    window.__slCampusOnly = localStorage.getItem('sl_campus_only') === '1';
    if (campusOnlyToggle) campusOnlyToggle.checked = window.__slCampusOnly;
    const updateCampusUI = () => {
      if (campusStatusPill) {
        campusStatusPill.textContent = window.__slCampusTag ? `🎓 Verified: ${window.__slCampusTag}` : 'Not verified';
      }
    };
    updateCampusUI();

    if (openCampusBtn && campusModal) {
      openCampusBtn.addEventListener('click', () => {
        document.getElementById('settings-modal').classList.add('hidden');
        campusModal.classList.remove('hidden');
      });
    }
    if (campusCloseBtn && campusModal) campusCloseBtn.addEventListener('click', () => campusModal.classList.add('hidden'));
    if (campusModal) campusModal.addEventListener('click', (e) => { if (e.target === campusModal) campusModal.classList.add('hidden'); });
    if (campusOnlyToggle) {
      campusOnlyToggle.addEventListener('change', () => {
        window.__slCampusOnly = campusOnlyToggle.checked;
        localStorage.setItem('sl_campus_only', window.__slCampusOnly ? '1' : '0');
      });
    }
    if (campusVerifyBtn && campusEmailInput) {
      campusVerifyBtn.addEventListener('click', () => {
        const email = campusEmailInput.value.trim().toLowerCase();
        const m = email.match(/^[^@\s]+@([a-z0-9.-]+\.(edu|edu\.bd|ac\.bd))$/i);
        if (!m) {
          showToast('Enter a valid .edu, .edu.bd, or .ac.bd email');
          return;
        }
        const dom = m[1].split('.')[0].toUpperCase();
        window.__slCampusTag = dom;
        localStorage.setItem('sl_campus_tag', dom);
        updateCampusUI();
        sendHeartbeat();
        showToast(`Verified as 🎓 ${dom} student!`);
      });
    }

    // 3. StrangerLink Pro & Viral Referral Loop
    const proModal = document.getElementById('pro-modal');
    const openProBtn = document.getElementById('open-pro-btn');
    const proCloseBtn = document.getElementById('pro-close-btn');
    const proStatusPill = document.getElementById('pro-status-pill');
    const refProgressText = document.getElementById('ref-progress-text');
    const copyRefBtn = document.getElementById('copy-ref-btn');
    const proTrxInput = document.getElementById('pro-trx-input');
    const proTrxSubmit = document.getElementById('pro-trx-submit');

    window.__slIsPro = false;
    window.__slProFlair = localStorage.getItem('sl_pro_flair') || '⚡ Pro';
    let refCount = 0;
    let adminProUntil = 0;

    function refreshProState() {
      const unlockedByRef = refCount >= 3;
      const unlockedByAdmin = adminProUntil > Date.now();
      window.__slIsPro = unlockedByRef || unlockedByAdmin;
      if (refProgressText) refProgressText.textContent = `${Math.min(3, refCount)}/3`;
      if (proStatusPill) {
        proStatusPill.textContent = window.__slIsPro
          ? `⚡ Pro Active (${window.__slProFlair})`
          : `Free Plan • ${refCount}/3 referrals`;
      }
    }

    // Track incoming ?ref=UID
    try {
      const refUid = new URLSearchParams(window.location.search).get('ref');
      if (refUid && refUid !== myUid && !localStorage.getItem('sl_ref_claimed')) {
        localStorage.setItem('sl_ref_claimed', refUid);
        db.ref(`rooms/__referrals__/${refUid}/${myUid}`).set(true).catch(() => {});
      }
    } catch (_) {}

    db.ref(`rooms/__referrals__/${myUid}`).on('value', (s) => {
      refCount = s.exists() ? s.numChildren() : 0;
      refreshProState();
    });
    db.ref(`rooms/__proUsers__/${myUid}`).on('value', (s) => {
      const v = s.val();
      adminProUntil = (v && v.until) ? Number(v.until) : 0;
      refreshProState();
    });

    if (openProBtn && proModal) {
      openProBtn.addEventListener('click', () => {
        document.getElementById('settings-modal').classList.add('hidden');
        proModal.classList.remove('hidden');
      });
    }
    if (proCloseBtn && proModal) proCloseBtn.addEventListener('click', () => proModal.classList.add('hidden'));
    if (proModal) proModal.addEventListener('click', (e) => { if (e.target === proModal) proModal.classList.add('hidden'); });

    document.querySelectorAll('[data-flair]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!window.__slIsPro) { showToast('Unlock Pro via 3 referrals or ৳99/mo first!'); return; }
        window.__slProFlair = b.dataset.flair;
        localStorage.setItem('sl_pro_flair', window.__slProFlair);
        refreshProState();
        showToast(`Flair set to ${window.__slProFlair}`);
      });
    });

    if (copyRefBtn) {
      copyRefBtn.addEventListener('click', async () => {
        const refUrl = `https://strangerlink-bd.github.io/?ref=${encodeURIComponent(myUid)}`;
        try {
          await navigator.clipboard.writeText(refUrl);
          showToast('Referral link copied! Invite 3 friends for free Pro!');
        } catch (_) {
          prompt('Copy your Referral Link:', refUrl);
        }
      });
    }

    if (proTrxSubmit && proTrxInput) {
      proTrxSubmit.addEventListener('click', () => {
        const trx = proTrxInput.value.trim();
        if (trx.length < 4) { showToast('Enter a valid bKash/Nagad TrxID'); return; }
        db.ref(`rooms/__proRequests__/${myUid}`).set({
          uid: myUid,
          trxId: trx,
          ts: firebase.database.ServerValue.TIMESTAMP
        }).then(() => {
          proTrxInput.value = '';
          showToast('TrxID submitted! Admin will activate your Pro soon.');
        }).catch(() => {});
      });
    }

    // 4. Per-Chat AI Vibe Customization
    const aiVibeBtn = document.getElementById('ai-vibe-btn');
    const aiVibeModal = document.getElementById('ai-vibe-modal');
    const aiVibeCancel = document.getElementById('ai-vibe-cancel-btn');
    const aiVibeApply = document.getElementById('ai-vibe-apply-btn');
    const aiVibeInput = document.getElementById('ai-vibe-custom-input');
    const aiVibeLang = document.getElementById('ai-vibe-lang-select');
    let selectedVibeLabel = 'Default';

    if (aiVibeBtn && aiVibeModal) {
      aiVibeBtn.addEventListener('click', () => {
        if (aiVibeInput) aiVibeInput.value = window.__slSessionAiPersona || '';
        if (aiVibeLang) aiVibeLang.value = window.__slSessionAiLang || '';
        aiVibeModal.classList.remove('hidden');
      });
    }
    if (aiVibeCancel && aiVibeModal) aiVibeCancel.addEventListener('click', () => aiVibeModal.classList.add('hidden'));
    if (aiVibeModal) aiVibeModal.addEventListener('click', (e) => { if (e.target === aiVibeModal) aiVibeModal.classList.add('hidden'); });

    document.querySelectorAll('[data-vibe-prompt]').forEach((chip) => {
      chip.addEventListener('click', () => {
        selectedVibeLabel = chip.dataset.vibeLabel || 'Custom';
        if (aiVibeInput) aiVibeInput.value = chip.dataset.vibePrompt || '';
        document.querySelectorAll('[data-vibe-prompt]').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
      });
    });

    if (aiVibeApply && aiVibeModal) {
      aiVibeApply.addEventListener('click', () => {
        const custom = aiVibeInput ? aiVibeInput.value.trim() : '';
        const lang = aiVibeLang ? aiVibeLang.value : '';
        window.__slSessionAiPersona = custom;
        window.__slSessionAiLang = lang;
        csAiHistory = [];
        if (aiVibeBtn) {
          aiVibeBtn.textContent = custom ? `✨ ${selectedVibeLabel}` : '✨ Vibe';
        }
        aiVibeModal.classList.add('hidden');
        addSystemMessage(`✨ AI Vibe updated for this chat (${custom ? selectedVibeLabel : 'Admin Default'}${lang ? ' • ' + lang : ''}).`);
      });
    }

    // 5. User-Created Saved AI Personas (Character.ai-style)
    const savedPersonasWrap = document.getElementById('ai-saved-personas');
    const personaNameInput = document.getElementById('ai-persona-name-input');
    const savePersonaBtn = document.getElementById('ai-save-persona-btn');
    const loadSavedPersonas = () => {
      try { return JSON.parse(localStorage.getItem('sl_custom_ai_personas') || '[]'); } catch (_) { return []; }
    };
    const renderSavedPersonas = () => {
      if (!savedPersonasWrap) return;
      const list = loadSavedPersonas();
      savedPersonasWrap.innerHTML = '';
      list.forEach((p, idx) => {
        const chip = document.createElement('div');
        chip.className = 'quick-chip';
        chip.style.display = 'inline-flex';
        chip.style.alignItems = 'center';
        chip.style.gap = '6px';
        const lbl = document.createElement('span');
        lbl.textContent = `🎭 ${p.name}`;
        lbl.style.cursor = 'pointer';
        lbl.addEventListener('click', () => {
          selectedVibeLabel = p.name;
          if (aiVibeInput) aiVibeInput.value = p.prompt;
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.textContent = '✕';
        del.style.cssText = 'background:transparent;border:none;color:inherit;cursor:pointer;font-size:11px;opacity:0.7;';
        del.addEventListener('click', () => {
          const next = loadSavedPersonas().filter((_, i) => i !== idx);
          localStorage.setItem('sl_custom_ai_personas', JSON.stringify(next));
          renderSavedPersonas();
        });
        chip.appendChild(lbl);
        chip.appendChild(del);
        savedPersonasWrap.appendChild(chip);
      });
    };
    renderSavedPersonas();
    if (savePersonaBtn && personaNameInput && aiVibeInput) {
      savePersonaBtn.addEventListener('click', () => {
        const name = personaNameInput.value.trim();
        const prompt = aiVibeInput.value.trim();
        if (!name || !prompt) { showToast('Enter both persona name & instruction'); return; }
        const list = loadSavedPersonas();
        list.unshift({ name, prompt });
        localStorage.setItem('sl_custom_ai_personas', JSON.stringify(list.slice(0, 12)));
        personaNameInput.value = '';
        renderSavedPersonas();
        showToast(`Saved persona "${name}"!`);
      });
    }

    // 6. True E2EE (AES-GCM 256-bit) Helpers for Private Rooms
    const keyCache = new Map();
    async function deriveE2eeKey(roomCode) {
      if (keyCache.has(roomCode)) return keyCache.get(roomCode);
      const enc = new TextEncoder();
      const baseKey = await window.crypto.subtle.importKey('raw', enc.encode(String(roomCode)), 'PBKDF2', false, ['deriveKey']);
      const aesKey = await window.crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: enc.encode('strangerlink-e2ee-salt-v1'), iterations: 10000, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      keyCache.set(roomCode, aesKey);
      return aesKey;
    }
    window.__slEncryptE2ee = async (roomCode, plainText) => {
      const key = await deriveE2eeKey(roomCode);
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const ctBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plainText));
      const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
      return { iv: toB64(iv), ct: toB64(ctBuf) };
    };
    window.__slDecryptE2ee = async (roomCode, ivB64, ctB64) => {
      const key = await deriveE2eeKey(roomCode);
      const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
      const ptBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(ivB64) }, key, fromB64(ctB64));
      return new TextDecoder().decode(ptBuf);
    };
    const aiMentionPill = document.getElementById('ai-mention-pill');
    const aiMentionPopup = document.getElementById('ai-mention-popup');
    const aiMentionPick = document.getElementById('ai-mention-pick');
    const aiMentionChip = document.getElementById('ai-mention-active-chip');
    const aiMentionBar = document.getElementById('ai-mention-bar');

    window.__slMentionAiActive = false;
    window.__slClearMentionChip = () => {
      window.__slMentionAiActive = false;
      if (aiMentionBar) aiMentionBar.classList.add('hidden');
      if (aiMentionPopup) aiMentionPopup.classList.add('hidden');
      if (aiMentionPill) { aiMentionPill.style.background = ''; aiMentionPill.style.color = ''; aiMentionPill.style.borderColor = ''; }
    };

    const activateMentionChip = (stripAtToken) => {
      if (chatState !== 'connected' || isAiChat) return;
      if (stripAtToken) {
        messageInput.value = messageInput.value.replace(/(^|\s)@[a-z\s]{0,12}$/i, '$1').trimStart();
      }
      window.__slMentionAiActive = true;
      if (aiMentionBar) aiMentionBar.classList.remove('hidden');
      if (aiMentionPopup) aiMentionPopup.classList.add('hidden');
      if (aiMentionPill) { aiMentionPill.style.background = '#2563eb'; aiMentionPill.style.color = '#fff'; aiMentionPill.style.borderColor = '#2563eb'; }
      messageInput.focus();
    };

    if (aiMentionPill) {
      aiMentionPill.addEventListener('click', () => activateMentionChip(false));
    }
    if (aiMentionPick) {
      aiMentionPick.addEventListener('click', () => activateMentionChip(true));
    }
    if (aiMentionChip) {
      aiMentionChip.addEventListener('click', () => {
        window.__slClearMentionChip();
        messageInput.focus();
      });
    }
    if (aiMentionPopup) {
      messageInput.addEventListener('input', () => {
        if (chatState !== 'connected' || isAiChat) {
          aiMentionPopup.classList.add('hidden');
          return;
        }
        const m = messageInput.value.match(/(?:^|\s)@([a-z\s]{0,12})$/i);
        if (m) {
          const q = m[1].trim().toLowerCase();
          if (!q || 'stranger ai'.startsWith(q) || 'ai'.startsWith(q)) {
            aiMentionPopup.classList.remove('hidden');
            return;
          }
        }
        aiMentionPopup.classList.add('hidden');
      });
    }
  })();

  // ==================== VIRAL SHAREABLE STORY CARDS (#5) ====================
  (function initViralStoryCards() {
    function wrapText(ctx, text, maxWidth) {
      const words = String(text || '').split(/\s+/);
      const lines = [];
      let cur = '';
      words.forEach((w) => {
        const next = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(next).width > maxWidth && cur) {
          lines.push(cur);
          cur = w;
        } else {
          cur = next;
        }
      });
      if (cur) lines.push(cur);
      return lines;
    }

    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    window.__slShareStoryCard = async function (opts = {}) {
      const badge = opts.badge || 'STRANGERLINK VIBE';
      const statValue = opts.statValue || `${window.__slTrustScore || 100} 🔥`;
      const statLabel = opts.statLabel || 'Safe Vibe Trust Score';
      const headline = opts.headline || 'Anonymous 1-on-1 Chat, Voice & Games';
      const subline = opts.subline || 'Made by CodeStitcher • BD & Global';
      const refUrl = `https://strangerlink-bd.github.io/?ref=${encodeURIComponent(myUid)}`;

      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');

      const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
      bg.addColorStop(0, '#09090D');
      bg.addColorStop(0.5, '#12131C');
      bg.addColorStop(1, '#09090D');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1920);

      const glow = ctx.createRadialGradient(540, 620, 40, 540, 620, 520);
      glow.addColorStop(0, 'rgba(37, 99, 235, 0.34)');
      glow.addColorStop(1, 'rgba(37, 99, 235, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 1080, 1920);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 54px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('StrangerLink', 540, 210);

      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      roundRect(ctx, 290, 260, 500, 64, 32);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#93C5FD';
      ctx.font = '700 26px Inter, system-ui, sans-serif';
      ctx.fillText(badge, 540, 302);

      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      roundRect(ctx, 90, 440, 900, 760, 48);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 120px Inter, system-ui, sans-serif';
      ctx.fillText(statValue, 540, 690);

      ctx.fillStyle = '#A1A1AA';
      ctx.font = '600 36px Inter, system-ui, sans-serif';
      ctx.fillText(statLabel, 540, 765);

      ctx.fillStyle = '#F4F4F5';
      ctx.font = '700 46px Inter, system-ui, sans-serif';
      const lines = wrapText(ctx, headline, 780);
      lines.slice(0, 3).forEach((ln, i) => {
        ctx.fillText(ln, 540, 900 + i * 62);
      });

      ctx.fillStyle = '#9CA3AF';
      ctx.font = '500 30px Inter, system-ui, sans-serif';
      ctx.fillText(subline, 540, 1120);

      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, 130, 1460, 820, 120, 60);
      ctx.fill();
      ctx.fillStyle = '#09090D';
      ctx.font = '700 34px Inter, system-ui, sans-serif';
      ctx.fillText('Join on strangerlink-bd.github.io', 540, 1532);

      ctx.fillStyle = '#71717A';
      ctx.font = '500 26px Inter, system-ui, sans-serif';
      ctx.fillText('Zero Signup • Real-time Chat • Games • Voice', 540, 1650);

      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) return;
      const file = new File([blob], 'strangerlink-story.png', { type: 'image/png' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: 'StrangerLink Story Card',
            text: `${headline} Join me on StrangerLink: ${refUrl}`
          });
          showToast('Story Card shared! 🎉');
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'strangerlink-story.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      try { await navigator.clipboard.writeText(refUrl); } catch (_) {}
      showToast('Story Card downloaded & referral link copied! 📸');
    };

    const proShareBtn = document.getElementById('share-vibe-card-btn');
    if (proShareBtn) {
      proShareBtn.addEventListener('click', () => {
        window.__slShareStoryCard({
          badge: 'STRANGERLINK VIBE',
          statValue: `${window.__slTrustScore || 100} 🔥`,
          statLabel: 'Safe Vibe Trust Score',
          headline: 'Chat anonymously, play Word Chain & connect!',
          subline: window.__slIsPro ? '⚡ StrangerLink Pro Member' : 'Join with my link for 3x referral Pro!'
        });
      });
    }
  })();

  // ==================== CAPACITOR NATIVE APP: FCM PUSH + ADMOB REWARDED (#3) ====================
  (function initCapacitorNative() {
    const cap = window.Capacitor;
    const isNative = Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
    const plugins = (cap && cap.Plugins) || {};

    // 1. Real Background FCM Push Registration (Capacitor PushNotifications)
    if (isNative && plugins.PushNotifications) {
      const Push = plugins.PushNotifications;
      Push.requestPermissions().then((perm) => {
        if (perm && perm.receive === 'granted') {
          return Push.register();
        }
      }).catch(() => {});

      Push.addListener('registration', (token) => {
        if (token && token.value) {
          db.ref(`rooms/__fcmTokens__/${myUid}`).set({
            token: token.value,
            platform: (typeof cap.getPlatform === 'function' ? cap.getPlatform() : 'android'),
            updatedAt: firebase.database.ServerValue.TIMESTAMP
          }).catch(() => {});
        }
      });

      Push.addListener('pushNotificationActionPerformed', () => {
        const fbBtn = document.getElementById('friends-btn');
        if (fbBtn) fbBtn.click();
      });
    }

    // 2. AdMob Rewarded Video Ad -> 1 Free Reconnect
    const ADMOB_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917'; // Replace with production AdMob Rewarded Unit ID
    if (isNative && plugins.AdMob) {
      try { plugins.AdMob.initialize({ initializeForTesting: false }); } catch (_) {}
    }

    window.__slWatchRewardedAdForReconnect = async function () {
      if (isNative && plugins.AdMob) {
        try {
          await plugins.AdMob.prepareRewardVideoAd({ adId: ADMOB_REWARDED_ID });
          const reward = await plugins.AdMob.showRewardVideoAd();
          if (reward) {
            const cur = Number(localStorage.getItem('sl_ad_reconnects') || '0') || 0;
            localStorage.setItem('sl_ad_reconnects', String(cur + 1));
            showToast('Reward earned: +1 Free Reconnect! ⚡');
            return true;
          }
        } catch (_) {
          showToast('Ad unavailable right now. Try again shortly.');
          return false;
        }
      }
      return false;
    };
  })();
})();
