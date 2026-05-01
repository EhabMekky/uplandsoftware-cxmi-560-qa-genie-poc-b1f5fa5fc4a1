import base64
import json as _json

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.models.jira_ticket_cache import JiraTicketCache
from app.schemas import JiraTicketCacheUpsert, JiraTicketResponse
from app.services.jira_service import fetch_ticket, build_media_map
from app.utils.adf_parser import parse_adf_field, parse_adf_field_html, extract_media_uuids

router = APIRouter()


@router.get(
    "/ticket/{ticket_id}",
    response_model=JiraTicketResponse,
    summary="Fetch a Jira ticket",
    description=(
        "Fetches a Jira issue by ID and returns a clean JSON object with "
        "summary, description (plain text + HTML), and acceptance criteria."
    ),
)
async def get_jira_ticket(ticket_id: str) -> JiraTicketResponse:
    raw = await fetch_ticket(ticket_id)
    fields: dict = raw.get("fields", {})
    ac_field_id = get_settings().jira_ac_field_id

    summary: str = fields.get("summary", "")
    desc_adf = fields.get("description")
    description: str = parse_adf_field(desc_adf)

    attachments: list[dict] = fields.get("attachment") or []
    media_uuids = extract_media_uuids(desc_adf) if isinstance(desc_adf, dict) else []
    media_map = build_media_map(media_uuids, attachments)

    description_html: str = parse_adf_field_html(desc_adf, media_map)
    acceptance_criteria: str = parse_adf_field(fields.get(ac_field_id))

    return JiraTicketResponse(
        ticket_id=ticket_id,
        summary=summary,
        description=description,
        description_html=description_html,
        acceptance_criteria=acceptance_criteria,
        attachment_ids=list(media_map.values()),
    )


@router.get(
    "/attachment/{attachment_id}",
    summary="Proxy a Jira attachment (image) with auth",
)
async def proxy_attachment(attachment_id: str):
    """
    Streams a Jira attachment back to the browser using a single HTTP connection.
    Raises immediately on a non-2xx status before yielding any bytes.
    """
    settings = get_settings()
    credentials = f"{settings.jira_email}:{settings.jira_api_token}"
    encoded = base64.b64encode(credentials.encode()).decode()
    headers = {"Authorization": f"Basic {encoded}", "Accept": "*/*"}
    url = f"{settings.jira_base_url}/rest/api/3/attachment/content/{attachment_id}"

    async def _stream():
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
            async with client.stream("GET", url, headers=headers) as response:
                if not response.is_success:
                    raise HTTPException(
                        status_code=response.status_code,
                        detail=f"Could not fetch attachment '{attachment_id}' from Jira.",
                    )
                async for chunk in response.aiter_bytes(chunk_size=65536):
                    yield chunk

    # Peek at headers by initiating the stream before yielding to get content-type
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as probe:
        head = await probe.head(url, headers=headers)
    if not head.is_success:
        raise HTTPException(
            status_code=head.status_code,
            detail=f"Could not fetch attachment '{attachment_id}' from Jira.",
        )
    content_type = head.headers.get("content-type", "image/png").split(";")[0].strip()
    return StreamingResponse(_stream(), media_type=content_type)


@router.post("/cache", status_code=204, summary="Cache a Jira ticket locally")
async def cache_ticket(
    body: JiraTicketCacheUpsert,
    db: AsyncSession = Depends(get_db),
) -> None:
    """Upsert full Jira ticket data into the local cache table."""
    existing = await db.get(JiraTicketCache, body.jira_ticket_id.upper())
    data = dict(
        summary=body.summary,
        description=body.description,
        description_html=body.description_html,
        acceptance_criteria=body.acceptance_criteria,
        attachment_ids=_json.dumps(body.attachment_ids),
    )
    if existing:
        for k, v in data.items():
            setattr(existing, k, v)
    else:
        db.add(JiraTicketCache(jira_ticket_id=body.jira_ticket_id.upper(), **data))
    await db.commit()


@router.get(
    "/cache/{ticket_id}",
    response_model=JiraTicketResponse,
    summary="Get cached Jira ticket (no Jira API call)",
)
async def get_cached_ticket(
    ticket_id: str,
    db: AsyncSession = Depends(get_db),
) -> JiraTicketResponse:
    """Return locally cached ticket data. Returns 404 if not cached yet."""
    row = await db.get(JiraTicketCache, ticket_id.upper())
    if not row:
        raise HTTPException(
            status_code=404,
            detail=f"Ticket '{ticket_id}' is not in the local cache.",
        )
    return JiraTicketResponse(
        ticket_id=row.jira_ticket_id,
        summary=row.summary,
        description=row.description,
        description_html=row.description_html,
        acceptance_criteria=row.acceptance_criteria,
        attachment_ids=_json.loads(row.attachment_ids),
    )
