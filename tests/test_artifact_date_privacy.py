"""Local report dates remain readable without exempting surrounding contact data."""

import pytest

from shiros.content_reviewer import inspect_fields
from shiros.core.privacy import PrivacyInput, RuleBasedPrivacyPolicy, Sensitivity


@pytest.mark.parametrize(
    "value",
    [
        "报告docs/maintenance-scroll-20261030-report.md。",
        "哈希证据.local/maintenance-scroll-20261030/backend-performance.json。",
        "docs/music-gielen-vol6-repair-20261027.md",
        r"scripts\audit-20240229.py",
    ],
)
def test_local_artifact_calendar_date_is_preserved(value):
    decision = RuleBasedPrivacyPolicy().evaluate(PrivacyInput(text=value, reviewed=True))
    assert decision.sensitivity == Sensitivity.ORDINARY
    assert decision.safe_text == value
    assert inspect_fields(value) == []


@pytest.mark.parametrize(
    "value",
    [
        "20261030",
        "docs/report-20260230.md",
        "docs/report-20261301.md",
        "docs/phone-20261030.txt",
        "phone: docs/report-20261030.txt",
        "https://example.test/docs/report-20261030.md",
        "docs/report-12025550147.md",
    ],
)
def test_other_numbers_remain_subject_to_contact_detection(value):
    decision = RuleBasedPrivacyPolicy().evaluate(PrivacyInput(text=value, reviewed=True))
    assert decision.sensitivity == Sensitivity.PERSONAL
    assert decision.safe_text != value
    assert "phone" in {finding["rule"] for finding in inspect_fields(value)}


def test_local_date_exception_preserves_surrounding_phone_detection():
    value = "docs/report-20261030.md; phone +1 202 555 0147"
    decision = RuleBasedPrivacyPolicy().evaluate(PrivacyInput(text=value, reviewed=True))
    assert "docs/report-20261030.md" in decision.safe_text
    assert "+1 202 555 0147" not in decision.safe_text
    assert decision.sensitivity == Sensitivity.PERSONAL
