"""Pydantic v2 request and response models for AllocIQ API."""
from pydantic import BaseModel, Field


class RunAlgorithmRequest(BaseModel):
    kind: str = Field(..., pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$")
    algorithm: str = Field(
        ...,
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    )


class SqlExecuteRequest(BaseModel):
    sql: str = Field(..., min_length=1, max_length=10000)


class ManualOverrideRequest(BaseModel):
    run_id: int
    student_id: int
    target_opening_id: int | None = None


class OnlineDatasetRequest(BaseModel):
    preset_id: str | None = None
    students_url: str | None = None
    openings_url: str | None = None
    preview_only: bool = False
