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


class ChatMessageItem(BaseModel):
    role: str = Field(..., pattern="^(user|assistant)$")
    content: str = Field(..., min_length=1, max_length=6000)


class AiChatRequest(BaseModel):
    messages: list[ChatMessageItem] = Field(..., min_length=1, max_length=20)
    kind: str = Field("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$")
    provider: str = Field("auto", pattern="^(auto|gemini|openai)$")
    top_k: int = Field(8, ge=1, le=20)
    namespace: str | None = Field(
        None, pattern="^(student|opening|etl_audit|algorithm_run|knowledge)$"
    )


class RagSearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=500)
    top_k: int = Field(8, ge=1, le=25)
    namespace: str | None = Field(
        None, pattern="^(student|opening|etl_audit|algorithm_run|knowledge)$"
    )
    prefer_neural: bool = True


class RagReindexRequest(BaseModel):
    mode: str = Field("auto", pattern="^(auto|gemini|openai|local)$")


class BriefingRequest(BaseModel):
    kind: str = Field("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$")
    provider: str = Field("auto", pattern="^(auto|gemini|openai)$")
