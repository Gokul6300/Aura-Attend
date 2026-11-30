from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func

from app.core.database import get_db
from app.core.security import get_current_user, require_roles
from app.models.models import (
    User, ClassroomCourse, ClassEnrollment, FaceEmbedding, AttendanceRecord, AttendanceSession, AuditLog
)
from app.schemas.schemas import ClassCreateRequest

router = APIRouter(prefix="/api/classes", tags=["Classes"])


@router.get("/my-classes")
async def list_accessible_classes(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role == "teacher":
        stmt = (
            select(ClassroomCourse, User)
            .join(User, ClassroomCourse.teacher_id == User.id)
            .where(ClassroomCourse.teacher_id == current_user.id)
            .order_by(ClassroomCourse.semester.desc(), ClassroomCourse.course_code.asc())
        )
    elif current_user.role == "student":
        stmt = (
            select(ClassroomCourse, User)
            .join(User, ClassroomCourse.teacher_id == User.id)
            .join(ClassEnrollment, ClassEnrollment.class_id == ClassroomCourse.id)
            .where(ClassEnrollment.student_id == current_user.id)
            .order_by(ClassroomCourse.semester.desc(), ClassroomCourse.course_code.asc())
        )
    else:
        stmt = (
            select(ClassroomCourse, User)
            .join(User, ClassroomCourse.teacher_id == User.id)
            .order_by(ClassroomCourse.semester.desc(), ClassroomCourse.course_code.asc())
        )

    rows = (await db.execute(stmt)).all()
    response = []
    for c, teacher in rows:
        enrolled_count = (
            await db.execute(select(func.count(ClassEnrollment.id)).where(ClassEnrollment.class_id == c.id))
        ).scalar() or 0
        sessions_count = (
            await db.execute(select(func.count(AttendanceSession.id)).where(AttendanceSession.class_id == c.id))
        ).scalar() or 0
        response.append({
            "id": str(c.id),
            "course_code": c.course_code,
            "course_name": c.course_name,
            "department": c.department,
            "semester": c.semester,
            "academic_year": c.academic_year,
            "slot_type": c.slot_type,
            "room_number": c.room_number,
            "camera_id": c.camera_id,
            "schedule_label": c.schedule_label,
            "teacher_id": str(c.teacher_id),
            "teacher_name": teacher.full_name,
            "enrolled_students": enrolled_count,
            "sessions_count": sessions_count,
        })
    return response


@router.post("")
async def create_class(
    payload: ClassCreateRequest,
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    existing = (
        await db.execute(
            select(ClassroomCourse).where(
                ClassroomCourse.course_code == payload.course_code,
                ClassroomCourse.slot_type == payload.slot_type,
                ClassroomCourse.semester == payload.semester,
            )
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail="This course + slot type already exists in that semester.")

    teacher = (
        await db.execute(select(User).where(User.id == payload.teacher_id, User.role == "teacher"))
    ).scalar_one_or_none()
    if not teacher:
        raise HTTPException(status_code=404, detail="Assigned teacher not found.")

    course = ClassroomCourse(**payload.model_dump())
    db.add(course)
    await db.flush()
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="admin",
        action="class_created",
        entity_type="class",
        entity_id=course.id,
        details={"course_code": course.course_code, "slot_type": course.slot_type, "teacher": teacher.full_name},
    ))
    await db.commit()
    return {"id": str(course.id), "course_code": course.course_code, "status": "created"}


@router.get("/{class_id}/students")
async def get_class_students(
    class_id: UUID,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role == "teacher":
        course = (
            await db.execute(
                select(ClassroomCourse).where(
                    ClassroomCourse.id == class_id,
                    ClassroomCourse.teacher_id == current_user.id,
                )
            )
        ).scalar_one_or_none()
        if not course:
            raise HTTPException(status_code=403, detail="Access denied for this class.")

    students = (
        await db.execute(
            select(User)
            .join(ClassEnrollment, ClassEnrollment.student_id == User.id)
            .where(ClassEnrollment.class_id == class_id)
            .order_by(User.identifier_code.asc())
        )
    ).scalars().all()

    total_sessions = (
        await db.execute(select(func.count(AttendanceSession.id)).where(AttendanceSession.class_id == class_id))
    ).scalar() or 0

    result = []
    for s in students:
        face_cnt = (
            await db.execute(select(func.count(FaceEmbedding.id)).where(FaceEmbedding.student_id == s.id))
        ).scalar() or 0
        attended = (
            await db.execute(
                select(func.count(AttendanceRecord.id))
                .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
                .where(
                    AttendanceSession.class_id == class_id,
                    AttendanceRecord.student_id == s.id,
                    AttendanceRecord.status.in_(["present", "late"]),
                )
            )
        ).scalar() or 0
        pct = round((attended / total_sessions) * 100, 1) if total_sessions else 100.0
        result.append({
            "id": str(s.id),
            "full_name": s.full_name,
            "email": s.email,
            "identifier_code": s.identifier_code,
            "department": s.department,
            "avatar_url": s.avatar_url,
            "face_enrolled": face_cnt > 0,
            "enrolled_angles": face_cnt,
            "classes_attended": attended,
            "total_sessions": total_sessions,
            "attendance_percentage": pct,
        })
    return result
