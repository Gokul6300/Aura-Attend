import json
from datetime import datetime, timezone
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text
import redis.asyncio as aioredis

from app.core.config import settings
from app.core.database import get_db
from app.core.redis_client import get_redis
from app.core.security import require_roles, verify_worker_key
from app.models.models import (
    User, ClassroomCourse, ClassEnrollment, AttendanceSession, AttendanceRecord, AuditLog
)
from app.schemas.schemas import (
    StartSessionRequest, AIIngestRequest, PresenceHeartbeatRequest,
    ManualAttendancePatch, ManualMarkStudentRequest, TeacherAcceptanceRequest
)

router = APIRouter(prefix="/api/sessions", tags=["Attendance Sessions & AI Ingest"])


@router.get("/class/{class_id}")
async def list_class_sessions(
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
            raise HTTPException(status_code=403, detail="Not authorized for this class.")

    sessions = (
        await db.execute(
            select(AttendanceSession)
            .where(AttendanceSession.class_id == class_id)
            .order_by(AttendanceSession.session_date.desc(), AttendanceSession.started_at.desc())
        )
    ).scalars().all()

    out = []
    for s in sessions:
        recs = (
            await db.execute(select(AttendanceRecord).where(AttendanceRecord.session_id == s.id))
        ).scalars().all()
        out.append({
            "id": str(s.id),
            "class_id": str(s.class_id),
            "camera_id": s.camera_id,
            "session_date": s.session_date.isoformat(),
            "slot_number": s.slot_number,
            "period_label": s.period_label,
            "status": s.status,
            "teacher_accepted": s.teacher_accepted,
            "accepted_at": s.accepted_at.isoformat() if s.accepted_at else None,
            "present_count": sum(1 for r in recs if r.status in ("present", "late")),
            "absent_count": sum(1 for r in recs if r.status == "absent"),
            "review_count": sum(1 for r in recs if r.status == "needs_review"),
        })
    return out


@router.get("/{session_id}/records")
async def get_session_records(
    session_id: UUID,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
):
    sess = (await db.execute(select(AttendanceSession).where(AttendanceSession.id == session_id))).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")
    if current_user.role == "teacher" and sess.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this session.")

    enrolled_students = (
        await db.execute(
            select(User)
            .join(ClassEnrollment, ClassEnrollment.student_id == User.id)
            .where(ClassEnrollment.class_id == sess.class_id)
            .order_by(User.identifier_code.asc())
        )
    ).scalars().all()

    existing_records = (
        await db.execute(
            select(AttendanceRecord, User)
            .join(User, AttendanceRecord.student_id == User.id)
            .where(AttendanceRecord.session_id == session_id)
            .order_by(AttendanceRecord.check_in_time.desc())
        )
    ).all()

    # Check Redis for who is actively in-frame right now (TTL 10s set by worker heartbeats)
    live_in_frame = set()
    if sess.status == "live":
        for r, _ in existing_records:
            flag = await redis.get(f"presence:in_frame:{session_id}:{r.student_id}")
            if flag == "1":
                live_in_frame.add(str(r.student_id))

    rec_by_student = {str(r.student_id): r for r, _ in existing_records}
    records_list = [
        {
            "id": str(r.id),
            "student_id": str(u.id),
            "student_name": u.full_name,
            "identifier_code": u.identifier_code,
            "status": r.status,
            "check_in_time": r.check_in_time.isoformat(),
            "last_seen_time": (r.last_seen_time or r.check_in_time).isoformat() if r.check_in_time else None,
            "presence_seconds": int(r.presence_seconds or 0),
            "presence_intervals": r.presence_intervals or [],
            "in_frame": str(u.id) in live_in_frame,
            "confidence_score": round(r.confidence_score, 3),
            "liveness_score": round(r.liveness_score, 3),
            "verification_method": r.verification_method,
            "snapshot_b64": r.snapshot_b64,
        }
        for r, u in existing_records
    ]

    roster = []
    for stu in enrolled_students:
        r = rec_by_student.get(str(stu.id))
        roster.append({
            "student_id": str(stu.id),
            "student_name": stu.full_name,
            "identifier_code": stu.identifier_code,
            "record_id": str(r.id) if r else None,
            "status": r.status if r else "not_detected",
            "check_in_time": r.check_in_time.isoformat() if r else None,
            "last_seen_time": (r.last_seen_time or r.check_in_time).isoformat() if r else None,
            "presence_seconds": int(r.presence_seconds or 0) if r else 0,
            "presence_intervals": (r.presence_intervals or []) if r else [],
            "in_frame": str(stu.id) in live_in_frame,
            "confidence_score": round(r.confidence_score, 3) if r else 0.0,
            "verification_method": r.verification_method if r else None,
        })

    return {
        "session": {
            "id": str(sess.id),
            "class_id": str(sess.class_id),
            "camera_id": sess.camera_id,
            "session_date": sess.session_date.isoformat(),
            "slot_number": sess.slot_number,
            "period_label": sess.period_label,
            "status": sess.status,
            "teacher_accepted": sess.teacher_accepted,
            "accepted_at": sess.accepted_at.isoformat() if sess.accepted_at else None,
        },
        "records": records_list,
        "roster": roster,
    }


@router.post("/start")
async def start_attendance_session(
    payload: StartSessionRequest,
    current_user: User = Depends(require_roles(["teacher"])),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
):
    course = (
        await db.execute(
            select(ClassroomCourse).where(
                ClassroomCourse.id == payload.class_id,
                ClassroomCourse.teacher_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=403, detail="You are not assigned as the teacher for this class.")

    slot_num = max(1, min(6, int(payload.slot_number or 1)))
    session = AttendanceSession(
        class_id=course.id,
        teacher_id=current_user.id,
        camera_id=course.camera_id,
        slot_number=slot_num,
        period_label=payload.period_label,
        status="live",
        teacher_accepted=False,
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)

    await redis.setex(f"camera:active_session:{course.camera_id}", 7200, str(session.id))
    return {
        "session_id": str(session.id),
        "camera_id": course.camera_id,
        "slot_number": session.slot_number,
        "status": session.status,
        "course_code": course.course_code,
        "period_label": session.period_label,
    }


@router.post("/{session_id}/stop")
async def stop_attendance_session(
    session_id: UUID,
    current_user: User = Depends(require_roles(["teacher"])),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
):
    sess = (
        await db.execute(
            select(AttendanceSession).where(
                AttendanceSession.id == session_id,
                AttendanceSession.teacher_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=403, detail="Session not found or unauthorized.")

    if not sess.teacher_accepted:
        sess.status = "pending_teacher_acceptance"
    sess.ended_at = datetime.now(timezone.utc)
    await redis.delete(f"camera:active_session:{sess.camera_id}")
    await db.commit()
    return {"status": sess.status, "session_id": str(sess.id)}


@router.post("/ai-ingest")
async def ingest_ai_detection(
    payload: AIIngestRequest,
    _: None = Depends(verify_worker_key),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
):
    if len(payload.embedding) != 512:
        raise HTTPException(status_code=400, detail="Expected 512-D embedding.")

    vector_str = "[" + ",".join(f"{x:.6f}" for x in payload.embedding) + "]"
    query = text(
        """
        SELECT fe.student_id, u.full_name, u.identifier_code,
               1 - (fe.embedding <=> CAST(:vec AS vector)) AS similarity
        FROM face_embeddings fe
        JOIN users u ON u.id = fe.student_id
        ORDER BY fe.embedding <=> CAST(:vec AS vector)
        LIMIT 1
        """
    )
    row = (await db.execute(query, {"vec": vector_str})).first()
    if not row:
        return {"matched": False, "tier": "no_enrolled_faces"}

    student_id, full_name, usn, similarity = row
    similarity = float(similarity)

    if similarity >= settings.SIMILARITY_HIGH_THRESHOLD:
        tier = "high"
        rec_status = "present"
        snapshot = None
    elif similarity >= settings.SIMILARITY_REVIEW_THRESHOLD:
        tier = "medium_review"
        rec_status = "needs_review"
        snapshot = payload.snapshot_b64
    else:
        return {"matched": False, "tier": "low_ignored", "similarity": round(similarity, 3)}

    if not payload.commit_record:
        return {
            "matched": True,
            "committed": False,
            "student_id": str(student_id),
            "student_name": full_name,
            "identifier_code": usn,
            "tier": tier,
            "similarity": similarity,
        }

    existing = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.session_id == payload.session_id,
                AttendanceRecord.student_id == student_id,
            )
        )
    ).scalar_one_or_none()

    now_utc = datetime.now(timezone.utc)
    now_iso = now_utc.isoformat()
    if not existing:
        record = AttendanceRecord(
            session_id=payload.session_id,
            student_id=student_id,
            status=rec_status,
            check_in_time=now_utc,
            last_seen_time=now_utc,
            presence_seconds=1,
            presence_intervals=[{"start": now_iso, "end": now_iso}],
            confidence_score=similarity,
            liveness_score=payload.liveness_score,
            camera_id=payload.camera_id,
            verification_method="ai_auto",
            snapshot_b64=snapshot,
        )
        db.add(record)
        await db.commit()
        await db.refresh(record)
    else:
        record = existing

    await redis.setex(f"presence:in_frame:{payload.session_id}:{student_id}", 10, "1")

    event_payload = {
        "event": "attendance_detected",
        "id": str(record.id),
        "record_id": str(record.id),
        "student_id": str(student_id),
        "student_name": full_name,
        "identifier_code": usn,
        "status": record.status,
        "tier": tier,
        "confidence_score": round(similarity, 3),
        "liveness_score": round(payload.liveness_score, 3),
        "check_in_time": record.check_in_time.isoformat(),
        "last_seen_time": (record.last_seen_time or record.check_in_time).isoformat(),
        "presence_seconds": int(record.presence_seconds or 1),
        "presence_intervals": record.presence_intervals or [{"start": now_iso, "end": now_iso}],
        "in_frame": True,
        "verification_method": record.verification_method,
        "snapshot_b64": snapshot,
    }
    await redis.publish(f"session:events:{payload.session_id}", json.dumps(event_payload))
    return {
        "matched": True,
        "committed": True,
        "student_id": str(student_id),
        "student_name": full_name,
        "identifier_code": usn,
        "tier": tier,
        "similarity": similarity,
    }


@router.post("/presence-heartbeat")
async def update_student_presence(
    payload: PresenceHeartbeatRequest,
    _: None = Depends(verify_worker_key),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
):
    """Persists real-time frame presence duration & from-to intervals and broadcasts over WebSocket."""
    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.session_id == payload.session_id,
                AttendanceRecord.student_id == payload.student_id,
            )
        )
    ).scalar_one_or_none()
    if not rec:
        return {"updated": False, "reason": "record_not_found"}

    try:
        last_dt = datetime.fromisoformat(payload.last_seen_at.replace("Z", "+00:00"))
    except Exception:
        last_dt = datetime.now(timezone.utc)

    intervals_json = [{"start": iv.start, "end": iv.end} for iv in payload.intervals]
    rec.last_seen_time = last_dt
    rec.presence_seconds = max(int(rec.presence_seconds or 0), int(payload.presence_seconds))
    rec.presence_intervals = intervals_json
    rec.updated_at = datetime.now(timezone.utc)
    await db.commit()

    in_frame_key = f"presence:in_frame:{payload.session_id}:{payload.student_id}"
    if payload.in_frame:
        await redis.setex(in_frame_key, 10, "1")
    else:
        await redis.delete(in_frame_key)

    event_payload = {
        "event": "presence_update",
        "record_id": str(rec.id),
        "student_id": str(payload.student_id),
        "in_frame": payload.in_frame,
        "check_in_time": rec.check_in_time.isoformat(),
        "last_seen_time": last_dt.isoformat(),
        "presence_seconds": rec.presence_seconds,
        "presence_intervals": intervals_json,
    }
    await redis.publish(f"session:events:{payload.session_id}", json.dumps(event_payload))
    return {"updated": True, "presence_seconds": rec.presence_seconds, "in_frame": payload.in_frame}


