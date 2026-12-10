from pydantic import BaseModel, EmailStr
from typing import Optional, List
from uuid import UUID


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    role: Optional[str] = None


class UserSummary(BaseModel):
    id: UUID
    email: str
    full_name: str
    role: str
    designation: Optional[str] = None
    department: Optional[str] = None
    identifier_code: str
    phone: Optional[str] = None
    avatar_url: Optional[str] = None

    class Config:
        from_attributes = True


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserSummary


class StudentCreateRequest(BaseModel):
    full_name: str
    email: EmailStr
    identifier_code: str
    department: str
    designation: str = "B.E. Data Science - 5th Sem"
    phone: Optional[str] = None
    target_class_id: Optional[UUID] = None
    password: str = "password123"
    avatar_url: Optional[str] = None


class TeacherCreateRequest(BaseModel):
    full_name: str
    email: EmailStr
    identifier_code: str
    department: str
    designation: str = "Assistant Professor"
    phone: Optional[str] = None
    qualification: Optional[str] = None
    experience_years: Optional[int] = 1
    office_room: Optional[str] = None
    specialization: Optional[str] = None
    password: str = "password123"
    avatar_url: Optional[str] = None


class ClassCreateRequest(BaseModel):
    course_code: str
    course_name: str
    department: str
    semester: str = "5th Sem"
    academic_year: str = "2026-27 - Odd"
    slot_type: str = "Theory"
    room_number: str
    camera_id: str
    schedule_label: str
    teacher_id: UUID


class PhotoUpdateRequest(BaseModel):
    avatar_url: Optional[str] = None


class ApprovalDecisionRequest(BaseModel):
    approve: bool
    rejection_reason: Optional[str] = None


class EmbeddingEnrollRequest(BaseModel):
    student_id: UUID
    pose_label: str = "frontal"
    embedding: List[float]


class StartSessionRequest(BaseModel):
    class_id: UUID
    period_label: str
    slot_number: int = 1


class AIIngestRequest(BaseModel):
    session_id: UUID
    camera_id: str
    embedding: List[float]
    liveness_score: float
    snapshot_b64: Optional[str] = None
    commit_record: bool = True


class PresenceIntervalItem(BaseModel):
    start: str
    end: str


class PresenceHeartbeatRequest(BaseModel):
    session_id: UUID
    student_id: UUID
    camera_id: str
    in_frame: bool
    first_seen_at: str
    last_seen_at: str
    presence_seconds: int
    intervals: List[PresenceIntervalItem] = []


class MobileScanFrameRequest(BaseModel):
    image_b64: str
    camera_id: Optional[str] = "MOBILE_CAM"


class ManualAttendancePatch(BaseModel):
    status: str
    reason: str = "Teacher verification"


class ManualMarkStudentRequest(BaseModel):
    student_id: UUID
    status: str = "present"
    reason: str = "Manual teacher marking"


class TeacherAcceptanceRequest(BaseModel):
    teacher_notes: Optional[str] = None


class EnquiryCreateRequest(BaseModel):
    session_id: UUID
    reason: str


class EnquiryResolveRequest(BaseModel):
    approve: bool
    teacher_remark: Optional[str] = None
