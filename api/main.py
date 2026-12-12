"""AllocIQ FastAPI application entry point with auto-seeding lifespan and SPA serving."""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from api.routes import ai, dashboard, data_studio, entities, institution, matching, overrides, security, sql_console
from core.config import DB_PATH, FRONTEND_DIST_DIR
from db.database import ensure_seeded


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Ensure the SQLite database is seeded and has initial algorithm runs on startup."""
    ensure_seeded()
    yield


app = FastAPI(
    title="AllocIQ API",
    description="Bipartite Matching Placement & Allocation System (DBMS + DAA)",
    version="1.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def ensure_db_ready(request: Request, call_next):
    """Guarantee /tmp DB is initialized on cold starts and attach security headers."""
    if not DB_PATH.exists():
        ensure_seeded()
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/security") or request.url.path.startswith("/api/ai"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-Admin-Token"],
)

app.include_router(dashboard.router)
app.include_router(data_studio.router)
app.include_router(matching.router)
app.include_router(entities.router)
app.include_router(sql_console.router)
app.include_router(overrides.router)
app.include_router(ai.router)
app.include_router(institution.router)
app.include_router(security.router)


@app.get("/api/health")
def health_check():
    """Health check endpoint for Docker / Render / Railway."""
    return {"status": "ok", "service": "AllocIQ"}


# Serve compiled React SPA when frontend/dist exists (single-command production mode).
if FRONTEND_DIST_DIR.exists() and (FRONTEND_DIST_DIR / "index.html").exists():
    assets_dir = FRONTEND_DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = FRONTEND_DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST_DIR / "index.html"))
