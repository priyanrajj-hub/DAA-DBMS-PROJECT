"""Security primitives: Officer PIN hashing (scrypt), HMAC session tokens, SSRF validation, CSV escaping, and audit logging."""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import os
import secrets
import socket
import sqlite3
import time
from typing import Any
from urllib.parse import urlparse

from fastapi import HTTPException, Request, Response

ADMIN_COOKIE_NAME = "allociq_admin_session"
ADMIN_HEADER_NAME = "x-admin-token"
TOKEN_TTL_SECONDS = 12 * 3600
MAX_CSV_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_JSON_UPLOAD_BYTES = 2 * 1024 * 1024


def sanitize_csv_cell(value: Any) -> Any:
    """Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) on CSV export."""
    if value is None:
        return ""
    if not isinstance(value, str):
        return value
    if value and value[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def validate_safe_external_url(raw_url: str, allow_http: bool = False) -> str:
    """Validate URL scheme and resolved IPs against SSRF targets (private, loopback, link-local, metadata)."""
    url = raw_url.strip()
    parsed = urlparse(url)
    allowed_schemes = ("https", "http") if allow_http else ("https",)
    if parsed.scheme.lower() not in allowed_schemes:
        raise ValueError(
            f"Unsupported URL scheme '{parsed.scheme}'. Only HTTPS URLs are permitted."
        )
    if not parsed.hostname:
        raise ValueError("URL must contain a valid hostname.")
    if parsed.username or parsed.password:
        raise ValueError("Embedded credentials in URLs are not permitted.")

    host = parsed.hostname.lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "::1", "metadata.google.internal"}:
        raise ValueError(f"Blocked restricted host '{host}'.")

    # Resolve all DNS records cleanly and block private / loopback / link-local / multicast ranges.
    try:
        addr_info = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except OSError as exc:
        raise ValueError(f"Unable to resolve hostname '{host}': {exc}") from exc

    for _, _, _, _, sockaddr in addr_info:
        ip_str = sockaddr[0].split("%")[0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError(f"Blocked non-public target IP '{ip_str}' for host '{host}'.")

    return url


def hash_pin(pin: str) -> str:
    """Hash Coordinator PIN using scrypt with a 16-byte random salt."""
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        pin.encode("utf-8"),
        salt=bytes.fromhex(salt),
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${salt}${derived.hex()}"


def verify_pin(pin: str, stored_hash: str | None) -> bool:
    """Constant-time PIN verification against stored scrypt hash."""
    if not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    parts = stored_hash.split("$")
    if len(parts) != 3:
        return False
    _, salt_hex, expected_hex = parts
    try:
        salt_bytes = bytes.fromhex(salt_hex)
        expected_bytes = bytes.fromhex(expected_hex)
    except ValueError:
        return False

    actual = hashlib.scrypt(
        pin.encode("utf-8"),
        salt=salt_bytes,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return hmac.compare_digest(actual, expected_bytes)


def _get_hmac_secret(conn: sqlite3.Connection) -> bytes:
    env_secret = os.environ.get("ALLOC_SESSION_SECRET", "").strip()
    if env_secret:
        return env_secret.encode("utf-8")
    row = conn.execute(
        "SELECT admin_hmac_secret FROM institution_config WHERE institution_id = 1"
    ).fetchone()
    if row and row["admin_hmac_secret"]:
        return str(row["admin_hmac_secret"]).encode("utf-8")
    generated = secrets.token_hex(32)
    conn.execute(
        "UPDATE institution_config SET admin_hmac_secret = ? WHERE institution_id = 1",
        (generated,),
    )
    conn.commit()
    return generated.encode("utf-8")


def issue_admin_token(conn: sqlite3.Connection) -> str:
    """Create a signed HMAC session token expiring after TOKEN_TTL_SECONDS."""
    secret = _get_hmac_secret(conn)
    exp = int(time.time()) + TOKEN_TTL_SECONDS
    nonce = secrets.token_hex(8)
    payload = f"officer:{exp}:{nonce}"
    sig = hmac.new(secret, payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}:{sig}"


def verify_admin_token(conn: sqlite3.Connection, token: str | None) -> bool:
    """Verify HMAC signature and expiry timestamp of an officer session token."""
    if not token or ":" not in token:
        return False
    parts = token.strip().split(":")
    if len(parts) != 4:
        return False
    role, exp_str, nonce, sig_hex = parts
    if role != "officer":
        return False
    try:
        exp = int(exp_str)
    except ValueError:
        return False
    if exp < int(time.time()):
        return False

    secret = _get_hmac_secret(conn)
    payload = f"{role}:{exp_str}:{nonce}"
    expected_sig = hmac.new(secret, payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig_hex, expected_sig)


def extract_token_from_request(request: Request | None) -> str | None:
    if request is None:
        return None
    hdr = request.headers.get(ADMIN_HEADER_NAME)
    if hdr:
        return hdr.strip()
    return request.cookies.get(ADMIN_COOKIE_NAME)


def is_admin_session_valid(request: Request | None, conn: sqlite3.Connection) -> tuple[bool, bool]:
    """Return (lock_enabled, is_unlocked)."""
    row = conn.execute(
        "SELECT admin_lock_enabled, admin_pin_hash FROM institution_config WHERE institution_id = 1"
    ).fetchone()
    if not row:
        return False, True
    lock_enabled = bool(row["admin_lock_enabled"]) and bool(row["admin_pin_hash"])
    if not lock_enabled:
        return False, True
    tok = extract_token_from_request(request)
    return True, verify_admin_token(conn, tok)


def require_admin_if_locked(request: Request | None, conn: sqlite3.Connection) -> str:
    """Enforce Officer PIN authentication when Officer Lock Mode is active. Returns actor label."""
    lock_enabled, unlocked = is_admin_session_valid(request, conn)
    if lock_enabled and not unlocked:
        raise HTTPException(
            status_code=403,
            detail="Officer Lock active: unlock administrative access with your Coordinator PIN in Security & Audit.",
        )
    return "officer_verified" if lock_enabled else "coordinator"


def set_admin_cookie(response: Response, token: str, request: Request | None = None) -> None:
    is_https = bool(
        request and (request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https")
    )
    response.set_cookie(
        key=ADMIN_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=is_https,
        max_age=TOKEN_TTL_SECONDS,
        path="/",
    )


def clear_admin_cookie(response: Response) -> None:
    response.delete_cookie(key=ADMIN_COOKIE_NAME, path="/")


def record_audit(
    conn: sqlite3.Connection,
    action: str,
    entity_type: str,
    entity_id: str | int | None = None,
    detail: dict[str, Any] | str | None = None,
    actor: str = "coordinator",
) -> None:
    """Append an immutable entry to audit_log for accountability and accreditation compliance."""
    detail_str = (
        detail
        if isinstance(detail, str)
        else json.dumps(detail or {}, ensure_ascii=False)
    )
    conn.execute(
        """
        INSERT INTO audit_log(actor, action, entity_type, entity_id, detail_json)
        VALUES (?, ?, ?, ?, ?)
        """,
        (actor, action, entity_type, str(entity_id) if entity_id is not None else None, detail_str),
    )
