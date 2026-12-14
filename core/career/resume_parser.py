"""Safe resume parsing for PDF, DOCX (with zip-bomb guards), and UTF-8 TXT."""
from __future__ import annotations

import hashlib
import io
import re
import zipfile
from dataclasses import dataclass

MAX_RESUME_BYTES = 2_000_000
_MAX_DOCX_ENTRIES = 120
_MAX_DOCX_UNCOMPRESSED = 12 * 1024 * 1024
_MAX_DOCX_RATIO = 100
_MAX_PDF_PAGES = 5
_MAX_TEXT_CHARS = 50_000

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.\w+")
_PHONE_RE = re.compile(r"\+?\d[\d\s()-]{8,}\d")
_URL_RE = re.compile(r"https?://\S+", re.IGNORECASE)
_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._ -]+")


@dataclass(frozen=True)
class ParsedResume:
    text: str
    mime_type: str
    ext: str
    size_bytes: int
    sha256: str
    safe_filename: str
    page_count: int
    truncated: bool


def sanitize_filename(raw_name: str | None, fallback_ext: str) -> str:
    base = (raw_name or f"resume.{fallback_ext}").replace("\\", "/").split("/")[-1]
    base = _SAFE_NAME_RE.sub("_", base).strip(" ._")
    if not base:
        base = f"resume.{fallback_ext}"
    if "." not in base:
        base = f"{base}.{fallback_ext}"
    return base[:160]


def redact_pii(text: str) -> str:
    """Redact email addresses, phone numbers, and URLs before optional AI processing or storage."""
    out = _EMAIL_RE.sub("[email]", text)
    out = _PHONE_RE.sub("[phone]", out)
    out = _URL_RE.sub("[url]", out)
    return out


def _validate_docx_zip(raw: bytes) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            infos = zf.infolist()
            if len(infos) > _MAX_DOCX_ENTRIES:
                raise ValueError("DOCX archive contains too many entries.")
            names = {i.filename for i in infos}
            if "word/document.xml" not in names:
                raise ValueError("ZIP file is not a valid Word (.docx) document.")
            total_uncompressed = 0
            for info in infos:
                total_uncompressed += info.file_size
                if total_uncompressed > _MAX_DOCX_UNCOMPRESSED:
                    raise ValueError("DOCX uncompressed content exceeds safety limit.")
                if info.compress_size > 0 and (info.file_size / info.compress_size) > _MAX_DOCX_RATIO:
                    raise ValueError("DOCX archive rejected due to suspicious compression ratio.")
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid DOCX file.") from exc


def parse_resume_bytes(raw: bytes, filename: str | None = None) -> ParsedResume:
    """Validate magic bytes, size, and archive safety, then extract text."""
    if not raw:
        raise ValueError("Uploaded resume file is empty.")
    if len(raw) > MAX_RESUME_BYTES:
        raise ValueError("Resume must be under 2 MB.")

    sha256 = hashlib.sha256(raw).hexdigest()
    lower_name = (filename or "").lower()
    page_count = 1
    truncated = False

    if raw.startswith(b"%PDF"):
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(raw))
        total_pages = len(reader.pages)
        page_count = min(total_pages, _MAX_PDF_PAGES)
        truncated = total_pages > _MAX_PDF_PAGES
        text = "\n".join((p.extract_text() or "") for p in reader.pages[:_MAX_PDF_PAGES])
        mime_type = "application/pdf"
        ext = "pdf"
    elif raw.startswith(b"PK\x03\x04"):
        _validate_docx_zip(raw)
        from docx import Document

        doc = Document(io.BytesIO(raw))
        parts: list[str] = []
        for p in doc.paragraphs[:400]:
            if p.text and p.text.strip():
                parts.append(p.text.strip())
        for table in doc.tables[:20]:
            for row in table.rows[:40]:
                cells = [c.text.strip() for c in row.cells if c.text and c.text.strip()]
                if cells:
                    parts.append(" | ".join(cells))
        if len(doc.paragraphs) > 400:
            truncated = True
        text = "\n".join(parts)
        mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ext = "docx"
    else:
        if lower_name.endswith((".doc", ".exe", ".png", ".jpg", ".jpeg", ".gif", ".zip")):
            raise ValueError("Upload a text-based PDF, DOCX, or UTF-8 .txt resume.")
        if b"\x00" in raw[:4096]:
            raise ValueError("Binary file rejected. Upload a PDF, DOCX, or .txt resume.")
        try:
            text = raw.decode("utf-8-sig")
        except UnicodeDecodeError as exc:
            raise ValueError("Upload a text-based PDF, DOCX, or UTF-8 .txt resume.") from exc
        mime_type = "text/plain"
        ext = "txt"

    if len(text) > _MAX_TEXT_CHARS:
        text = text[:_MAX_TEXT_CHARS]
        truncated = True

    if len(text.strip()) < 100:
        raise ValueError("No readable text found (minimum 100 characters). Scanned PDFs are not supported.")

    return ParsedResume(
        text=text,
        mime_type=mime_type,
        ext=ext,
        size_bytes=len(raw),
        sha256=sha256,
        safe_filename=sanitize_filename(filename, ext),
        page_count=page_count,
        truncated=truncated,
    )
