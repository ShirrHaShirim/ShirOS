"""Conservative rule baseline, not a production PII or confidentiality detector."""

import re
from enum import StrEnum
from typing import Protocol

from shiros.core.content_fields import PRIVATE_ID, decoded, phone_view, url_has_credentials
from shiros.core.schemas import Schema
from shiros.text_processing import remember


class Sensitivity(StrEnum):
    ORDINARY = "ordinary"
    PERSONAL = "personal"
    SECRET = "secret"


class Confidentiality(StrEnum):
    STANDARD = "standard"
    RESTRICTED = "restricted"
    UNKNOWN = "unknown"


class PrivacyInput(Schema):
    """reviewed is supplied by trusted policy/human review, never public callers.

    Derived data must inherit source_persistence_allowed from its source.
    """

    text: str
    reviewed: bool = False
    source_persistence_allowed: bool = True


class PrivacyDecision(Schema):
    sensitivity: Sensitivity
    confidentiality: Confidentiality
    persistence_allowed: bool
    safe_text: str | None
    reason: str


class PrivacyPolicy(Protocol):
    def classify_sensitivity(self, text: str) -> Sensitivity: ...

    def classify_confidentiality(self, value: PrivacyInput) -> Confidentiality: ...

    def redact(self, text: str) -> str: ...

    def generalize(self, text: str) -> str: ...

    def is_persistence_allowed(self, value: PrivacyInput) -> bool: ...

    def evaluate(self, value: PrivacyInput) -> PrivacyDecision: ...


EMAIL = re.compile(r"(?<![\w.+-])[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}")
# A phone number, not a catalogue number, an opus range or a year range. The earlier
# loose form (any 8+ chars drawn from digits, spaces, parens and hyphens) swallowed
# things like "BWV 1001 - 1006", "432 010-2", "Vol.2 (1925-1941)" and "1878-80", which
# are exactly what a music catalogue is full of. The shape is now explicit: at least
# eight digits, separated by at most one space/hyphen/paren pair each, never glued to a
# preceding word or dot, and never spanning a spaced dash.
PHONE = re.compile(
    r"(?<![\w.])"
    r"(?<!\d{4} )"  # not a later block of "1234 5678 9012 3456"
    r"(?!\d{4}-\d{2}-\d{2})"  # ISO dates
    r"(?!\d{4}-{1,2}\d{4}(?!\d))"  # 1100-1150, 1690--1740
    r"(?!\d{1,2}\s\d{4}-{1,2}\d{4}(?!\d))"  # Vol. 1 1920-1927
    r"(?![\d ()-]*?\s-\s)"  # spaced ranges: 1956 - 1967
    r"(?![\d ()-]*?\(\d{4}-\d{4})"  # parenthesised ranges: (1946-1947)
    r"(?!\d{4}(?: \d{4}){2,}(?!\d))"  # catalogue lists: 1 4060
    r"\+?\d(?:[ ()-]{0,2}\d){7,}"
    r"(?!\w)"
)
SECRET = re.compile(
    r"(?i)(?:\b(?:api[_ -]?key|token|password|passwd|client[_ -]?secret|cookie|authorization)\b"
    r"\s*[:=]\s*[^\r\n]+|\bBearer\s+\S+|\bsk-[\w-]{8,}"
    r"|\bsecret\s*=\s*[^\r\n]+|(?m:^\s*secret\s*:\s*[^\r\n]+)"
    r"|\bsecret\s*:\s*[A-Za-z0-9_+/=-]{16,}"
    r"|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?"
    r"-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)"
)
CONFIDENTIAL = re.compile(
    r"保密|不要外传|不要记录|私下说|暂时不能公开|密码|验证码|"
    r"(?i:confidential|off the record|do not (?:save|record|share)|private secret)"
)
AMOUNT = re.compile(r"(?:[$¥€]|RMB\s*|USD\s*)\d[\d,]*(?:\.\d+)?|(?<![\d,])\d[\d,]*(?:\.\d+)?\s*元")


class RuleBasedPrivacyPolicy:
    """Deny secret/confidential/unreviewed inputs even after redaction.

    Known contact information may be persisted only in sanitized form after
    explicit review. Names are not removed by these rules.
    """

    def classify_sensitivity(self, text: str) -> Sensitivity:
        if SECRET.search(decoded(text)) or url_has_credentials(text):
            return Sensitivity.SECRET
        if (
            EMAIL.search(decoded(text))
            or PHONE.search(phone_view(decoded(text)))
            or PRIVATE_ID.search(decoded(text))
        ):
            return Sensitivity.PERSONAL
        return Sensitivity.ORDINARY

    def classify_confidentiality(self, value: PrivacyInput) -> Confidentiality:
        if not value.source_persistence_allowed or CONFIDENTIAL.search(value.text):
            return Confidentiality.RESTRICTED
        if SECRET.search(decoded(value.text)) or url_has_credentials(value.text):
            return Confidentiality.RESTRICTED
        return Confidentiality.STANDARD if value.reviewed else Confidentiality.UNKNOWN

    def redact(self, text: str) -> str:
        text = SECRET.sub("[REDACTED_SECRET]", text)
        text = EMAIL.sub("[REDACTED_EMAIL]", text)
        view = phone_view(text)
        for match in reversed(list(PHONE.finditer(view))):
            text = text[: match.start()] + "[REDACTED_PHONE]" + text[match.end() :]
        return PRIVATE_ID.sub("[REDACTED_PRIVATE_ID]", text)

    def generalize(self, text: str) -> str:
        return AMOUNT.sub("[AMOUNT]", text)

    def is_persistence_allowed(self, value: PrivacyInput) -> bool:
        return self.classify_confidentiality(value) == Confidentiality.STANDARD

    def evaluate(self, value: PrivacyInput) -> PrivacyDecision:
        if type(self) is RuleBasedPrivacyPolicy:
            return remember(
                ("privacy", value.text, value.reviewed, value.source_persistence_allowed),
                lambda: self._evaluate_rules(value),
            ).model_copy()
        allowed = self.is_persistence_allowed(value)
        return PrivacyDecision(
            sensitivity=self.classify_sensitivity(value.text),
            confidentiality=self.classify_confidentiality(value),
            persistence_allowed=allowed,
            safe_text=self.redact(self.generalize(value.text)) if allowed else None,
            reason="reviewed_and_sanitized" if allowed else "persistence_denied",
        )

    def _evaluate_rules(self, value: PrivacyInput) -> PrivacyDecision:
        confidentiality = self.classify_confidentiality(value)
        allowed = confidentiality == Confidentiality.STANDARD
        return PrivacyDecision(
            sensitivity=self.classify_sensitivity(value.text),
            confidentiality=confidentiality,
            persistence_allowed=allowed,
            safe_text=self.redact(self.generalize(value.text)) if allowed else None,
            reason="reviewed_and_sanitized" if allowed else "persistence_denied",
        )
