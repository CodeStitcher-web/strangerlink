// StitcherBot (@StrangerLinkOpsBot) — 24/7 StrangerLink Inspector & Ops Bot
// Deploy on Cloudflare Workers with Secrets: TELEGRAM_BOT_TOKEN, OWNER_CHAT_ID

const SITE_URL = 'https://strangerlink-bd.github.io/';
const DB_URL = 'https://codestitcher-strangers-default-rtdb.asia-southeast1.firebasedatabase.app';
const AI_URL = 'https://cs-ai.ratul12208108.workers.dev';

async function tgCall(token, method, body) {
  return fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function inspectSystem(env = {}) {
  const t0 = Date.now();
  let siteOk = false;
  let siteMs = 0;
  let htmlText = '';
  try {
    const r = await fetch(`${SITE_URL}?t=${Date.now()}`);
    siteOk = r.ok;
    siteMs = Date.now() - t0;
    if (r.ok) htmlText = await r.text();
  } catch (_) {}

  let presence = {};
  try { presence = (await fetchJson(`${DB_URL}/presence.json`)) || {}; } catch (_) {}
  const now = Date.now();
  const active = Object.values(presence).filter((u) => u && (now - (u.ts || 0) < 90000));
  const bdCount = active.filter((u) => u.region === 'BD').length;
  const globalCount = active.filter((u) => u.region !== 'BD').length;
  const queueCount = active.filter((u) => u.searching).length;

  let feedbackCount = 0;
  try {
    const fb = await fetchJson(`${DB_URL}/rooms/__feedback__.json?shallow=true`);
    feedbackCount = fb ? Object.keys(fb).length : 0;
  } catch (_) {}

  let proReqCount = 0;
  try {
    const pr = await fetchJson(`${DB_URL}/rooms/__proRequests__.json?shallow=true`);
    proReqCount = pr ? Object.keys(pr).length : 0;
  } catch (_) {}

  let aiStatus = 'Unknown';
  const tAi = Date.now();
  try {
    if (env.GEMINI_API_KEY) {
      const gr = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite-preview:generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
            generationConfig: { maxOutputTokens: 10 }
          })
        }
      );
      const ms = Date.now() - tAi;
      aiStatus = gr.ok ? `200 OK (${ms}ms)` : `HTTP ${gr.status} (${ms}ms)`;
    } else {
      const ar = await fetch(AI_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: 'Reply OK' }] },
          generationConfig: { maxOutputTokens: 10 },
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }]
        })
      });
      const ms = Date.now() - tAi;
      if (ar.status === 404) {
        const pr = await fetch('https://text.pollinations.ai/openai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'openai', messages: [{ role: 'user', content: 'ping' }] })
        });
        aiStatus = pr.ok ? `Backup AI 200 OK (${Date.now() - tAi}ms)` : `CF Blocked (404)`;
      } else {
        aiStatus = ar.ok ? `200 OK (${ms}ms)` : `HTTP ${ar.status} (${ms}ms)`;
      }
    }
  } catch (e) {
    aiStatus = `Error (${Date.now() - tAi}ms)`;
  }

  const appVer = (htmlText.match(/app\.js\?v=(\d+)/) || [])[1] || '?';
  const cssVer = (htmlText.match(/styles\.css\?v=(\d+)/) || [])[1] || '?';

  return {
    siteOk, siteMs, totalOnline: active.length, bdCount, globalCount,
    queueCount, feedbackCount, proReqCount, aiStatus, appVer, cssVer, active
  };
}

