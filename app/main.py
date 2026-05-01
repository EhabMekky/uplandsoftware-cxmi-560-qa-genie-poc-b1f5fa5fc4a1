import sys
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# ── Windows event-loop fix ────────────────────────────────────────────────────
# httpx (used by the openai SDK) does not support the Windows ProactorEventLoop.
# Force the SelectorEventLoop on Windows so async HTTP calls work inside uvicorn.
if sys.platform == "win32":
    import asyncio
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
# ─────────────────────────────────────────────────────────────────────────────

from app.api.v1.jira import router as jira_router
from app.api.v1.scenarios import router as scenarios_router
from app.api.v1.test_cases import router as test_cases_router
from app.api.v1.test_data import router as test_data_router
from app.api.v1.bugs import router as bugs_router
from app.api.v1.history import router as history_router
from app.api.v1.ai import router as ai_router, close_client
from app.core.config import get_settings
from app.core.database import create_all_tables


@asynccontextmanager
async def lifespan(app: FastAPI):
    await create_all_tables()
    yield
    close_client()


app = FastAPI(
    title="QA Genie API",
    description="AI-powered QA automation platform — backend API.",
    version="0.1.0",
    lifespan=lifespan,
)

# ── CORS ──────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(jira_router,        prefix="/api/jira",       tags=["Jira"])
app.include_router(scenarios_router,   prefix="/api/scenarios",  tags=["Scenarios"])
app.include_router(test_cases_router,  prefix="/api/test-cases", tags=["Test Cases"])
app.include_router(test_data_router,   prefix="/api/test-data",  tags=["Test Data"])
app.include_router(bugs_router,        prefix="/api/bugs",       tags=["Bugs"])
app.include_router(history_router,     prefix="/api/history",    tags=["History"])
app.include_router(ai_router,          prefix="/api/ai",         tags=["AI Generation"])


# ── Health check ──────────────────────────────────────────────────────────────
@app.get("/health", tags=["Health"])
async def health() -> dict:
    return {"status": "ok"}