@router.patch("/{session_id}/records/{record_id}")
async def teacher_manual_override(
    session_id: UUID,
    record_id: UUID,
    payload: ManualAttendancePatch,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    sess = (await db.execute(select(AttendanceSession).where(AttendanceSession.id == session_id))).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")
    if current_user.role == "teacher" and sess.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this class session.")

    rec = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.id == record_id,
                AttendanceRecord.session_id == session_id,
            )
        )
    ).scalar_one_or_none()
    if not rec:
        raise HTTPException(status_code=404, detail="Attendance record not found.")

    old_status = rec.status
    rec.status = payload.status
    rec.verification_method = "teacher_approved_review" if old_status == "needs_review" else "manual_override"
    rec.verified_by = current_user.id
    rec.snapshot_b64 = None
    rec.updated_at = datetime.now(timezone.utc)

    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role=current_user.role,
        action="attendance_manual_override",
        entity_type="attendance_record",
        entity_id=rec.id,
        details={"old_status": old_status, "new_status": payload.status, "reason": payload.reason},
    ))
    await db.commit()
    return {"status": "updated", "record_id": str(rec.id), "new_status": rec.status}


@router.post("/{session_id}/mark-manual")
async def mark_student_manually(
    session_id: UUID,
    payload: ManualMarkStudentRequest,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    sess = (await db.execute(select(AttendanceSession).where(AttendanceSession.id == session_id))).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")
    if current_user.role == "teacher" and sess.teacher_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized for this session.")

    existing = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.session_id == session_id,
                AttendanceRecord.student_id == payload.student_id,
            )
        )
    ).scalar_one_or_none()

    if existing:
        existing.status = payload.status
        existing.verification_method = "manual_override"
        existing.verified_by = current_user.id
        existing.snapshot_b64 = None
        existing.updated_at = datetime.now(timezone.utc)
        rec = existing
    else:
        now_utc = datetime.now(timezone.utc)
        rec = AttendanceRecord(
            session_id=session_id,
            student_id=payload.student_id,
            status=payload.status,
            check_in_time=now_utc,
            last_seen_time=now_utc,
            presence_seconds=0,
            presence_intervals=[],
            confidence_score=1.0 if payload.status == "present" else 0.0,
            liveness_score=1.0 if payload.status == "present" else 0.0,
            camera_id=sess.camera_id,
            verification_method="manual_override",
            verified_by=current_user.id,
        )
        db.add(rec)

    await db.flush()
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role=current_user.role,
        action="attendance_manual_mark",
        entity_type="attendance_record",
        entity_id=rec.id,
        details={"status": payload.status, "reason": payload.reason},
    ))
    await db.commit()
    return {"status": "saved", "record_id": str(rec.id), "student_status": rec.status}


