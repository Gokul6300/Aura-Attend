from datetime import datetime, timezone
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.core.database import get_db
from app.core.security import require_roles, hash_password, verify_worker_key
from app.core.encryption import encrypt_embedding
from app.models.models import (
    User, ClassEnrollment, StudentApprovalRequest, FaceEmbedding, AuditLog,
    ClassroomCourse, AttendanceRecord
)
from app.schemas.schemas import (
    StudentCreateRequest, ApprovalDecisionRequest, EmbeddingEnrollRequest
)

router = APIRouter(prefix="/api/students", tags=["Students & Approval Workflow"])


@router.get("/all")
async def list_all_students(
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    students = (
        await db.execute(select(User).where(User.role == "student").order_by(User.identifier_code.asc()))
    ).scalars().all()

    out = []
    for s in students:
        face_cnt = (
            await db.execute(select(func.count(FaceEmbedding.id)).where(FaceEmbedding.student_id == s.id))
        ).scalar() or 0
        total_rec = (
            await db.execute(select(func.count(AttendanceRecord.id)).where(AttendanceRecord.student_id == s.id))
        ).scalar() or 0
        present_rec = (
            await db.execute(
                select(func.count(AttendanceRecord.id)).where(
                    AttendanceRecord.student_id == s.id,
                    AttendanceRecord.status.in_(["present", "late"]),
                )
            )
        ).scalar() or 0
        out.append({
            "id": str(s.id),
            "full_name": s.full_name,
            "email": s.email,
            "identifier_code": s.identifier_code,
            "department": s.department,
            "designation": s.designation,
            "phone": s.phone,
            "avatar_url": s.avatar_url,
            "face_enrolled": face_cnt > 0,
            "enrolled_angles": face_cnt,
            "classes_attended": present_rec,
            "total_sessions": total_rec,
            "attendance_percentage": round((present_rec / total_rec) * 100, 1) if total_rec else 100.0,
        })
    return out


@router.post("/add")
async def add_student_or_request(
    payload: StudentCreateRequest,
    current_user: User = Depends(require_roles(["admin", "teacher"])),
    db: AsyncSession = Depends(get_db),
):
    if (await db.execute(select(User).where(User.email == payload.email))).scalar_one_or_none():
        raise HTTPException(status_code=400, detail="A user with this email already exists.")
    if (await db.execute(select(User).where(User.identifier_code == payload.identifier_code))).scalar_one_or_none():
        raise HTTPException(status_code=400, detail="A user with this USN / Roll Number already exists.")

    if current_user.role == "teacher":
        if payload.target_class_id:
            cls = (
                await db.execute(
                    select(ClassroomCourse).where(
                        ClassroomCourse.id == payload.target_class_id,
                        ClassroomCourse.teacher_id == current_user.id,
                    )
                )
            ).scalar_one_or_none()
            if not cls:
                raise HTTPException(
                    status_code=403,
                    detail="Teachers can only request students for their own assigned classes.",
                )

        req = StudentApprovalRequest(
            full_name=payload.full_name,
            email=payload.email,
            identifier_code=payload.identifier_code,
            department=payload.department,
            designation=payload.designation,
            phone=payload.phone,
            target_class_id=payload.target_class_id,
            requested_by=current_user.id,
            status="pending_admin_approval",
        )
        db.add(req)
        db.add(AuditLog(
            actor_id=current_user.id,
            actor_role=current_user.role,
            action="student_add_requested",
            entity_type="student_approval_request",
            details={"student_name": payload.full_name, "usn": payload.identifier_code},
        ))
        await db.commit()
        await db.refresh(req)
        return {
            "status": "pending_admin_approval",
            "message": "Student request submitted to Admin approval queue.",
            "request_id": str(req.id),
        }

    # Admin direct creation (auto-approved immediately)
    student = User(
        full_name=payload.full_name,
        email=payload.email,
        password_hash=hash_password(payload.password or "password123"),
        role="student",
        designation=payload.designation,
        department=payload.department,
        identifier_code=payload.identifier_code,
        phone=payload.phone,
        avatar_url=payload.avatar_url,
    )
    db.add(student)
    await db.flush()
    if payload.target_class_id:
        db.add(ClassEnrollment(class_id=payload.target_class_id, student_id=student.id))
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="admin",
        action="student_created_direct",
        entity_type="user",
        entity_id=student.id,
        details={"name": student.full_name, "usn": student.identifier_code},
    ))
    await db.commit()
    return {
        "status": "approved",
        "message": f"Student {student.full_name} added directly by Admin.",
        "student_id": str(student.id),
    }


