import httpx
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.deps import get_test_case_or_404
from app.core.config import get_settings
from app.core.database import get_db
from app.models.bug_report import BugReport
from app.schemas import BugPushPayload, BugPushResponse, BugReportCreate, BugReportResponse, BugReportUpdate

router = APIRouter()


@router.post("", response_model=BugReportResponse, status_code=201)
async def create_bug_report(
    body: BugReportCreate,
    db: AsyncSession = Depends(get_db),
) -> BugReport:
    """Save a bug report draft linked to a test case."""
    await get_test_case_or_404(body.test_case_id, db)
    row = BugReport(**body.model_dump())
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return row


@router.patch("/{bug_id}", response_model=BugReportResponse)
async def update_bug_report(
    bug_id: int,
    payload: BugReportUpdate,
    db: AsyncSession = Depends(get_db),
) -> BugReport:
    """Partially update a bug report — typically used to mark it as Pushed."""
    row = await db.get(BugReport, bug_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Bug report {bug_id} not found.")

    for field, value in payload.model_dump(exclude_none=True).items():
        setattr(row, field, value)

    await db.commit()
    await db.refresh(row)
    return row


@router.patch("/{bug_id}/push", response_model=BugPushResponse)
async def push_bug_to_jira(
    bug_id: int,
    payload: BugPushPayload | None = None,
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Apply optional field overrides, then push the bug draft to Jira."""
    row: BugReport | None = await db.get(BugReport, bug_id)
    if not row:
        raise HTTPException(status_code=404, detail=f"Bug report {bug_id} not found.")

    # Apply any in-place edits from the modal before pushing
    if payload:
        for field, value in payload.model_dump(exclude_none=True).items():
            setattr(row, field, value)

    settings = get_settings()

    jira_payload = {
        "fields": {
            "project": {"id": settings.jira_bug_project_id},
            "issuetype": {"id": settings.jira_bug_issuetype_id},
            "summary": row.title,
            "priority": {"id": "4"},
            "components": [{"id": settings.jira_bug_component_id}],
            "versions": [{"id": settings.jira_bug_fix_version_id}],
            settings.jira_bug_team_field_id: {
                "id": settings.jira_bug_team_value_id,
                "value": "QA",
            },
            settings.jira_bug_refinement_field_id: {
                "id": settings.jira_bug_refinement_value_id,
                "value": "Not refined",
            },
            "description": {
                "version": 1,
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [{"type": "text", "text": row.description or ""}],
                    }
                ],
            },
            settings.jira_bug_steps_field_id: {
                "version": 1,
                "type": "doc",
                "content": [
                    {
                        "type": "paragraph",
                        "content": [
                            {"type": "text", "text": row.steps_to_reproduce or ""}
                        ],
                    }
                ],
            },
        }
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        response = await client.post(
            f"{settings.jira_base_url}/rest/api/3/issue",
            json=jira_payload,
            auth=(settings.jira_email, settings.jira_api_token),
            headers={"Accept": "application/json", "Content-Type": "application/json"},
        )

    if response.status_code != 201:
        raise HTTPException(
            status_code=502,
            detail=f"Jira API error {response.status_code}: {response.text}",
        )

    jira_key: str = response.json()["key"]

    row.push_status = "Pushed"
    row.pushed_jira_key = jira_key
    await db.commit()
    await db.refresh(row)

    return {"status": "success", "jira_key": jira_key}