@router.post("/{session_id}/accept")
async def teacher_accept_period_attendance(
    session_id: UUID,
    payload: TeacherAcceptanceRequest,
    current_user: User = Depends(require_roles(["teacher"])),
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
):
    sess = (
        await db.execute(
            select(AttendanceSession).where(
                AttendanceSession.id == session_id,
                AttendanceSession.teacher_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if not sess:
        raise HTTPException(status_code=403, detail="Only the period's assigned teacher can accept attendance.")

    enrolled = (
        await db.execute(select(ClassEnrollment.student_id).where(ClassEnrollment.class_id == sess.class_id))
    ).scalars().all()
    existing_sids = set(
        (await db.execute(select(AttendanceRecord.student_id).where(AttendanceRecord.session_id == session_id))).scalars().all()
    )
    now_utc = datetime.now(timezone.utc)
    for sid in enrolled:
        if sid not in existing_sids:
            db.add(AttendanceRecord(
                session_id=session_id,
                student_id=sid,
                status="absent",
                check_in_time=now_utc,
                last_seen_time=now_utc,
                presence_seconds=0,
                presence_intervals=[],
                confidence_score=0.0,
                liveness_score=0.0,
                camera_id=sess.camera_id,
                verification_method="session_finalize",
                verified_by=current_user.id,
            ))

    sess.teacher_accepted = True
    sess.status = "finalized"
    sess.accepted_at = now_utc
    sess.ended_at = sess.ended_at or now_utc
    sess.teacher_notes = payload.teacher_notes

    await redis.delete(f"camera:active_session:{sess.camera_id}")
    db.add(AuditLog(
        actor_id=current_user.id,
        actor_role="teacher",
        action="period_attendance_accepted",
        entity_type="attendance_session",
        entity_id=sess.id,
        details={"period_label": sess.period_label, "notes": payload.teacher_notes},
    ))
    await db.commit()
    return {"status": "finalized", "teacher_accepted": True, "accepted_at": sess.accepted_at.isoformat()}
