from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.core.database import get_db
from app.core.security import require_roles, hash_password
from app.models.models import (
    User, ClassroomCourse, AttendanceSession, AttendanceRecord,
    StudentApprovalRequest, AuditLog
)
from app.schemas.schemas import TeacherCreateRequest, PhotoUpdateRequest

router = APIRouter(prefix="/api/admin", tags=["Admin Superior Governance"])


@router.get("/teachers")
async def list_all_teachers(
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    teachers = (
        await db.execute(select(User).where(User.role == "teacher").order_by(User.full_name.asc()))
    ).scalars().all()

    out = []
    for t in teachers:
        classes = (
            await db.execute(select(ClassroomCourse).where(ClassroomCourse.teacher_id == t.id))
        ).scalars().all()
        total_sessions = (
            await db.execute(select(func.count(AttendanceSession.id)).where(AttendanceSession.teacher_id == t.id))
        ).scalar() or 0
        accepted_sessions = (
            await db.execute(
                select(func.count(AttendanceSession.id)).where(
                    AttendanceSession.teacher_id == t.id,
                    AttendanceSession.teacher_accepted == True,
                )
            )
        ).scalar() or 0
        rec_total = (
            await db.execute(
                select(func.count(AttendanceRecord.id))
                .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
                .where(AttendanceSession.teacher_id == t.id)
            )
        ).scalar() or 0
        rec_present = (
            await db.execute(
                select(func.count(AttendanceRecord.id))
                .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
                .where(
                    AttendanceSession.teacher_id == t.id,
                    AttendanceRecord.status.in_(["present", "late"]),
                )
            )
        ).scalar() or 0

        out.append({
            "id": str(t.id),
            "full_name": t.full_name,
            "email": t.email,
            "identifier_code": t.identifier_code,
            "designation": t.designation,
            "department": t.department,
            "phone": t.phone,
            "avatar_url": t.avatar_url,
            "qualification": t.qualification,
            "experience_years": t.experience_years,
            "office_room": t.office_room,
            "specialization": t.specialization,
            "classes_count": len(classes),
            "assigned_courses": [f"{c.course_code} ({c.room_number})" for c in classes],
            "sessions_conducted": total_sessions,
            "sessions_accepted": accepted_sessions,
            "acceptance_rate": round((accepted_sessions / total_sessions) * 100, 1) if total_sessions else 100.0,
            "avg_turnout_pct": round((rec_present / rec_total) * 100, 1) if rec_total else 0.0,
        })
    return out


@router.post("/teachers")
async def create_teacher(
    payload: TeacherCreateRequest,
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    if (await db.execute(select(User).where(User.email == payload.email))).scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered.")
    if (await db.execute(select(User).where(User.identifier_code == payload.identifier_code))).scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Employee ID already registered.")

    teacher = User(
        full_name=payload.full_name,
        email=payload.email,
        password_hash=hash_password(payload.password or "password123"),
        role="teacher",
        designation=payload.designation,
        department=payload.department,
        identifier_code=payload.identifier_code,
        phone=payload.phone,
        qualification=payload.qualification,
        experience_years=payload.experience_years,
        office_room=payload.office_room,
        specialization=payload.specialization,
        avatar_url=payload.avatar_url,
    )
    db.add(teacher)
    await db.flush()
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="admin",
        action="teacher_created",
        entity_type="user",
        entity_id=teacher.id,
        details={"name": teacher.full_name, "emp_id": teacher.identifier_code},
    ))
    await db.commit()
    return {"status": "created", "teacher_id": str(teacher.id), "full_name": teacher.full_name}


@router.patch("/users/{user_id}/photo")
async def update_user_photo(
    user_id: UUID,
    payload: PhotoUpdateRequest,
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    user.avatar_url = payload.avatar_url
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="admin",
        action="user_photo_updated",
        entity_type="user",
        entity_id=user.id,
        details={"target_user": user.full_name, "has_photo": bool(payload.avatar_url)},
    ))
    await db.commit()
    return {"status": "updated", "user_id": str(user.id), "avatar_url": user.avatar_url}


