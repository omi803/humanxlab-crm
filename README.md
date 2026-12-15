# Human x Lab: Client Relationship and Project Management System (MVP)

A role-based web application for managing the full client journey: enquiries, quotations, project delivery, follow-ups and post-project support. Built for the ICT302 capstone (Project Brief 6) using the client's preferred stack: **Python (FastAPI) backend, Next.js frontend, MySQL database**.

## What it does

| Area (brief ref) | Features |
|---|---|
| User management (P6-FR-01) | Admin creates accounts and roles, approves or denies account requests, disables or removes people and resets passwords. People change their own password and profile. Changes by other roles go through admin approval. The last active admin is protected. |
| Clients (FR-02) | Organisation, contact details, services, notes, account owner. Client profile page with full interaction history (meetings, communications, enquiries, quotations, support). |
| Enquiries (FR-03) | Pipeline board and table through New Enquiry, Consultation, Quotation, Negotiation, Won and Lost, with responsible staff and estimated value. |
| Quotations (FR-04) | Auto-numbered references (Q-2026-001), proposed services, estimated cost, approval status, validity date, attached quotation document. |
| Projects (FR-05) | Requirements, milestones with due dates (ticking them updates progress), status, progress, start and expected completion dates. |
| Follow-ups (FR-06) | Meetings, calls, emails, follow-ups and notes with deadlines, assignee and overdue highlighting. |
| Support (FR-07) | Post-project support requests with priority, resolution status and resolution notes. |
| Dashboard (FR-08) | Active clients, new enquiries, pending quotations, ongoing projects, upcoming follow-ups, overdue activities, pipeline chart, project delivery and "my open work". |
| Search and reports (FR-09) | Global search, activity report by team member with date range, quotation summary, CSV export (opens in Excel) of every record type. |
| Responsive (NFR-01) | Works on desktop, tablet and phone; green and white Human x Lab theme with dark mode. |

## Roles, accounts and approvals (internal, admin-run)

- **Accounts:** the administrator adds people with a starting password and a role. People can also use **Request an account** on the sign-in page; the request waits until the administrator approves it (choosing the role) or denies it. People sign in with the password they were given and can change it any time from **My profile**.
- **Admin-only controls:** adding, removing, disabling people, giving roles and resetting passwords appear only when the administrator is signed in (**Users and roles** page).
- **Approvals:** when a non-admin creates, changes or deletes a record, it becomes a request on the **Approvals** page instead of changing the data straight away. The request shows exactly what will change.
  - Everyday requests can be approved by the administrator, or by roles the administrator allows (Manager by default).
  - Important requests can only be decided by the administrator: any delete, a quotation being accepted or rejected, and anything a manager asks for.
  - The administrator's own changes apply immediately.
- **Access settings** (administrator only): switch approvals on or off, choose which roles approve everyday changes, and temporarily let a role (for example Manager) approve or deny account requests. Delegates cannot give the Administrator or Manager role.

| Role | Can do |
|---|---|
| **Administrator** | Everything. Creates, disables and removes accounts, sets roles, resets passwords, and can change or delete any record. |
| **Manager** | Creates, edits and deletes all business records. Runs reports and exports. Cannot manage accounts. |
| **Sales** | Creates and edits any client, enquiry, quotation and follow-up. |
| **Project lead** | Creates and edits any project, follow-up and support request. |
| **Support** | Creates and edits any support request and follow-up. |
| **Finance** | Creates and edits any quotation, and exports reports. |
| **Staff** | Creates records, and edits the ones they created or are assigned to. |
| **Viewer** | Read-only access to everything. |

Only the administrator and managers can delete. Outside their own area, specialist roles work like Staff. Rules live in `backend/app/permissions.py` (enforced by the API) and are mirrored in `frontend/src/lib/permissions.ts` (hides buttons a role cannot use). Set `ALLOW_SIGNUP=false` to hide account requests completely.

## Sign-in accounts (sample data)

| Role | Email | Password |
|---|---|---|
| Administrator | admin@humanxlab.fahad | Admin@12345 |
| Manager | manager@humanxlab.demo | Manager@12345 |
| Sales | sales@humanxlab.demo | Sales@12345 |
| Project lead | projects@humanxlab.demo | Projects@12345 |
| Support | support@humanxlab.demo | Support@12345 |
| Finance | finance@humanxlab.demo | Finance@12345 |
| Staff | staff@humanxlab.demo | Staff@12345 |
| Viewer | viewer@humanxlab.demo | Viewer@12345 |

Change or disable these before using real data. Every password must have **at least 8 characters, a capital letter, a small letter, a number and a special character such as @**.

## Sign-in screen help (demo list, show password, forgot password)

