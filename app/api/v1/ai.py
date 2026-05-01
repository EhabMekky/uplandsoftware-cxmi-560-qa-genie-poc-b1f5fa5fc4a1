"""AI generation endpoints — Story 2.

Three POST endpoints that call OpenAI with Structured Outputs to produce:
  • Scenarios        → POST /api/ai/generate-scenarios
  • Test Cases       → POST /api/ai/generate-test-cases
  • Test Data        → POST /api/ai/generate-test-data

NOTE: We use the *synchronous* OpenAI client wrapped in asyncio.to_thread.
      This avoids the Windows ProactorEventLoop / httpx incompatibility that
      causes "Connection error" when using AsyncOpenAI inside uvicorn on Windows.
"""

import asyncio
import logging
import ssl
import threading

import httpx
import openai
import truststore
from fastapi import APIRouter, HTTPException
from openai import OpenAI

from app.core.config import get_settings
from app.schemas import (
    GenerateScenariosRequest,
    GenerateTestCasesRequest,
    GenerateTestDataRequest,
    GeneratedTestData,
    ScenarioList,
    TestCaseList,
)
from app.services.jira_service import fetch_attachment_as_base64

logger = logging.getLogger(__name__)
router = APIRouter()

_MODEL = "gpt-4o-mini"

# Module-level singleton — initialised once, protected by a lock.
# truststore injects the Windows native certificate store into Python's ssl so
# corporate TLS inspection proxies (Zscaler, Netskope, etc.) are trusted.
_openai_client: OpenAI | None = None
_client_lock = threading.Lock()


def _client() -> OpenAI:
    global _openai_client
    if _openai_client is None:
        with _client_lock:
            if _openai_client is None:
                ctx = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
                http_client = httpx.Client(verify=ctx)
                _openai_client = OpenAI(
                    api_key=get_settings().openai_api_key,
                    http_client=http_client,
                )
    assert _openai_client is not None
    return _openai_client


def close_client() -> None:
    """Close the OpenAI httpx client and release the connection pool.
    Called from the FastAPI lifespan shutdown hook.
    """
    global _openai_client
    if _openai_client is not None:
        _openai_client.close()
        _openai_client = None


# ── A: Generate Scenarios ─────────────────────────────────────────────────────

@router.post("/generate-scenarios", response_model=ScenarioList)
async def generate_scenarios(body: GenerateScenariosRequest) -> ScenarioList:
    """
    Analyse a Jira ticket and return 3-5 high-level testing scenarios.
    If attachment_ids are provided the images are fetched from Jira and
    passed to the model as vision content blocks (GPT-4o-mini supports vision).
    """
    system_prompt = (
        "You are a ruthless, pragmatic QA Lead. Analyze the Jira ticket and identify ONLY the most critical, high-value testing scenarios. "
        "Focus strictly on core business logic, critical user paths, integration points, and high-risk failures. "
        "DO NOT generate useless, trivial, or low-risk scenarios (e.g., ignore basic UI styling or typos unless the ticket is explicitly about that). "
        "Be direct and to the point. Provide concise scenario titles and one-sentence descriptions."
    )

    # ── Fetch images from Jira (up to 5 to stay within token budget) ──────────
    MAX_IMAGES = 5
    image_blocks: list[dict] = []
    for att_id in body.attachment_ids[:MAX_IMAGES]:
        try:
            b64, mime = await fetch_attachment_as_base64(att_id)
            image_blocks.append({
                "type": "image_url",
                "image_url": {
                    "url": f"data:{mime};base64,{b64}",
                    "detail": "auto",
                },
            })
        except Exception as exc:
            # Skip any image that fails to load — don't abort the whole request
            logger.warning("Skipping attachment %s: %s", att_id, exc)

    # ── Build user message content ────────────────────────────────────────────
    text_block = {
        "type": "text",
        "text": (
            f"Jira Summary: {body.jira_summary}\n\n"
            f"Jira Description:\n{body.jira_description}"
        ),
    }
    # Images first so the model sees the visuals before reading the text
    user_content: list[dict] | str = image_blocks + [text_block] if image_blocks else text_block["text"]

    def _call() -> ScenarioList:
        response = _client().beta.chat.completions.parse(
            model=_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
            ],
            response_format=ScenarioList,
        )
        result = response.choices[0].message.parsed
        if result is None:
            raise ValueError("OpenAI returned an empty structured output.")
        return result

    try:
        return await asyncio.to_thread(_call)
    except openai.APIError as exc:
        raise HTTPException(status_code=500, detail=f"OpenAI API error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Unexpected error: {exc}") from exc


# ── B: Generate Test Cases ────────────────────────────────────────────────────

@router.post("/generate-test-cases", response_model=TestCaseList)
async def generate_test_cases(body: GenerateTestCasesRequest) -> TestCaseList:
    """
    Generate detailed test cases (Positive, Negative, Edge) for the given scenario.
    """
    scenario_desc_block = (
        f"\nScenario Description: {body.scenario_description}" if body.scenario_description.strip() else ""
    )
    system_prompt = (
        "You are a strict, efficient QA Automation Engineer. "
        "Your ONLY job is to generate test cases that DIRECTLY and EXCLUSIVELY test the specific scenario provided below. "
        "STRICTLY FORBIDDEN: do NOT generate test cases for any other aspect of the Jira ticket that is not part of this scenario. "
        "Every single test case you write must map back to the scenario title and description — if it doesn't, discard it. "
        "Include only the critical Positive, Negative, and Edge cases necessary to validate THIS scenario. "
        "Test steps must be brief, numbered, and actionable. Expected results must be exact and strictly verifiable."
    )
    user_message = (
        f"SCENARIO TO TEST\n"
        f"Title: {body.scenario_title}{scenario_desc_block}\n\n"
        f"JIRA TICKET CONTEXT (for background only — do NOT generate test cases for items outside the scenario above):\n"
        f"{body.jira_context}"
    )

    def _call() -> TestCaseList:
        response = _client().beta.chat.completions.parse(
            model=_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            response_format=TestCaseList,
        )
        result = response.choices[0].message.parsed
        if result is None:
            raise ValueError("OpenAI returned an empty structured output.")
        return result

    try:
        return await asyncio.to_thread(_call)
    except openai.APIError as exc:
        raise HTTPException(status_code=500, detail=f"OpenAI API error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Unexpected error: {exc}") from exc


# ── C: Generate Test Data ─────────────────────────────────────────────────────

@router.post("/generate-test-data", response_model=GeneratedTestData)
async def generate_test_data(body: GenerateTestDataRequest) -> GeneratedTestData:
    """
    Generate the mock JSON payload / boundary values needed to execute a test case.
    """
    system_prompt = (
        "You are a QA Data Engineer. Look at the provided test case. "
        "Generate the exact mock JSON payload or data boundary values required to execute "
        "this test successfully. Return the data as a raw JSON string inside the payload field."
    )
    user_message = (
        f"Test Case Title: {body.test_case_title}\n\n"
        f"Steps:\n{body.steps}\n\n"
        f"Expected Result:\n{body.expected_result}"
    )

    def _call() -> GeneratedTestData:
        response = _client().beta.chat.completions.parse(
            model=_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            response_format=GeneratedTestData,
        )
        result = response.choices[0].message.parsed
        if result is None:
            raise ValueError("OpenAI returned an empty structured output.")
        return result

    try:
        return await asyncio.to_thread(_call)
    except openai.APIError as exc:
        raise HTTPException(status_code=500, detail=f"OpenAI API error: {exc}") from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Unexpected error: {exc}") from exc

