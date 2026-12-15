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


class InstitutionUpdateRequest(BaseModel):
    college_name: str = Field(..., min_length=2, max_length=120)
    college_short: str = Field(..., min_length=2, max_length=40)
    coordinator_name: str = Field(..., min_length=2, max_length=80)
    coordinator_email: str = Field(..., min_length=3, max_length=120)
    academic_cycle: str = Field(..., min_length=2, max_length=60)
    gpa_scale: float = Field(10.0)
    one_offer_policy: str = Field("PER_CATEGORY", pattern="^(PER_CATEGORY|SINGLE_BEST_OFFER)$")


class CollegePresetRequest(BaseModel):
    preset_id: str = Field(..., pattern="^(engineering_campus|autonomous_tech|global_coop)$")
    college_name: str | None = Field(None, max_length=120)
    coordinator_name: str | None = Field(None, max_length=80)


class CreateOpeningRequest(BaseModel):
    org_name: str = Field(..., min_length=2, max_length=100)
    kind: str = Field(..., pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$")
    title: str | None = Field(None, max_length=120)
    capacity: int = Field(..., ge=1, le=200)
    min_cgpa: float = Field(6.0, ge=0.0, le=10.0)
    max_backlogs: int = Field(0, ge=0, le=20)
    branches: list[str] = Field(default_factory=lambda: ["CSE", "IT", "ECE"])
    skills: list[str] = Field(default_factory=lambda: ["python", "sql"])
    package_display: str | None = Field(None, max_length=40)
    location: str | None = Field(None, max_length=60)
    rerun_matching: bool = True


class UpdateCapacityRequest(BaseModel):
    capacity: int = Field(..., ge=1, le=200)
    rerun_matching: bool = True


class OfferStatusRequest(BaseModel):
    run_id: int
    student_id: int
    offer_status: str = Field(..., pattern="^(PENDING|ACCEPTED|DECLINED|HOLD)$")


class PinSetupRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=32)


class WaitlistPromoteRequest(BaseModel):
    kind: str = Field("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$")
    algorithm: str = Field(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    )


class RequestHrVerificationRequest(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=120)


class AdminSetRoleRequest(BaseModel):
    role: str = Field(..., pattern="^(student|hr|trainer|coordinator|placement_officer|professor|principal|admin)$")
    hr_status: str | None = Field(None, pattern="^(none|pending|verified|rejected)$")
