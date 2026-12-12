"""Single-command launcher for AllocIQ (seeds SQLite DB, builds frontend if needed, starts FastAPI)."""
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

from core.config import FRONTEND_DIST_DIR, ROOT_DIR
from db.database import ensure_seeded


def _npm_exe() -> str:
    return shutil.which("npm.cmd") or shutil.which("npm") or "npm"


def ensure_frontend_built(force_build: bool = False) -> None:
    """Install npm dependencies if missing and build React production bundle into frontend/dist."""
    frontend_dir = ROOT_DIR / "frontend"
    dist_index = FRONTEND_DIST_DIR / "index.html"
    if dist_index.exists() and not force_build:
        return

    npm = _npm_exe()
    if not (frontend_dir / "node_modules").exists():
        print("[AllocIQ] Installing frontend dependencies...")
        subprocess.run([npm, "install"], cwd=str(frontend_dir), check=True)

    print("[AllocIQ] Building React + TypeScript frontend...")
    subprocess.run([npm, "run", "build"], cwd=str(frontend_dir), check=True)


def run_dev_servers(port: int) -> None:
    """Run FastAPI (with reload) and Vite dev server concurrently."""
    frontend_dir = ROOT_DIR / "frontend"
    npm = _npm_exe()
    if not (frontend_dir / "node_modules").exists():
        subprocess.run([npm, "install"], cwd=str(frontend_dir), check=True)

    backend_proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "api.main:app", "--reload", "--host", "127.0.0.1", "--port", str(port)],
        cwd=str(ROOT_DIR),
    )
    frontend_proc = subprocess.Popen(
        [npm, "run", "dev"],
        cwd=str(frontend_dir),
    )
    print(f"\n[AllocIQ Dev Mode]\n  Backend API : http://127.0.0.1:{port}\n  Frontend UI : http://127.0.0.1:5173\n")
    try:
        backend_proc.wait()
    except KeyboardInterrupt:
        pass
    finally:
        backend_proc.terminate()
        frontend_proc.terminate()


def main() -> None:
    parser = argparse.ArgumentParser(description="Run AllocIQ placement & allocation system.")
    parser.add_argument("--dev", action="store_true", help="Run hot-reload backend + Vite dev server concurrently.")
    parser.add_argument("--build", action="store_true", help="Force rebuild of frontend/dist before serving.")
    parser.add_argument("--seed-only", action="store_true", help="Seed database and exit without starting server.")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8000")), help="HTTP port (default 8000).")
    args = parser.parse_args()

    print("[AllocIQ] Ensuring raw data, 3NF SQLite DB, and initial algorithm runs are ready...")
    ensure_seeded()

    if args.seed_only:
        print("[AllocIQ] Database seeded successfully.")
        return

    if args.dev:
        run_dev_servers(args.port)
        return

    ensure_frontend_built(force_build=args.build)
    print(f"\n[AllocIQ] Starting full-stack app at http://127.0.0.1:{args.port}")
    subprocess.run(
        [sys.executable, "-m", "uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", str(args.port)],
        cwd=str(ROOT_DIR),
        check=True,
    )


if __name__ == "__main__":
    main()
