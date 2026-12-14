"""Pytest fixtures isolating mutable raw/DB files in a temp dir so tests never dirty git."""
from __future__ import annotations

import shutil
from pathlib import Path

import pytest

from core import config
from core.auth import clear_jwks_cache
from core.config import BUNDLED_RAW_DIR
from core.rate_limit import clear_local_rate_limits


@pytest.fixture(scope="session", autouse=True)
def isolate_runtime_paths(tmp_path_factory: pytest.TempPathFactory):
    """Redirect DB_PATH and RAW_DIR to a session temp dir across modules imported by value."""
    tmp_root: Path = tmp_path_factory.mktemp("allociq_test_data")
    raw_dir = tmp_root / "raw"
    db_path = tmp_root / "placement.db"
    raw_dir.mkdir(parents=True, exist_ok=True)
    for fname in ("students_raw.csv", "openings_raw.json"):
        src = BUNDLED_RAW_DIR / fname
        if src.exists():
            shutil.copyfile(src, raw_dir / fname)

    import api.main as api_main
    import api.routes.ai as ai_route
    import api.routes.data_studio as ds_route
    import api.routes.institution as inst_route
    import db.database as db_mod

    patches = [
        (config, "DB_PATH", db_path),
        (config, "RAW_DIR", raw_dir),
        (api_main, "DB_PATH", db_path),
        (ai_route, "DB_PATH", db_path),
        (ds_route, "DB_PATH", db_path),
        (ds_route, "RAW_DIR", raw_dir),
        (inst_route, "DB_PATH", db_path),
        (inst_route, "RAW_DIR", raw_dir),
        (db_mod, "DB_PATH", db_path),
        (db_mod, "RAW_DIR", raw_dir),
    ]
    saved = [(mod, attr, getattr(mod, attr)) for mod, attr, _ in patches]
    for mod, attr, val in patches:
        setattr(mod, attr, val)

    try:
        yield tmp_root
    finally:
        for mod, attr, old_val in saved:
            setattr(mod, attr, old_val)


@pytest.fixture(autouse=True)
def reset_auth_and_rate_caches():
    clear_jwks_cache()
    clear_local_rate_limits()
    yield
    clear_jwks_cache()
    clear_local_rate_limits()
