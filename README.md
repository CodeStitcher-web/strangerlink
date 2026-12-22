# CodeStitcher Strangers

Minimalist, anonymous 1-on-1 random text chat platform in the exact **CodeStitcher** white/black aesthetic — hosted **100% free with NO credit card** via **GitHub Pages + Firebase Realtime Database** (`asia-southeast1` Singapore).

## Live Architecture
- **Frontend:** Pure HTML/CSS/JS served from GitHub Pages (never sleeps, zero cold starts)
- **Realtime Backend:** Firebase Realtime Database (`codestitcher-strangers-default-rtdb.asia-southeast1.firebasedatabase.app`)
- **Features:**
  - Zero signup & anonymous ephemeral sessions
  - Atomic queue matchmaking via Firebase transactions (no double-matching)
  - `Only Bangladesh` & `Global` region filter + optional interest tags
  - Live online user counter & typing indicator
  - Client-side moderation (blocks links, phone numbers, spam/abuse)
  - 2-step `Next → Sure?` skip (`Esc` shortcut), `End`, and `Report & Block`
  - Auto-deletes rooms when chat ends

## Deploy on GitHub Pages
1. Open **Repository → Settings → Pages**.
2. Under **Build and deployment**, select:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)`
3. Click **Save**.
4. Live in ~30 seconds at: `https://mustafijratul.github.io/codestitcher-strangers/`

## Firebase Rules (Never Expire)
In Firebase Console → **Realtime Database → Rules**, paste the contents of `database.rules.json` and click **Publish**.
