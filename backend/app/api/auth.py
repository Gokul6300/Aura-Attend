from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.core.database import get_db
from app.core.security import verify_password, create_access_token, get_current_user
from app.models.models import (
    User, ClassroomCourse, ClassEnrollment, AttendanceRecord, AttendanceSession, FaceEmbedding,
    StudentApprovalRequest, AttendanceEnquiry
)
from app.schemas.schemas import LoginRequest, LoginResponse, UserSummary

router = APIRouter(prefix="/api/auth", tags=["Authentication & Profiles"])


@router.post("/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    user = (await db.execute(select(User).where(User.email == payload.email))).scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash or ""):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if payload.role and user.role != payload.role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Designation mismatch: this account is registered as '{user.role}', not '{payload.role}'.",
        )

    token = create_access_token(user)
    return LoginResponse(access_token=token, user=UserSummary.model_validate(user))


@router.get("/profile")
async def get_full_profile(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    base = {
        "id": str(current_user.id),
        "full_name": current_user.full_name,
        "email": current_user.email,
        "role": current_user.role,
        "designation": current_user.designation,
        "department": current_user.department,
        "identifier_code": current_user.identifier_code,
        "phone": current_user.phone,
        "avatar_url": current_user.avatar_url,
        "qualification": current_user.qualification,
        "experience_years": current_user.experience_years,
        "office_room": current_user.office_room,
        "specialization": current_user.specialization,
        "joined_date": current_user.joined_date.isoformat() if current_user.joined_date else None,
    }

    if current_user.role == "teacher":
        classes = (
            await db.execute(select(ClassroomCourse).where(ClassroomCourse.teacher_id == current_user.id))
        ).scalars().all()
        session_count = (
            await db.execute(select(func.count(AttendanceSession.id)).where(AttendanceSession.teacher_id == current_user.id))
        ).scalar() or 0
        accepted_count = (
            await db.execute(
                select(func.count(AttendanceSession.id)).where(
                    AttendanceSession.teacher_id == current_user.id,
                    AttendanceSession.teacher_accepted == True,
                )
            )
        ).scalar() or 0
        pending_enquiries = (
            await db.execute(
                select(func.count(AttendanceEnquiry.id)).where(
                    AttendanceEnquiry.teacher_id == current_user.id,
                    AttendanceEnquiry.status == "pending",
                )
            )
        ).scalar() or 0

        assigned = []
        for c in classes:
            enrolled = (
                await db.execute(select(func.count(ClassEnrollment.id)).where(ClassEnrollment.class_id == c.id))
            ).scalar() or 0
            assigned.append({
                "id": str(c.id),
                "course_code": c.course_code,
                "course_name": c.course_name,
                "room_number": c.room_number,
                "camera_id": c.camera_id,
                "schedule_label": c.schedule_label,
                "semester": c.semester,
                "department": c.department,
                "enrolled_students": enrolled,
            })

        base["teacher_details"] = {
            "total_classes_assigned": len(classes),
            "sessions_conducted": session_count,
            "sessions_accepted": accepted_count,
            "pending_enquiries": pending_enquiries,
            "assigned_classes": assigned,
        }

    elif current_user.role == "student":
        enrollments = (
            await db.execute(
                select(ClassroomCourse)
                .join(ClassEnrollment, ClassEnrollment.class_id == ClassroomCourse.id)
                .where(ClassEnrollment.student_id == current_user.id)
            )
        ).scalars().all()

        records = (
            await db.execute(
                select(AttendanceRecord, AttendanceSession, ClassroomCourse)
                .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
                .join(ClassroomCourse, AttendanceSession.class_id == ClassroomCourse.id)
                .where(AttendanceRecord.student_id == current_user.id)
                .order_by(AttendanceSession.session_date.desc(), AttendanceRecord.check_in_time.desc())
                .limit(30)
            )
        ).all()

        face_count = (
            await db.execute(select(func.count(FaceEmbedding.id)).where(FaceEmbedding.student_id == current_user.id))
        ).scalar() or 0

        present_count = sum(1 for r, _, _ in records if r.status in ("present", "late"))
        total_records = len(records)

        base["student_details"] = {
            "face_enrolled": face_count > 0,
            "enrolled_angles": face_count,
            "enrolled_courses_count": len(enrollments),
            "classes_attended": present_count,
            "total_sessions_logged": total_records,
            "overall_percentage": round((present_count / total_records) * 100, 1) if total_records else 100.0,
            "recent_entries": [
                {
                    "record_id": str(rec.id),
                    "session_id": str(sess.id),
                    "course_code": course.course_code,
                    "course_name": course.course_name,
                    "session_date": sess.session_date.isoformat(),
                    "period_label": sess.period_label,
                    "status": rec.status,
                    "check_in_time": rec.check_in_time.isoformat(),
                    "confidence_score": round(rec.confidence_score, 3),
                    "verification_method": rec.verification_method,
                }
                for rec, sess, course in records
            ],
        }

    else:
        total_users = (await db.execute(select(func.count(User.id)))).scalar() or 0
        total_teachers = (await db.execute(select(func.count(User.id)).where(User.role == "teacher"))).scalar() or 0
        total_students = (await db.execute(select(func.count(User.id)).where(User.role == "student"))).scalar() or 0
        total_classes = (await db.execute(select(func.count(ClassroomCourse.id)))).scalar() or 0
        pending_approvals = (
            await db.execute(
                select(func.count(StudentApprovalRequest.id)).where(
                    StudentApprovalRequest.status == "pending_admin_approval"
                )
            )
        ).scalar() or 0
        base["admin_details"] = {
            "total_users": total_users,
            "total_teachers": total_teachers,
            "total_students": total_students,
            "total_classes": total_classes,
            "pending_approvals": pending_approvals,
            "authority_level": "Full Institutional Governance & Approval",
        }

    return base
