"""
Jira service — all communication with the Jira REST API v3.
"""

import base64
from typing import Any

import httpx
from fastapi import HTTPException

from app.core.config import get_settings


def _build_auth_header() -> str:
    """Encode JIRA_EMAIL:JIRA_API_TOKEN as a Basic Auth header value.

    get_settings() is @lru_cache'd so this is effectively free after first call.
    """
    settings = get_settings()
    credentials = f"{settings.jira_email}:{settings.jira_api_token}"
    return "Basic " + base64.b64encode(credentials.encode()).decode()


async def fetch_ticket(ticket_id: str) -> dict[str, Any]:
    """
    Fetch a single Jira issue from the REST API v3.

    Only requests the fields we actually need so the response payload is small.
    Raises HTTPException with a meaningful message on any non-2xx response.
    """
    settings = get_settings()

    # Request only the fields we care about (summary, description, AC custom field, attachments)
    fields = f"summary,description,{settings.jira_ac_field_id},attachment"
    url = f"{settings.jira_base_url}/rest/api/3/issue/{ticket_id}"
    headers = {
        "Authorization": _build_auth_header(),
        "Accept": "application/json",
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        response = await client.get(url, headers=headers, params={"fields": fields})

    # ── Error handling ────────────────────────────────────────────────────────
    if response.status_code == 401:
        raise HTTPException(
            status_code=401,
            detail="Jira authentication failed. Check JIRA_EMAIL and JIRA_API_TOKEN in .env.",
        )
    if response.status_code == 403:
        raise HTTPException(
            status_code=403,
            detail=f"Permission denied accessing Jira ticket '{ticket_id}'.",
        )
    if response.status_code == 404:
        raise HTTPException(
            status_code=404,
            detail=f"Jira ticket '{ticket_id}' not found.",
        )
    if response.status_code >= 500:
        raise HTTPException(
            status_code=502,
            detail=f"Jira returned a server error ({response.status_code}). Try again later.",
        )
    if not response.is_success:
        raise HTTPException(
            status_code=response.status_code,
            detail=f"Unexpected response from Jira: {response.text[:200]}",
        )

    return response.json()


def build_media_map(media_uuids: list[str], attachments: list[dict]) -> dict[str, str]:
    """
    Match ADF media UUIDs to Jira attachment numeric IDs by position.

    Jira stores the Atlassian Media UUID in the ADF description but the
    attachment content endpoint only accepts the numeric attachment ID.
    Positional matching works because images are embedded into the ADF in
    the same order they appear in fields.attachment (sorted by creation date).
    """
    image_attachments = sorted(
        [a for a in attachments if (a.get("mimeType") or "").startswith("image/")],
        key=lambda a: a.get("created", ""),
    )
    return {
        uuid: str(att["id"])
        for uuid, att in zip(media_uuids, image_attachments)
    }


async def fetch_attachment_as_base64(attachment_id: str) -> tuple[str, str]:
    """
    Fetch a Jira attachment and return (base64_string, mime_type).

    Uses the same Basic Auth proxy logic as the /api/jira/attachment endpoint
    so this can be called server-side for passing images to OpenAI Vision.
    """
    settings = get_settings()
    url = f"{settings.jira_base_url}/rest/api/3/attachment/content/{attachment_id}"
    headers = {
        "Authorization": _build_auth_header(),
        "Accept": "*/*",
    }

    async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
        response = await client.get(url, headers=headers)

    if not response.is_success:
        raise HTTPException(
            status_code=response.status_code,
            detail=f"Could not fetch attachment '{attachment_id}' from Jira.",
        )

    mime_type = response.headers.get("content-type", "image/png").split(";")[0].strip()
    b64 = base64.b64encode(response.content).decode()
    return b64, mime_type

