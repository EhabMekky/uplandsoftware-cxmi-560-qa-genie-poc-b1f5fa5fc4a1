from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # ── Jira credentials ────────────────────────────────────────────────────────
    jira_base_url: str
    jira_email: str
    jira_api_token: str
    # Custom field ID for Acceptance Criteria — override in .env if different
    jira_ac_field_id: str = "customfield_12500"

    # ── Jira bug-push field IDs — REQUIRED: these are org-specific, set in .env ─
    jira_bug_project_id: str
    jira_bug_issuetype_id: str
    jira_bug_component_id: str
    jira_bug_fix_version_id: str
    jira_bug_team_field_id: str
    jira_bug_team_value_id: str
    jira_bug_refinement_field_id: str
    jira_bug_refinement_value_id: str
    jira_bug_steps_field_id: str

    # ── Database ───────────────────────────────────────────────────────────────
    database_url: str = "sqlite+aiosqlite:///./qa_genie.db"

    # ── OpenAI ─────────────────────────────────────────────────────────────────
    openai_api_key: str

    # ── CORS ──────────────────────────────────────────────────────────────────
    # Comma-separated list of allowed origins, e.g. "http://localhost:5173"
    cors_origins: str = "http://localhost:5173"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    def get_cors_origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
