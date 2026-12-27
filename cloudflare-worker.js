// Free Cloudflare Worker proxy for StrangerLink CS AI
// Multi-model automatic fallback: maximizes free quota & avoids 429/503 errors!

const ALLOWED_ORIGIN = '*';
const MODELS = [
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-flash-latest',
  'gemini-3-flash-preview',
  'gemma-4-26b-a4b-it',
  'gemma-4-31b-it'
];

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type'
        }
      });
    }

    if (request.method !== 'POST') {
      return new Response('CS AI Multi-Model Proxy Running', { status: 200 });
    }

    try {
      const reqUrl = new URL(request.url);
      const payload = await request.json();

      if (reqUrl.pathname === '/push-notify') {
        if (!env.FCM_SERVER_KEY) {
          return new Response(JSON.stringify({ ok: false, error: 'FCM_SERVER_KEY not configured' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ALLOWED_ORIGIN }
          });
        }
        const fcmRes = await fetch('https://fcm.googleapis.com/fcm/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `key=${env.FCM_SERVER_KEY}`
          },
          body: JSON.stringify({
            to: payload.token,
            notification: {
              title: payload.title || 'StrangerLink',
              body: payload.body || 'You have a new message!'
            },
            data: payload.data || {}
          })
        });
        const fcmText = await fcmRes.text();
        return new Response(fcmText, {
          status: fcmRes.status,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ALLOWED_ORIGIN }
        });
      }
      let lastResText = '';
      let lastStatus = 500;

      for (const model of MODELS) {
        const isGemma = model.startsWith('gemma');
        const reqBody = {
          contents: isGemma
            ? [
                {
                  role: 'user',
                  parts: [{ text: (payload.systemInstruction?.parts?.[0]?.text || '') + '\n\nConversation:\n' }]
                },
                ...(payload.contents || [])
              ]
            : payload.contents,
          generationConfig: {
            temperature: 0.85,
            maxOutputTokens: 1024
          }
        };

        if (!isGemma && payload.systemInstruction) {
          reqBody.systemInstruction = payload.systemInstruction;
        }
        if (model.includes('gemini-3') || model.includes('2.5')) {
          reqBody.generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }

        const apiRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': env.GEMINI_API_KEY
            },
            body: JSON.stringify(reqBody)
          }
        );

        lastStatus = apiRes.status;
        lastResText = await apiRes.text();

        // Success! Return immediately
        if (apiRes.ok) {
          return new Response(lastResText, {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': ALLOWED_ORIGIN
            }
          });
        }

        // If 429 (quota) / 503 (busy) / 404 / 400, try next model automatically
        if (apiRes.status !== 429 && apiRes.status !== 503 && apiRes.status !== 404 && apiRes.status !== 400) {
          break;
        }
      }

      return new Response(lastResText || JSON.stringify({ error: 'All models busy' }), {
        status: lastStatus,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': ALLOWED_ORIGIN
        }
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: 'Proxy error' }), {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': ALLOWED_ORIGIN
        }
      });
    }
  }
};
