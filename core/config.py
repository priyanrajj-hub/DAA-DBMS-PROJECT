"""Shared domain vocabulary, canonical skill/branch aliases, and environment-aware filesystem paths."""
import os
from pathlib import Path

try:
    from dotenv import load_dotenv
except ImportError:  # pragma: no cover
    load_dotenv = None

ROOT_DIR = Path(__file__).resolve().parent.parent

if load_dotenv is not None:
    # Load base .env then .env.local without overriding explicit process environment variables.
    load_dotenv(ROOT_DIR / ".env", override=False)
    load_dotenv(ROOT_DIR / ".env.local", override=False)

BUNDLED_DATA_DIR = ROOT_DIR / "data"
BUNDLED_RAW_DIR = BUNDLED_DATA_DIR / "raw"
SQL_DIR = ROOT_DIR / "sql"
RESULTS_DIR = ROOT_DIR / "results"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"

IS_VERCEL = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))


def get_supabase_url() -> str:
    return os.environ.get("SUPABASE_URL", "").strip().rstrip("/")


def get_supabase_anon_key() -> str:
    return os.environ.get("SUPABASE_ANON_KEY", "").strip()


def get_supabase_service_role_key() -> str:
    return os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()


def get_auth_mode() -> str:
    """Resolve effective auth mode.

    On Vercel deployments, Supabase JWT auth is ALWAYS enforced (fail-closed)
    even if AUTH_MODE=local_demo is mistakenly configured.
    """
    if bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV")):
        return "supabase"
    explicit = os.environ.get("AUTH_MODE", "").strip().lower()
    if explicit == "supabase":
        return "supabase"
    if explicit == "local_demo":
        return "local_demo"
    return "supabase" if get_supabase_url() else "local_demo"


def get_allowed_origins() -> list[str]:
    """Return explicit CORS origins (never wildcard '*' when auth headers/cookies are used)."""
    raw = os.environ.get("ALLOWED_ORIGINS", "").strip()
    if raw:
        return [o.strip().rstrip("/") for o in raw.split(",") if o.strip() and o.strip() != "*"]
    return [
        "https://allociq.vercel.app",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    ]


# AI / RAG Vector DB defaults (keys always read from env at runtime, never committed).
RAG_EMBED_DIM = 256
GEMINI_CHAT_MODEL = os.environ.get("ALLOC_GEMINI_CHAT_MODEL", "gemini-3.5-flash-lite")
GEMINI_PRO_MODEL = os.environ.get("ALLOC_GEMINI_PRO_MODEL", "gemini-3.5-flash")
GEMINI_EMBED_MODEL = os.environ.get("ALLOC_GEMINI_EMBED_MODEL", "gemini-embedding-001")
OPENAI_CHAT_MODEL = os.environ.get("ALLOC_OPENAI_CHAT_MODEL", "gpt-4o-mini")
OPENAI_EMBED_MODEL = os.environ.get("ALLOC_OPENAI_EMBED_MODEL", "text-embedding-3-small")

# On Vercel Serverless Functions, the deployment directory is read-only; /tmp is writable.
if IS_VERCEL:
    DATA_DIR = Path("/tmp/allociq_data")
    RAW_DIR = DATA_DIR / "raw"
    DB_PATH = DATA_DIR / "placement.db"
else:
    DATA_DIR = BUNDLED_DATA_DIR
    RAW_DIR = BUNDLED_RAW_DIR
    DB_PATH = Path(os.environ.get("ALLOC_DB_PATH", str(DATA_DIR / "placement.db")))

# Canonical skill name -> messy aliases found in resumes & opening descriptions.
# Note: regex matching uses word boundaries so "javascript" never matches "java".
SKILLS: dict[str, list[str]] = {
    "python": ["python", "py", "python3"],
    "java": ["java", "core java"],
    "c++": ["c++", "cpp"],
    "sql": ["sql", "mysql", "postgres", "postgresql", "dbms"],
    "dsa": ["dsa", "data structures", "algorithms"],
    "machine learning": ["machine learning", "ml", "scikit-learn", "sklearn"],
    "web development": ["react", "html/css", "web dev", "web development", "node.js"],
    "embedded": ["embedded", "arduino", "esp32"],
    "verilog": ["verilog", "vhdl", "rtl"],
    "networking": ["networking", "tcp/ip", "cisco"],
    "cloud": ["aws", "azure", "cloud", "gcp"],
    "data analysis": ["pandas", "power bi", "data analysis"],
    "iot": ["iot", "mqtt", "sensors"],
    "signal processing": ["dsp", "signal processing", "matlab"],
}

# Canonical branch code -> messy spellings.
BRANCHES: dict[str, list[str]] = {
    "CSE": ["cse", "c.s.e", "computer science", "computer science & engg", "cs"],
    "CCE": ["cce", "c c e", "computer and communication", "computer & communication"],
    "ECE": ["ece", "e.c.e", "electronics & communication", "electronics and communication"],
    "EEE": ["eee", "electrical", "electrical & electronics", "e.e.e"],
    "IT": ["it", "i.t.", "information technology"],
    "MECH": ["mech", "mechanical", "mech engg", "mechanical engineering"],
}

# Additional real-world college departments supported seamlessly when uploaded by other institutions.
EXTRA_COLLEGE_BRANCHES: dict[str, list[str]] = {
    "AIML": ["aiml", "ai & ml", "ai/ml", "artificial intelligence", "artificial intelligence and machine learning"],
    "AIDS": ["aids", "ai & ds", "ai/ds", "data science", "artificial intelligence and data science"],
    "CIVIL": ["civil", "civil engineering", "civil engg"],
    "CHEM": ["chem", "chemical", "chemical engineering"],
    "BIOTECH": ["biotech", "biotechnology", "bio technology"],
    "MCA": ["mca", "master of computer applications"],
    "BCA": ["bca", "bachelor of computer applications"],
    "MBA": ["mba", "pgdm", "master of business administration"],
}

KINDS: tuple[str, ...] = ("PLACEMENT", "INTERNSHIP", "PROJECT")