- **Sign-in details for each role** are listed under the sign-in form. Tap one to fill the form. When that person changes their password (or the admin sets a new one), their entry disappears from the list for good.
- **Show password**: every password box has a Show/Hide button.
- **Locked after 5 wrong passwords**: the account stays locked until the admin presses Unlock (or sets a new password) in Approvals, under "Locked accounts and password help".
- **Forgot password**: in the full website version, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` and `APP_URL`, and the user gets an email with a reset link that works once, for 30 minutes. Without email settings (and in the claude.ai demo, which cannot send email), the request goes to the admin, who sets a new password for them.

## Easiest way to open it on your laptop (Python only, no Docker)

1. Install Python 3.11 or newer from https://www.python.org/downloads/ (on Windows, tick "Add Python to PATH").
2. Download this repository (Code, Download ZIP) and unzip it.
3. Windows: double-click `start-windows.bat`. Mac/Linux: run `./start-mac.sh`.
4. Your browser opens http://localhost:8000. Sign in as admin@humanxlab.fahad / Admin@12345.

The first run takes a minute or two to set up. Data is saved in `backend/humanxlab.db` (SQLite). The ready-built website is in `backend/web`; rebuild it with `NEXT_OUTPUT=export npx next build` in `frontend/` and copy `out/` there after changing the frontend.

## Run it locally

**Option A, Docker (MySQL + API + web):**
```bash
docker compose up --build
# web: http://localhost:3000   API docs: http://localhost:8000/docs
```

**Option B, without Docker:**
```bash
# backend (uses SQLite by default; set DATABASE_URL for MySQL)
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
export DATABASE_URL="mysql+pymysql://hx:hxpass@localhost:3306/humanxlab"   # optional
python seed.py            # creates tables and demo data (--reset to start over)
uvicorn app.main:app --reload --port 8000

# frontend (new terminal)
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000 npm run dev     # http://localhost:3000
```

Tests: `cd backend && python -m pytest` (11 API tests: sign-in, admin-created accounts, account requests and delegation, the approval flow, specialist roles, role rules, quotation numbering and stage validation, last-admin protection, weak-password rejection, account lockout and admin unlock, demo list and forgot-password reset). They pass on SQLite and MySQL/MariaDB.

## Put it online (one website, internal use)

The client asked for an internal tool, so the website is reachable by URL but everything behind the sign-in page needs an approved account.

The root `Dockerfile` builds **one container** with the Next.js pages and the Python API together, so there is only one address to share. Easiest free route:

1. Push this folder to a GitHub repository.
2. Sign in to [render.com](https://render.com) with GitHub, choose **New > Blueprint**, and pick the repository. `render.yaml` sets everything up (free web service, random `SECRET_KEY`).
3. For data that is kept permanently, create a free MySQL database (for example on Aiven or Railway) and paste its address into `DATABASE_URL` as `mysql+pymysql://USER:PASS@HOST:PORT/DBNAME`. Without it the app uses SQLite, which a free Render service wipes when it restarts.
4. Open the URL Render gives you, sign in as the admin and change the demo passwords.

Any other Linux host with Docker works the same way: `docker build -t humanxlab . && docker run -p 8000:8000 -e DATABASE_URL=... -e SECRET_KEY=... humanxlab`.

## Tools used, one line each

| Part | Tool and code |
|---|---|
| Frontend (screens) | Next.js 15 with React 19 and TypeScript, styled with plain CSS in the green and white theme. |
| Backend (API) | Python 3 with FastAPI, which also creates the API documentation page at `/docs`. |
| Database | MySQL 8, accessed from Python through SQLAlchemy and PyMySQL (SQLite for quick local testing). |
| Sign-in and roles | JWT tokens (PyJWT) and a permission table in `permissions.py` for 8 roles. |
| Approval workflow | A `change_requests` table: other roles' changes are stored as requests and applied only when an approver says yes. |
| Password security | PBKDF2-SHA256 hashing with 310,000 rounds, strong-password rule, account locked after 5 wrong tries until the admin unlocks it, auto sign-out after 30 idle minutes. |
| Data checks | Pydantic validates every form field before it reaches the database. |
| Reports and export | Totals computed in the browser, exported as CSV files that open in Excel. |
| File attachments | FastAPI file upload, stored on the server with random file names. |
| Testing | pytest for the API (10 tests) and Playwright browser tests for the screens. |
| Deployment | Docker (one container), Docker Compose for local MySQL, Render Blueprint for the free online host. |
| Hosted demo | The same React screens built with esbuild into one page on claude.ai, using its shared database. |

## Project layout

```
backend/            FastAPI app
  app/models.py       SQLAlchemy tables (users, clients, enquiries, quotations, projects, activities, tickets)
  app/permissions.py  role rules
  app/routes_auth.py  sign-in, sign-up, profile, password, user management
  app/routes_records.py  CRUD + CSV export + file upload for every record type
  seed.py, sample.json   demo data;  tests/  API tests
frontend/           Next.js (React, TypeScript)
  app/                Next.js entry (talks to the Python API)
  src/components/     all screens (App.tsx) and form/column config
  src/lib/            API client, permissions, types
  artifact/           build of the same UI as a single page for the hosted claude.ai demo
docker-compose.yml  MySQL + API + web
```

API documentation is generated automatically at `/docs` (Swagger) and `/redoc`.

## Security notes and known limits (prototype)

- Passwords are hashed with PBKDF2-SHA256 (310,000 rounds) and must be strong. Five wrong passwords lock an account until the administrator unlocks it (Approvals, then Locked accounts and password help). Sessions use signed JWTs that expire after 8 hours, and the screen signs out after 30 minutes of no activity.
- Account requests stay locked until approved, and every change by a non-admin is reviewed before it touches the data. The API also sends basic security headers.
- Uploaded quotation files are served from `/files/` with random names; put them behind authentication before using real client documents.
- The hosted claude.ai demo version stores data in the artifact's shared database and checks roles in the browser. It is for demonstration with sample data only; use the Python API version for real data.
- Not yet built: email or calendar integration, import of existing records, audit log, password reset by email. These are listed as "to confirm with the client" in the brief.