@router.get("/my-requests")
async def list_teacher_own_requests(
    current_user: User = Depends(require_roles(["teacher"])),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(StudentApprovalRequest, ClassroomCourse)
            .outerjoin(ClassroomCourse, StudentApprovalRequest.target_class_id == ClassroomCourse.id)
            .where(StudentApprovalRequest.requested_by == current_user.id)
            .order_by(StudentApprovalRequest.created_at.desc())
        )
    ).all()

    return [
        {
            "id": str(req.id),
            "full_name": req.full_name,
            "email": req.email,
            "identifier_code": req.identifier_code,
            "department": req.department,
            "course_code": course.course_code if course else "General",
            "status": req.status,
            "rejection_reason": req.rejection_reason,
            "created_at": req.created_at.isoformat(),
            "reviewed_at": req.reviewed_at.isoformat() if req.reviewed_at else None,
        }
        for req, course in rows
    ]


@router.get("/approvals/pending")
async def list_pending_approvals(
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(StudentApprovalRequest, User, ClassroomCourse)
            .join(User, StudentApprovalRequest.requested_by == User.id)
            .outerjoin(ClassroomCourse, StudentApprovalRequest.target_class_id == ClassroomCourse.id)
            .where(StudentApprovalRequest.status == "pending_admin_approval")
            .order_by(StudentApprovalRequest.created_at.desc())
        )
    ).all()

    return [
        {
            "id": str(req.id),
            "full_name": req.full_name,
            "email": req.email,
            "identifier_code": req.identifier_code,
            "department": req.department,
            "designation": req.designation,
            "phone": req.phone,
            "course_code": course.course_code if course else "Unassigned",
            "course_name": course.course_name if course else "",
            "requested_by_name": teacher.full_name,
            "created_at": req.created_at.isoformat(),
        }
        for req, teacher, course in rows
    ]


@router.post("/approvals/{request_id}/decide")
async def decide_student_approval(
    request_id: UUID,
    payload: ApprovalDecisionRequest,
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    req = (
        await db.execute(select(StudentApprovalRequest).where(StudentApprovalRequest.id == request_id))
    ).scalar_one_or_none()
    if not req or req.status != "pending_admin_approval":
        raise HTTPException(status_code=404, detail="Pending approval request not found.")

    req.reviewed_by = current_user.id
    req.reviewed_at = datetime.now(timezone.utc)

    if not payload.approve:
        req.status = "rejected"
        req.rejection_reason = payload.rejection_reason or "Rejected by Admin"
        db.add(AuditLog(
            actor_id=current_user.id,
            actor_role="admin",
            action="student_request_rejected",
            entity_type="student_approval_request",
            entity_id=req.id,
            details={"student": req.full_name, "reason": req.rejection_reason},
        ))
        await db.commit()
        return {"status": "rejected", "request_id": str(req.id)}

    student = User(
        full_name=req.full_name,
        email=req.email,
        password_hash=hash_password("password123"),
        role="student",
        designation=req.designation,
        department=req.department,
        identifier_code=req.identifier_code,
        phone=req.phone,
    )
    db.add(student)
    await db.flush()
    if req.target_class_id:
        db.add(ClassEnrollment(class_id=req.target_class_id, student_id=student.id))
    req.status = "approved"
    req.created_student_id = student.id

    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="admin",
        action="student_request_approved",
        entity_type="user",
        entity_id=student.id,
        details={"request_id": str(req.id), "student_usn": student.identifier_code},
    ))
    await db.commit()
    return {"status": "approved", "student_id": str(student.id)}


@router.post("/enroll-embedding")
async def enroll_face_embedding(
    payload: EmbeddingEnrollRequest,
    current_user: User = Depends(require_roles(["admin", "teacher"])),
    db: AsyncSession = Depends(get_db),
):
    if len(payload.embedding) != 512:
        raise HTTPException(status_code=400, detail="ArcFace embedding must be exactly 512 dimensions.")

    rec = FaceEmbedding(
        student_id=payload.student_id,
        pose_label=payload.pose_label,
        embedding=payload.embedding,
        encrypted_backup=encrypt_embedding(payload.embedding),
    )
    db.add(rec)
    await db.commit()
    return {"status": "enrolled", "embedding_id": str(rec.id), "pose": payload.pose_label}


@router.post("/enroll-embedding-worker")
async def enroll_face_embedding_from_worker(
    payload: EmbeddingEnrollRequest,
    _: None = Depends(verify_worker_key),
    db: AsyncSession = Depends(get_db),
):
    if len(payload.embedding) != 512:
        raise HTTPException(status_code=400, detail="ArcFace embedding must be exactly 512 dimensions.")

    rec = FaceEmbedding(
        student_id=payload.student_id,
        pose_label=payload.pose_label,
        embedding=payload.embedding,
        encrypted_backup=encrypt_embedding(payload.embedding),
    )
    db.add(rec)
    await db.commit()
    return {"status": "enrolled", "embedding_id": str(rec.id), "pose": payload.pose_label}
