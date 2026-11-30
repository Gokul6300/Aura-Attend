from datetime import datetime, timezone
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.core.database import get_db
from app.core.security import require_roles
from app.models.models import (
    User, ClassroomCourse, ClassEnrollment, AttendanceSession, AttendanceRecord,
    AttendanceEnquiry, AuditLog
)
from app.schemas.schemas import EnquiryCreateRequest, EnquiryResolveRequest

router = APIRouter(prefix="/api/enquiries", tags=["Student Attendance Enquiries"])


@router.get("/student/missed-sessions")
async def list_student_missed_sessions(
    current_user: User = Depends(require_roles(["student"])),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(AttendanceRecord, AttendanceSession, ClassroomCourse, User)
            .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
            .join(ClassroomCourse, AttendanceSession.class_id == ClassroomCourse.id)
            .join(User, ClassroomCourse.teacher_id == User.id)
            .where(AttendanceRecord.student_id == current_user.id, AttendanceRecord.status == "absent")
            .order_by(AttendanceSession.session_date.desc())
        )
    ).all()

    existing_enq_sessions = set(
        (await db.execute(select(AttendanceEnquiry.session_id).where(AttendanceEnquiry.student_id == current_user.id))).scalars().all()
    )

    return [
        {
            "session_id": str(sess.id),
            "class_id": str(course.id),
            "course_code": course.course_code,
            "course_name": course.course_name,
            "teacher_name": teacher.full_name,
            "session_date": sess.session_date.isoformat(),
            "period_label": sess.period_label,
            "already_enquired": sess.id in existing_enq_sessions,
        }
        for rec, sess, course, teacher in rows
    ]


@router.post("")
async def create_attendance_enquiry(
    payload: EnquiryCreateRequest,
    current_user: User = Depends(require_roles(["student"])),
    db: AsyncSession = Depends(get_db),
):
    sess = (await db.execute(select(AttendanceSession).where(AttendanceSession.id == payload.session_id))).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")

    enrolled = (
        await db.execute(
            select(ClassEnrollment).where(
                ClassEnrollment.class_id == sess.class_id,
                ClassEnrollment.student_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not enrolled:
        raise HTTPException(status_code=403, detail="You are not enrolled in this course.")

    dup = (
        await db.execute(
            select(AttendanceEnquiry).where(
                AttendanceEnquiry.student_id == current_user.id,
                AttendanceEnquiry.session_id == payload.session_id,
            )
        )
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=400, detail="You have already submitted an enquiry for this period.")

    enq = AttendanceEnquiry(
        student_id=current_user.id,
        session_id=sess.id,
        class_id=sess.class_id,
        teacher_id=sess.teacher_id,
        reason=payload.reason.strip(),
        status="pending",
    )
    db.add(enq)
    await db.commit()
    await db.refresh(enq)
    return {"id": str(enq.id), "status": "pending", "message": "Attendance enquiry sent to the course teacher."}


@router.get("/my")
async def list_my_enquiries(
    current_user: User = Depends(require_roles(["student", "teacher"])),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role == "student":
        rows = (
            await db.execute(
                select(AttendanceEnquiry, AttendanceSession, ClassroomCourse, User)
                .join(AttendanceSession, AttendanceEnquiry.session_id == AttendanceSession.id)
                .join(ClassroomCourse, AttendanceEnquiry.class_id == ClassroomCourse.id)
                .join(User, AttendanceEnquiry.teacher_id == User.id)
                .where(AttendanceEnquiry.student_id == current_user.id)
                .order_by(AttendanceEnquiry.created_at.desc())
            )
        ).all()
        return [
            {
                "id": str(e.id),
                "session_id": str(s.id),
                "course_code": c.course_code,
                "course_name": c.course_name,
                "teacher_name": t.full_name,
                "session_date": s.session_date.isoformat(),
                "period_label": s.period_label,
                "reason": e.reason,
                "status": e.status,
                "teacher_remark": e.teacher_remark,
                "created_at": e.created_at.isoformat(),
                "resolved_at": e.resolved_at.isoformat() if e.resolved_at else None,
            }
            for e, s, c, t in rows
        ]

    rows = (
        await db.execute(
            select(AttendanceEnquiry, AttendanceSession, ClassroomCourse, User)
            .join(AttendanceSession, AttendanceEnquiry.session_id == AttendanceSession.id)
            .join(ClassroomCourse, AttendanceEnquiry.class_id == ClassroomCourse.id)
            .join(User, AttendanceEnquiry.student_id == User.id)
            .where(AttendanceEnquiry.teacher_id == current_user.id)
            .order_by(AttendanceEnquiry.created_at.desc())
        )
    ).all()
    return [
        {
            "id": str(e.id),
            "session_id": str(s.id),
            "course_code": c.course_code,
            "course_name": c.course_name,
            "student_name": stu.full_name,
            "student_usn": stu.identifier_code,
            "session_date": s.session_date.isoformat(),
            "period_label": s.period_label,
            "reason": e.reason,
            "status": e.status,
            "teacher_remark": e.teacher_remark,
            "created_at": e.created_at.isoformat(),
        }
        for e, s, c, stu in rows
    ]


@router.post("/{enquiry_id}/resolve")
async def resolve_attendance_enquiry(
    enquiry_id: UUID,
    payload: EnquiryResolveRequest,
    current_user: User = Depends(require_roles(["teacher"])),
    db: AsyncSession = Depends(get_db),
):
    enq = (
        await db.execute(
            select(AttendanceEnquiry).where(
                AttendanceEnquiry.id == enquiry_id,
                AttendanceEnquiry.teacher_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not enq or enq.status != "pending":
        raise HTTPException(status_code=404, detail="Pending enquiry not found.")

    now_utc = datetime.now(timezone.utc)
    enq.resolved_at = now_utc
    enq.teacher_remark = payload.teacher_remark or ("Verified and marked present." if payload.approve else "Claim not verified.")
    enq.status = "approved" if payload.approve else "rejected"

    if payload.approve:
        rec = (
            await db.execute(
                select(AttendanceRecord).where(
                    AttendanceRecord.session_id == enq.session_id,
                    AttendanceRecord.student_id == enq.student_id,
                )
            )
        ).scalar_one_or_none()
        if rec:
            rec.status = "present"
            rec.verification_method = "enquiry_approved"
            rec.verified_by = current_user.id
            rec.updated_at = now_utc
        else:
            db.add(AttendanceRecord(
                session_id=enq.session_id,
                student_id=enq.student_id,
                status="present",
                check_in_time=now_utc,
                confidence_score=1.0,
                liveness_score=1.0,
                verification_method="enquiry_approved",
                verified_by=current_user.id,
            ))

    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="teacher",
        action=f"attendance_enquiry_{enq.status}",
        entity_type="attendance_enquiry",
        entity_id=enq.id,
        details={"remark": enq.teacher_remark},
    ))
    await db.commit()
    return {"status": enq.status, "enquiry_id": str(enq.id)}
