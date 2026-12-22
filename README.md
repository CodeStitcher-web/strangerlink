# CodeStitcher Strangers

Minimalist, anonymous 1-on-1 random text chat platform engineered in the exact **CodeStitcher** white/black aesthetic — ready to deploy for **free** on [Render.com](https://render.com).

## Features
- **Zero Signup & Ephemeral:** No accounts, no database, and no chat history stored on the server.
- **Real-Time Matching:** Powered by **Node.js + Express + Socket.io**.
- **Region Filter:** Choose between `Only Bangladesh` and `Global`.
- **Interest Tags:** Prioritizes matching strangers with shared interests (auto-falls back after 3 seconds if no exact tag match is waiting).
- **Safety Moderation:** Automatically blocks external links, phone numbers, spam, and abusive keywords + rate limiting.
- **Quick Controls:** 2-step `Next → Sure?` skip button (`Esc` shortcut), `End`, and `Report & Block`.
- **CodeStitcher Design:** Pure `#FFFFFF` canvas, animated S-Stitch SVG logo, `#000000` pill buttons, mobile-safe `100dvh` layout.

## Free Hosting on Render.com (Recommended)
1. Create a new GitHub repository and push this `strangers-chat` folder to it.
2. Go to [render.com](https://render.com) and sign in with GitHub.
3. Click **New + → Web Service** and select your repository.
4. Render automatically detects `render.yaml` (or use):
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Plan:** `Free`
5. Click **Create Web Service**. Your live URL (e.g. `https://codestitcher-strangers.onrender.com`) will be ready in ~2 minutes!

## Run Locally
*(Requires Node.js 18+)*
```bash
npm install
npm start
```
Then open `http://localhost:3000` in two browser tabs to test matching!
