# app/models/__init__.py  — import all models so Base.metadata is fully populated
from app.models.scenario import TestScenario      # noqa: F401
from app.models.test_case import TestCase         # noqa: F401
from app.models.test_data import TestData         # noqa: F401
from app.models.bug_report import BugReport       # noqa: F401
from app.models.jira_ticket_cache import JiraTicketCache  # noqa: F401
