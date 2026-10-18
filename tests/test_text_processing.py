"""Request-local caches expire; CPU workers preserve text decisions."""

import pytest

from shiros.auto_review import _review_value, review_reason
from shiros.core.privacy import RuleBasedPrivacyPolicy, Sensitivity
from shiros.memory_service import _sanitize_standard, _sanitize_value
from shiros.text_processing import cpu_task, remember, text_scope


def test_cache_expires_after_success_and_failure() -> None:
    with text_scope():
        assert remember(("synthetic",), lambda: "first") == "first"
        with text_scope():
            assert remember(("synthetic",), lambda: "second") == "first"
    with pytest.raises(ValueError), text_scope():
        assert remember(("synthetic",), lambda: "new request") == "new request"
        raise ValueError("synthetic failure")
    assert remember(("synthetic",), lambda: "after failure") == "after failure"


@pytest.mark.parametrize(
    "value",
    [
        "Synthetic ordinary music",
        "Ｓｙｎｔｈｅｔｉｃ ｈｅａｌｔｈ",
        "Synthetic\u200bnote",
        "test@example.test",
        "password=synthetic",
        "工资 100 元",
    ],
)
def test_cpu_review_preserves_decisions(value: str) -> None:
    assert cpu_task(_review_value, value) == review_reason(value)


def test_cpu_sanitize_preserves_normalization_redaction_and_errors() -> None:
    value = " Ｍｕｓｉｃ\r\nContact test@example.test "
    expected = _sanitize_value(RuleBasedPrivacyPolicy(), value)
    assert expected == ("Music\nContact [REDACTED_EMAIL]", Sensitivity.PERSONAL)
    assert cpu_task(_sanitize_standard, value) == expected
    with pytest.raises(PermissionError, match="privacy.persistence_denied"):
        cpu_task(_sanitize_standard, "password=synthetic")
