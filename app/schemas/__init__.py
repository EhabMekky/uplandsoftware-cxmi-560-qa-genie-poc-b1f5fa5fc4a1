from typing import Literal

from pydantic import BaseModel, ConfigDict


# â”€â”€ Jira â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class JiraTicketResponse(BaseModel):
    ticket_id: str
    summary: str
    description: str
    description_html: str
    acceptance_criteria: str
    attachment_ids: list[str] = []


# â”€â”€ Scenario â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class ScenarioCreate(BaseModel):
    jira_ticket_id: str
    title: str
    description: str | None = None


class ScenarioResponse(ScenarioCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class ScenarioUpdate(BaseModel):
    title: str | None = None
    description: str | None = None


# â”€â”€ Test Case â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

TestCaseType = Literal["Positive", "Negative", "Edge"]
TestCaseStatus = Literal["Not Run", "Passed", "Failed", "Blocked"]

class TestCaseCreate(BaseModel):
    scenario_id: int
    title: str
    type: TestCaseType
    steps: str | None = None
    expected_result: str | None = None
    actual_result: str | None = None
    status: TestCaseStatus = "Not Run"


class TestCaseUpdate(BaseModel):
    title: str | None = None
    type: TestCaseType | None = None
    steps: str | None = None
    expected_result: str | None = None
    actual_result: str | None = None
    status: TestCaseStatus | None = None


class TestCaseResponse(TestCaseCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


# â”€â”€ Test Data â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class TestDataCreate(BaseModel):
    test_case_id: int
    dataset_name: str
    payload: str | None = None       # JSON string


class TestDataResponse(TestDataCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


# â”€â”€ Bug Report â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

BugPushStatus = Literal["Draft", "Pushed"]

class BugReportCreate(BaseModel):
    test_case_id: int
    jira_ticket_id: str
    title: str
    description: str | None = None
    steps_to_reproduce: str | None = None
    push_status: BugPushStatus = "Draft"
    pushed_jira_key: str | None = None


class BugReportUpdate(BaseModel):
    push_status: BugPushStatus | None = None
    title: str | None = None
    description: str | None = None
    steps_to_reproduce: str | None = None


class BugReportResponse(BugReportCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class BugPushPayload(BaseModel):
    """Optional field overrides applied to the DB record before pushing to Jira."""
    title: str | None = None
    description: str | None = None
    steps_to_reproduce: str | None = None


class BugPushResponse(BaseModel):
    status: str          # "success"
    jira_key: str        # e.g. "AMF-35384"


# â”€â”€ History â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class RecentTicketResponse(BaseModel):
    jira_ticket_id: str
    title: str
    model_config = ConfigDict(from_attributes=True)


# â”€â”€ AI Generation â€” request bodies â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class GenerateScenariosRequest(BaseModel):
    jira_summary: str
    jira_description: str
    attachment_ids: list[str] = []


class GenerateTestCasesRequest(BaseModel):
    scenario_title: str
    scenario_description: str = ""
    jira_context: str


class GenerateTestDataRequest(BaseModel):
    test_case_title: str
    steps: str
    expected_result: str


# â”€â”€ AI Generation â€” OpenAI output schemas (Structured Outputs) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

class GeneratedScenario(BaseModel):
    title: str
    description: str


class ScenarioList(BaseModel):
    scenarios: list[GeneratedScenario]


class GeneratedTestCase(BaseModel):
    title: str
    type: TestCaseType
    steps: str
    expected_result: str


class TestCaseList(BaseModel):
    test_cases: list[GeneratedTestCase]


class GeneratedTestData(BaseModel):
    dataset_name: str
    payload: str   # stringified JSON object


class JiraTicketCacheUpsert(BaseModel):
    """Sent by the frontend when saving scenarios to persist the ticket locally."""
    jira_ticket_id: str
    summary: str
    description: str = ""
    description_html: str = ""
    acceptance_criteria: str = ""
    attachment_ids: list[str] = []

