// Free Cloudflare Worker proxy for StrangerLink CS AI (Gemini 3 Flash Preview)
// Setup:
// 1. Go to https://dash.cloudflare.com -> Workers & Pages -> Create Worker
// 2. Paste this code -> Deploy
// 3. Worker Settings -> Variables and Secrets -> Add Secret named: GEMINI_API_KEY
// 4. Copy your Worker URL (e.g. https://cs-ai.yourname.workers.dev) and paste it into CS_AI_PROXY_URL in app.js

const ALLOWED_ORIGIN = '*';
const MODEL = 'gemini-3-flash-preview';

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
      return new Response('Method Not Allowed', { status: 405 });
    }

    try {
      const payload = await request.json();
      const apiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': env.GEMINI_API_KEY
          },
          body: JSON.stringify({
            systemInstruction: payload.systemInstruction,
            contents: payload.contents,
            generationConfig: {
              temperature: 0.85,
              maxOutputTokens: 180
            }
          })
        }
      );

      const data = await apiRes.text();
      return new Response(data, {
        status: apiRes.status,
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
