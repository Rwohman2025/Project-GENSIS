# Hub

A self-hosted engineering course hub: courses, weighted grades, deadlines pulled
from pasted or uploaded (PDF) syllabi, real file uploads, and a Claude-powered
assistant that can see — and directly edit — your courses, deadlines, and grades.

Single-user, gated by one password. SQLite + uploaded files live on one
Railway volume — no separate database service to pay for.

## Stack

- **Server**: Node/Express, SQLite (`better-sqlite3`), file uploads via `multer`
- **Client**: React + Vite, built to static files the server serves directly
- **Auth**: one shared password, signed session cookie — no user accounts
- **AI**: server calls the Anthropic API directly with your own key; the key
  never reaches the browser. The syllabus parser reads pasted text or a real
  PDF (via Claude's native document support). The Assistant tab isn't just
  Q&A — it has tools to add/edit deadlines, log grades, create grade
  categories, attach links, and add courses, so asking it to do something
  actually does it.

## Run it locally

```bash
# server
cd server
npm install
cp ../.env.example .env   # fill in APP_PASSWORD, SESSION_SECRET, ANTHROPIC_API_KEY
node index.js              # http://localhost:3000

# client (separate terminal, for hot-reload dev)
cd client
npm install
npm run dev                 # http://localhost:5173, proxies /api to :3000
```

For a production-style local run (server serving the built client, exactly
like it will on Railway):

```bash
cd client && npm install && npm run build && cd ..
cd server && npm install && node index.js
# now everything is on http://localhost:3000
```

## Deploy to Railway

You'll need a [Railway](https://railway.com) account and this project pushed
to a GitHub repo (Railway deploys from a repo, not a local folder).

1. **Push this project to GitHub.**
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin <your-repo-url>
   git push -u origin main
   ```

2. **Create the Railway project.** On [railway.com](https://railway.com),
   New Project → Deploy from GitHub repo → pick this repo. Railway will
   detect the `Dockerfile` and build from it automatically.

3. **Attach a volume.** In the service's Settings → Volumes, add a volume
   and set the mount path to `/data`. Railway auto-injects
   `RAILWAY_VOLUME_MOUNT_PATH` for you — the app already reads this, so
   there's nothing else to configure. This volume is where your SQLite
   database and every uploaded file actually live, so don't skip it —
   without it, everything resets on each redeploy.

4. **Set environment variables** (Variables tab):
   | Variable | Value |
   |---|---|
   | `APP_PASSWORD` | whatever password you want to gate the app with |
   | `SESSION_SECRET` | a long random string (see `.env.example` for how to generate one) |
   | `ANTHROPIC_API_KEY` | your key from console.anthropic.com |
   | `NODE_ENV` | `production` |

5. **Generate a public domain.** Settings → Networking → Generate Domain.
   That URL is your app.

6. **Redeploy** if you changed anything after the first deploy — Railway
   usually does this automatically on a new push to `main`.

### If you'd rather use the Railway CLI

All of the above works from `railway login`, `railway init`, `railway up`,
`railway volume add`, and `railway variables set` instead of the dashboard,
if you've got the CLI installed. That's a better fit for **Claude Code**
than for this chat — it can run those commands, watch the build logs, and
fix anything that comes up in the loop, which isn't possible from here.

## Things worth knowing

- **File size limit** is 25MB per upload (see `server/routes/files.js` —
  `limits: { fileSize: ... }` — raise it there if you need to).
- **Single instance only.** SQLite on a local volume doesn't support
  multiple server instances writing at once. Fine for one person; don't
  turn on Railway's autoscaling for this service.
- **Logout clears the cookie, but the token itself isn't revoked
  server-side** — it's a signed token, not a session stored in the
  database, so a copied cookie value would technically stay valid until
  it expires (30 days) even after you log out elsewhere. Not a real risk
  for a personal tool behind your own password, but worth knowing.
- **Back up the volume occasionally** — `railway volume files download`
  can pull the whole thing, or just download your files from the app
  itself. It's the only copy of your data.
