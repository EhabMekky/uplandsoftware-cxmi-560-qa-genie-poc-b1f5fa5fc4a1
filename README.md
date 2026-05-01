# QA Genie

AI-powered QA automation platform — generates test scenarios, test cases, test data, and bug reports from Jira tickets using OpenAI.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | FastAPI + SQLAlchemy (async) + SQLite |
| AI | OpenAI GPT-4o-mini (Structured Outputs) |
| Frontend | React 18 + Vite + Tailwind CSS |
| Migrations | Alembic |

---

## Prerequisites

- Python 3.10+
- Node.js 18+
- A Jira Cloud account with an API token
- An OpenAI API key

---

## Setup

### 1 — Clone & create a virtual environment

```bash
git clone <repo-url>
cd cxmi-560-qa-genie-poc
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate
```

### 2 — Install Python dependencies

```bash
pip install -r requirements.txt
```

### 3 — Configure environment variables

```bash
cp .env.example .env
```

Open `.env` and fill in **all** required values:

| Variable | Description |
|----------|-------------|
| `JIRA_BASE_URL` | Your Jira Cloud base URL, e.g. `https://yourcompany.atlassian.net` |
| `JIRA_EMAIL` | Your Jira account email |
| `JIRA_API_TOKEN` | Jira API token — generate at https://id.atlassian.com/manage-profile/security/api-tokens |
| `OPENAI_API_KEY` | OpenAI API key — generate at https://platform.openai.com/api-keys |
| `JIRA_AC_FIELD_ID` | Custom field ID for Acceptance Criteria (default: `customfield_12500`) |
| `CORS_ORIGINS` | Comma-separated allowed origins (default: `http://localhost:5173`) |
| `VITE_JIRA_BASE_URL` | Jira base URL used by the frontend for "Open in Jira" links |

> **Bug-push field IDs** (`JIRA_BUG_PROJECT_ID`, etc.) are **required** — there are no defaults.
> Set all `JIRA_BUG_*` variables in your `.env` to match your Jira project's numeric IDs.
> Find them via your Jira project settings or `GET /rest/api/3/project/{key}`.

### 4 — Run database migrations

```bash
alembic upgrade head
```

> On first run this creates `qa_genie.db` and applies all schema migrations.
> Run this again whenever you pull changes that include new migrations.

### 5 — Start the backend

```bash
uvicorn app.main:app --reload
```

API is available at http://localhost:8000  
Interactive docs at http://localhost:8000/docs

### 6 — Install frontend dependencies

```bash
cd frontend
npm install
```

### 7 — Start the frontend dev server

```bash
npm run dev
```

App is available at http://localhost:5173

---

## Development

### Backend

```bash
# Run with auto-reload
uvicorn app.main:app --reload

# Create a new migration after changing a model
alembic revision --autogenerate -m "describe_change"
alembic upgrade head
```

### Frontend

```bash
cd frontend

# Dev server with hot-reload
npm run dev

# Lint
npm run lint

# Format
npm run format

# Production build
npm run build
```

---

## Project Structure

```
├── app/
│   ├── api/v1/          # FastAPI routers (jira, scenarios, test_cases, bugs, ai, …)
│   ├── core/            # Config (Settings) + DB engine + session factory
│   ├── models/          # SQLAlchemy ORM models
│   ├── schemas/         # Pydantic request/response schemas
│   ├── services/        # Jira REST API client
│   └── utils/           # ADF → plain-text / HTML parser
├── migrations/          # Alembic migration scripts
├── frontend/
│   └── src/
│       ├── components/  # React components
│       └── components/ui/ # Shared icons & UI primitives
├── .env.example         # All required environment variables with descriptions
├── requirements.txt     # Pinned Python dependencies
└── alembic.ini          # Alembic configuration
```

---

## Workflow

1. **Enter a Jira ticket ID** → the app fetches its summary, description, and acceptance criteria
2. **Generate Scenarios** → AI analyses the ticket and suggests high-level test scenarios
3. **Edit & Save Scenarios** → scenarios are stored in the local SQLite DB
4. **Generate Test Cases** → for each scenario, AI writes Positive / Negative / Edge test cases
5. **Run tests manually** → update test status (Not Run / Passed / Failed / Blocked) and record actual results
6. **Generate Test Data** → AI produces mock JSON payloads for each test case
7. **Draft Bug Report** → for Failed tests, AI pre-fills a Jira bug report (title, description, steps)
8. **Push to Jira** → the bug is created in your Jira project with one click

