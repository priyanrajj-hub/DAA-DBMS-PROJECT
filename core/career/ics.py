"""RFC 5545 compliant .ics calendar invite generator for interview scheduling."""
from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def _escape_ics_text(value: str) -> str:
    return (
        (value or "")
        .replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace("\r", "\\n")
    )


def _fold_line(line: str) -> str:
    """Fold content lines to <= 75 UTF-8 octets per RFC 5545 section 3.1."""
    raw = line.encode("utf-8")
    if len(raw) <= 75:
        return line
    chunks: list[str] = []
    cur = bytearray()
    for ch in line:
        ch_b = ch.encode("utf-8")
        limit = 75 if not chunks else 74
        if len(cur) + len(ch_b) > limit:
            chunks.append(cur.decode("utf-8"))
            cur = bytearray(ch_b)
        else:
            cur.extend(ch_b)
    if cur:
        chunks.append(cur.decode("utf-8"))
    return "\r\n ".join(chunks)


def parse_to_utc(dt_str: str, tz_name: str = "UTC") -> datetime:
    """Parse ISO-8601 datetime string using the provided IANA timezone and convert to UTC."""
    try:
        tz = ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError as exc:
        raise ValueError(f"Unknown timezone '{tz_name}'. Use a valid IANA name (e.g. Asia/Kolkata).") from exc
    dt = datetime.fromisoformat(dt_str.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=tz)
    return dt.astimezone(timezone.utc)


def build_interview_ics(
    *,
    uid: str,
    title: str,
    starts_at_iso: str,
    ends_at_iso: str,
    tz_name: str = "UTC",
    description: str = "",
    location: str = "",
    status: str = "scheduled",
) -> bytes:
    """Generate RFC 5545 CRLF-delimited calendar invite bytes."""
    start_utc = parse_to_utc(starts_at_iso, tz_name)
    end_utc = parse_to_utc(ends_at_iso, tz_name)
    if end_utc <= start_utc:
        raise ValueError("Interview end time must be after start time.")

    now_utc = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    dt_start = start_utc.strftime("%Y%m%dT%H%M%SZ")
    dt_end = end_utc.strftime("%Y%m%dT%H%M%SZ")
    ics_status = "CANCELLED" if status == "cancelled" else "CONFIRMED"

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//AllocIQ//Career Platform//EN",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        f"X-WR-TIMEZONE:{_escape_ics_text(tz_name or 'UTC')}",
        "BEGIN:VEVENT",
        f"UID:{_escape_ics_text(uid)}@allociq.app",
        f"DTSTAMP:{now_utc}",
        f"DTSTART:{dt_start}",
        f"DTEND:{dt_end}",
        f"SUMMARY:{_escape_ics_text(title)}",
        f"DESCRIPTION:{_escape_ics_text(description)}",
        f"LOCATION:{_escape_ics_text(location)}",
        f"STATUS:{ics_status}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    folded = [_fold_line(ln) for ln in lines]
    return ("\r\n".join(folded) + "\r\n").encode("utf-8")
