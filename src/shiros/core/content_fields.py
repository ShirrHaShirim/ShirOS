"""Typed, contextual inspection. Identifier exceptions never hide surrounding data."""

import re
from datetime import UTC, datetime
from urllib.parse import unquote, urlsplit

UUID_TOKEN = re.compile(r"(?<![\w-])[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}(?![\w-])")
URL_TOKEN = re.compile(r"https?://[^\s<>\"\]]+", re.I)
CATALOGUE = re.compile(
    r"(?i)\b(?:catalog(?:ue)?(?:\s*(?:no\.?|number))?|ISBN(?:-1[03])?|"
    r"UPC|EAN|BWV|Hob\.?|HN|K\.?|KV|D\.?|Op\.?)\s*[:#]?\s*([\d][\d .:/-]{0,30}\d)"
)
PRIVATE_ID = re.compile(
    r"(?i)\b(?:ssn|social security|passport(?:\s*(?:no\.?|number))?|"
    r"national[_ -]?id|private[_ -]?id)\s*[:=#]?\s*[\w-]{5,}|"
    r"(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)|身份证\s*[:：]?\s*\d{17}[\dXx]"
)
CONTACT_KEY = re.compile(r"(?i)(?:phone|mobile|tel|email|contact|ssn|passport|private|身份证|电话)")
CACHE_KEY = re.compile(r"(?i)^(?:t|ts|timestamp|time|cache|cachebust|cachebuster|v|version|_)$")
LOCAL_ARTIFACT = re.compile(r"(?<![A-Za-z0-9_:/\\])(?:\.local|docs|scripts)[/\\][A-Za-z0-9_./\\-]+")
ARTIFACT_DATE = re.compile(r"(?<![A-Za-z0-9])20\d{6}(?![A-Za-z0-9])")


def decoded(value: str) -> str:
    for _ in range(2):
        new = unquote(value)
        if new == value:
            break
        value = new
    return value


def timestamp(value: str) -> bool:
    if not re.fullmatch(r"\d{10}|\d{13}", value):
        return False
    seconds = int(value) / (1000 if len(value) == 13 else 1)
    return (
        datetime(2000, 1, 1, tzinfo=UTC).timestamp()
        <= seconds
        < datetime(2100, 1, 1, tzinfo=UTC).timestamp()
    )


def phone_view(value: str) -> str:
    """Same-length masking only for validated identifiers/cache components."""
    spans = [m.span() for m in UUID_TOKEN.finditer(value)]
    spans += [m.span(1) for m in CATALOGUE.finditer(value)]
    for match in LOCAL_ARTIFACT.finditer(value):
        path = match.group()
        if CONTACT_KEY.search(path) or CONTACT_KEY.search(
            value[max(0, match.start() - 24) : match.start()]
        ):
            continue
        for part in ARTIFACT_DATE.finditer(path):
            try:
                datetime.strptime(part.group(), "%Y%m%d")
            except ValueError:
                continue
            spans.append((match.start() + part.start(), match.start() + part.end()))
    for match in URL_TOKEN.finditer(value):
        raw = match.group()
        try:
            url = urlsplit(raw)
        except ValueError:
            continue
        # Contact-bearing components retain their numbers, even on public hosts.
        if url.username or url.password:
            continue
        # Typed catalogue resource identifiers, not arbitrary numeric URL strings.
        if not CONTACT_KEY.search(url.path):
            for part in re.finditer(
                r"(?i)/(?:products|catalogue|releases)/(\d{6,15})(?=/|$)", url.path
            ):
                start = raw.find(url.path) + part.start(1) + match.start()
                spans.append((start, start + len(part[1])))
        for part in re.finditer(r"(?:[?&])([^=&]+)=([^&#]*)", raw):
            key, item = decoded(part[1]), decoded(part[2])
            resource = re.search(
                r"(?i)/(?:music|products|works|scores|releases|catalogue)(?:/|$)", url.path
            )
            if (
                key in {"id", "product_id", "work_id", "release_id"}
                and resource
                and not CONTACT_KEY.search(url.path)
                and re.fullmatch(r"\d{6,15}", item)
                and item == part[2]
            ):
                spans.append((match.start() + part.start(2), match.start() + part.end(2)))
            if CACHE_KEY.fullmatch(key) and timestamp(item) and item == part[2]:
                spans.append((match.start() + part.start(2), match.start() + part.end(2)))
        # Timestamped asset paths: requires asset context, a valid epoch and no contact key.
        path = url.path
        if re.search(
            r"(?i)/(?:media|assets|cache|uploads|images)/", path
        ) and not CONTACT_KEY.search(path):
            for part in re.finditer(r"(?<!\d)\d{10}(?:\d{3})?(?!\d)", path):
                if timestamp(part.group()):
                    start = raw.find(path) + part.start() + match.start()
                    spans.append((start, start + len(part.group())))
    chars = list(value)
    for start, end in spans:
        chars[start:end] = "_" * (end - start)
    return "".join(chars)


def url_has_credentials(value: str) -> bool:
    for match in URL_TOKEN.finditer(decoded(value)):
        try:
            url = urlsplit(match.group())
            if url.username is not None or url.password is not None:
                return True
        except ValueError:
            pass
    return False