@router.get("/sessions")
async def list_all_campus_sessions(
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(AttendanceSession, ClassroomCourse, User)
            .join(ClassroomCourse, AttendanceSession.class_id == ClassroomCourse.id)
            .join(User, AttendanceSession.teacher_id == User.id)
            .order_by(AttendanceSession.session_date.desc(), AttendanceSession.started_at.desc())
            .limit(60)
        )
    ).all()

    out = []
    for sess, course, teacher in rows:
        recs = (
            await db.execute(select(AttendanceRecord).where(AttendanceRecord.session_id == sess.id))
        ).scalars().all()
        out.append({
            "id": str(sess.id),
            "class_id": str(course.id),
            "course_code": course.course_code,
            "course_name": course.course_name,
            "room_number": course.room_number,
            "camera_id": sess.camera_id,
            "teacher_name": teacher.full_name,
            "session_date": sess.session_date.isoformat(),
            "period_label": sess.period_label,
            "status": sess.status,
            "teacher_accepted": sess.teacher_accepted,
            "present_count": sum(1 for r in recs if r.status in ("present", "late")),
            "absent_count": sum(1 for r in recs if r.status == "absent"),
            "review_count": sum(1 for r in recs if r.status == "needs_review"),
            "total_records": len(recs),
        })
    return out


@router.get("/analytics")
async def get_campus_analytics(
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    total_students = (await db.execute(select(func.count(User.id)).where(User.role == "student"))).scalar() or 0
    total_teachers = (await db.execute(select(func.count(User.id)).where(User.role == "teacher"))).scalar() or 0
    total_classes = (await db.execute(select(func.count(ClassroomCourse.id)))).scalar() or 0
    total_sessions = (await db.execute(select(func.count(AttendanceSession.id)))).scalar() or 0
    live_sessions = (
        await db.execute(select(func.count(AttendanceSession.id)).where(AttendanceSession.status == "live"))
    ).scalar() or 0
    pending_approvals = (
        await db.execute(
            select(func.count(StudentApprovalRequest.id)).where(
                StudentApprovalRequest.status == "pending_admin_approval"
            )
        )
    ).scalar() or 0

    all_records = (
        await db.execute(
            select(AttendanceRecord, AttendanceSession, ClassroomCourse, User)
            .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
            .join(ClassroomCourse, AttendanceSession.class_id == ClassroomCourse.id)
            .join(User, AttendanceRecord.student_id == User.id)
            .order_by(AttendanceSession.session_date.asc())
        )
    ).all()

    total_rec = len(all_records)
    present_rec = sum(1 for r, _, _, _ in all_records if r.status in ("present", "late"))
    campus_avg = round((present_rec / total_rec) * 100, 1) if total_rec else 100.0

    by_course = {}
    by_student = {}
    by_month = {}
    for rec, sess, course, stu in all_records:
        is_p = 1 if rec.status in ("present", "late") else 0
        c_entry = by_course.setdefault(course.course_code, {"label": course.course_code, "course_id": str(course.id), "course_code": course.course_code, "course_name": course.course_name, "present": 0, "total": 0})
        c_entry["present"] += is_p
        c_entry["total"] += 1

        s_entry = by_student.setdefault(str(stu.id), {"id": str(stu.id), "full_name": stu.full_name, "identifier_code": stu.identifier_code, "department": stu.department, "present": 0, "total": 0})
        s_entry["present"] += is_p
        s_entry["total"] += 1

        m_key = sess.session_date.strftime("%b %Y")
        m_entry = by_month.setdefault(m_key, {"month": m_key, "present": 0, "total": 0})
        m_entry["present"] += is_p
        m_entry["total"] += 1

    course_chart = [
        {**v, "percentage": round((v["present"] / v["total"]) * 100, 1) if v["total"] else 0}
        for v in by_course.values()
    ]
    monthly_chart = [
        {"label": v["month"], "percentage": round((v["present"] / v["total"]) * 100, 1) if v["total"] else 0}
        for v in by_month.values()
    ]
    student_rankings = sorted(
        [
            {**v, "percentage": round((v["present"] / v["total"]) * 100, 1) if v["total"] else 100.0}
            for v in by_student.values()
        ],
        key=lambda x: x["percentage"],
    )

    return {
        "kpis": {
            "total_students": total_students,
            "total_teachers": total_teachers,
            "total_classes": total_classes,
            "total_sessions": total_sessions,
            "live_sessions": live_sessions,
            "pending_approvals": pending_approvals,
            "campus_avg_attendance": campus_avg,
        },
        "course_breakdown": course_chart,
        "monthly_trend": monthly_chart,
        "student_attendance_list": student_rankings,
        "low_attendance_alerts": [s for s in student_rankings if s["percentage"] < 75.0],
    }
