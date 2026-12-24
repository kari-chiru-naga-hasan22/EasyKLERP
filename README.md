# EasyKLERP

A stateless, desktop-first academic workspace and FastAPI proxy for KL University's ERP (`newerp.kluniversity.in`), designed for single-repo deployment on **Vercel**.

## Features
- **Smart Attendance Register**: Exact KL University `100 / 100 / 50 / 25` (L/T/P/S) weighted formula with ceiling rounding, **3-Way TCBR Toggle** (`Official Portal`, `All TCBR Included`, `Raw`), Bunk & Recovery calculator (≥85% & ≥75%), and an interactive what-if simulator.
- **Auto-Detected Term**: Reads your Admission Date from Profile, calculates your Academic Year, Semester, and Study Year, and pre-fills the global term dropdowns automatically.
- **Stateless Auth + `ddddocr` Auto-Relogin**: Encrypted `HttpOnly` session cookies (zero database) with opt-in silent captcha re-login via Pillow white-canvas compositing + `ddddocr`.
- **Courses (Handouts & Internals)**: Per-subject summed internal scores, component breakdowns, and inline syllabus handout viewer.
- **Exam Section**: End Exam Results, Exam Seating Room, In-Sem Answer Scripts, and Take an Exam.
- **Fee Payments & Global Price Catalog**: My Payments, My SEM Fee Structure, and a concurrent scraper across all `PAY - *` dropdowns (Condonation Fine, Revaluation, Coursera Fee, Certificates, etc.).
- **Full 13-Tab Student Profile**, **Timetable** (Today's Live Timeline + Weekly Grid), **My CGPA + What-If Simulator**, **Counselling Diary**, and **Hallticket**.
- **Demo Mode**: Launch immediately from the login screen with realistic KL University sample data.

## Local Development

### 1. Backend (FastAPI)
```bash
python -m venv .venv
# Windows: .venv\Scripts\activate | macOS/Linux: source .venv/bin/activate
pip install -r api/requirements.txt
uvicorn api.index:app --reload --port 8000
```

### 2. Frontend (Vite + React)
```bash
npm install
npm run dev
```
Open `http://localhost:5173`. Click **Launch Demo Mode** to explore immediately or sign in with your KLERP credentials.

### 3. Tests
```bash
python -m pytest tests/ -v
npm test
npm run build
```

## Staying signed in

"Keep me signed in on this device" keeps the sign-in encrypted in the browser, so the app opens signed in after the browser was closed. Without it, everything is forgotten when the browser closes. This needs a fixed `EASYKLERP_SECRET_KEY`: if the key is missing or changes, every student has to sign in again.

## Telegram alerts (optional)

Around 8:30 PM the bot sends connected students the classes of the next class day and which ones they can miss. The "Telegram alerts" button appears once the server is set up:

1. Create a bot with [@BotFather](https://t.me/BotFather) and a free [Upstash Redis](https://upstash.com) database.
2. Set these variables in Vercel, then deploy (see `.env.example`):
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` from BotFather
   - `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_KEY_PEPPER` and `CRON_SECRET`: three different long random values
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`
   - `APP_BASE_URL`: the address of the website
3. Run `python scripts/setup_telegram.py` once with the same variables to connect the bot to the website.

The bot stores attendance and timetable only. ERP passwords are never sent to Telegram or stored in the database. "Disconnect" deletes a student's data.

## Deploying to Vercel
1. Push this repo to GitHub and import into Vercel.
2. Add environment variable `EASYKLERP_SECRET_KEY` (generate using `Fernet.generate_key()`).
3. Deploy — Vercel automatically builds the Vite frontend and mounts `/api/*` via `api/index.py`.