function formatStatusReport(s) {
  return [
    `🤖 *StitcherBot Live Inspector*`,
    ``,
    `🌐 *Site:* ${s.siteOk ? '✅ Online' : '❌ Down'} (${s.siteMs}ms)`,
    `📦 *Build:* \`app.js?v=${s.appVer}\` • \`styles.css?v=${s.cssVer}\``,
    `👥 *Online Now:* *${s.totalOnline}* (🇧🇩 BD: ${s.bdCount} | 🌍 Global: ${s.globalCount} | 🔍 Queue: ${s.queueCount})`,
    `🧠 *Stranger AI:* ${s.aiStatus.startsWith('200') ? '✅' : '⚠️'} ${s.aiStatus}`,
    `⚡ *Pro Requests:* ${s.proReqCount}`,
    `💬 *Feedback Items:* ${s.feedbackCount}`
  ].join('\n');
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'GET') {
      const s = await inspectSystem(env);
      return new Response(JSON.stringify(s, null, 2), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (request.method !== 'POST') return new Response('OK');
    const token = env.TELEGRAM_BOT_TOKEN;
    if (!token) return new Response('Missing TELEGRAM_BOT_TOKEN', { status: 500 });

    const update = await request.json().catch(() => null);
    if (!update) return new Response('OK');

    const handleUpdate = async () => {

    const cb = update.callback_query;
    if (cb) {
      const chatId = String(cb.message.chat.id);
      if (env.OWNER_CHAT_ID && chatId !== String(env.OWNER_CHAT_ID)) {
        return new Response('OK');
      }
      const data = cb.data || '';
      if (data === 'cmd_status') {
        const s = await inspectSystem(env);
        await tgCall(token, 'sendMessage', { chat_id: chatId, text: formatStatusReport(s), parse_mode: 'Markdown' });
      } else if (data.startsWith('approve_pro:')) {
        const uid = data.split(':')[1];
        const until = Date.now() + 30 * 24 * 60 * 60 * 1000;
        await fetch(`${DB_URL}/rooms/__proUsers__/${encodeURIComponent(uid)}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ until, approvedBy: 'StitcherBot', ts: Date.now() })
        });
        await fetch(`${DB_URL}/rooms/__proRequests__/${encodeURIComponent(uid)}.json`, { method: 'DELETE' });
        await tgCall(token, 'sendMessage', { chat_id: chatId, text: `✅ Pro (30 days) approved for \`${uid}\`!`, parse_mode: 'Markdown' });
      }
      await tgCall(token, 'answerCallbackQuery', { callback_query_id: cb.id });
      return new Response('OK');
    }

    const msg = update.message;
    if (!msg || !msg.text) return new Response('OK');
    const chatId = String(msg.chat.id);
    const text = msg.text.trim();

    if (env.OWNER_CHAT_ID && chatId !== String(env.OWNER_CHAT_ID)) {
      await tgCall(token, 'sendMessage', { chat_id: chatId, text: '⛔ Private CodeStitcher Ops Bot.' });
      return new Response('OK');
    }

    if (text === '/start' || text === '/help') {
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: [
          `🤖 *StitcherBot Online* (Your Chat ID: \`${chatId}\`)`,
          ``,
          `Commands:`,
          `/status — Full live site, users & AI health`,
          `/online — Device/OS & region breakdown`,
          `/ai — Test Stranger AI Worker latency`,
          `/feedback — Latest 5 user feedbacks`,
          `/pro — Pending Pro requests (1-tap approve)`,
          `/audit — Check SW cache & live HTML sync`
        ].join('\n'),
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [[{ text: '📊 Run Live /status', callback_data: 'cmd_status' }]]
        }
      });
    } else if (text === '/status') {
      const s = await inspectSystem(env);
      await tgCall(token, 'sendMessage', { chat_id: chatId, text: formatStatusReport(s), parse_mode: 'Markdown' });
    } else if (text === '/ai') {
      const s = await inspectSystem(env);
      await tgCall(token, 'sendMessage', { chat_id: chatId, text: `🧠 *Stranger AI Worker:* ${s.aiStatus}`, parse_mode: 'Markdown' });
    } else if (text === '/online') {
      const s = await inspectSystem(env);
      const lines = s.active.slice(0, 15).map((u, i) => `${i + 1}. \`${(u.uid || '').slice(0, 8)}\` • ${u.region || '?'} • ${u.os || 'Web'}`);
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `👥 *Active Users (${s.totalOnline}):*\n` + (lines.length ? lines.join('\n') : '_No active users right now_'),
        parse_mode: 'Markdown'
      });
    } else if (text === '/feedback') {
      const fb = (await fetchJson(`${DB_URL}/rooms/__feedback__.json`)) || {};
      const items = Object.values(fb).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 5);
      const out = items.length
        ? items.map((x, i) => `${i + 1}. ${String(x.text || '').slice(0, 180)}`).join('\n\n')
        : '_No feedback yet._';
      await tgCall(token, 'sendMessage', { chat_id: chatId, text: `💬 *Latest Feedback:*\n\n${out}`, parse_mode: 'Markdown' });
    } else if (text === '/pro') {
      const pr = (await fetchJson(`${DB_URL}/rooms/__proRequests__.json`)) || {};
      const entries = Object.entries(pr).slice(0, 5);
      if (!entries.length) {
        await tgCall(token, 'sendMessage', { chat_id: chatId, text: '⚡ No pending Pro requests.' });
      } else {
        for (const [uid, info] of entries) {
          await tgCall(token, 'sendMessage', {
            chat_id: chatId,
            text: `⚡ *Pro Request*\nUID: \`${uid}\`\nTrxID: \`${info.trxId || info.trx || 'N/A'}\``,
            parse_mode: 'Markdown',
            reply_markup: { inline_keyboard: [[{ text: '✅ Approve 30 Days', callback_data: `approve_pro:${uid}` }]] }
          });
        }
      }
    } else if (text === '/audit') {
      const [s, swRes] = await Promise.all([inspectSystem(env), fetch(`${SITE_URL}sw.js?t=${Date.now()}`)]);
      const swText = swRes.ok ? await swRes.text() : '';
      const swApp = (swText.match(/app\.js\?v=(\d+)/) || [])[1] || '?';
      const swCache = (swText.match(/CACHE_NAME\s*=\s*'([^']+)'/) || [])[1] || '?';
      const synced = s.appVer === swApp;
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `🔍 *Audit Report*\n• HTML \`app.js?v=${s.appVer}\`\n• SW \`app.js?v=${swApp}\` (${swCache})\n• Cache Sync: ${synced ? '✅ Matched' : '⚠️ Mismatch!'}`,
        parse_mode: 'Markdown'
      });
    }
    };

    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(handleUpdate());
    } else {
      await handleUpdate();
    }
    return new Response('OK');
  },

  async scheduled(event, env) {
    const token = env.TELEGRAM_BOT_TOKEN;
    const chatId = env.OWNER_CHAT_ID;
    if (!token || !chatId) return;
    const s = await inspectSystem(env);
    if (!s.siteOk || !s.aiStatus.startsWith('200')) {
      await tgCall(token, 'sendMessage', {
        chat_id: chatId,
        text: `🚨 *StitcherBot Watchdog Alert*\n\n${formatStatusReport(s)}`,
        parse_mode: 'Markdown'
      });
    }
  }
};
