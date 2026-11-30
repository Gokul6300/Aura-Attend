import csv
import io
import re
import time
from collections import defaultdict
from typing import Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
import redis.asyncio as aioredis
from fpdf import FPDF

from app.core.database import get_db
from app.core.redis_client import get_redis
from app.core.security import require_roles
from app.models.models import (
    User, ClassroomCourse, ClassEnrollment, AttendanceSession, AttendanceRecord,
    AuditLog, FaceEmbedding, AttendanceEnquiry
)

router = APIRouter(prefix="/api/analytics", tags=["Reports & Analytics"])


def _parse_sem_number(sem_label: str) -> int:
    m = re.search(r"(\d+)", sem_label or "")
    return int(m.group(1)) if m else 0


def _fmt_duration(seconds: int) -> str:
    sec = max(0, int(seconds or 0))
    hrs, rem = divmod(sec, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}h {mins:02d}m {secs:02d}s"
    return f"{mins:02d}m {secs:02d}s"


@router.get("/camera-health")
async def get_camera_health(
    current_user: User = Depends(require_roles(["admin", "teacher"])),
    redis: aioredis.Redis = Depends(get_redis),
    db: AsyncSession = Depends(get_db),
):
    courses = (await db.execute(select(ClassroomCourse))).scalars().all()
    seen_cams = {}
    for c in courses:
        if c.camera_id not in seen_cams:
            seen_cams[c.camera_id] = {
                "camera_id": c.camera_id,
                "room_number": c.room_number,
                "course_code": c.course_code,
                "course_name": c.course_name,
                "status": "offline",
                "fps": "0.0",
                "faces_detected": "0",
                "error": "No heartbeat from AI Worker. Run `python worker.py`.",
                "active_session_id": None,
            }

    now_ts = int(time.time())
    for cam_id, info in seen_cams.items():
        hb = await redis.hgetall(f"camera:health:{cam_id}")
        active_sess = await redis.get(f"camera:active_session:{cam_id}")
        info["active_session_id"] = active_sess
        if hb:
            last_seen = int(hb.get("last_seen", "0"))
            age = now_ts - last_seen
            info["status"] = hb.get("status", "offline") if age <= 25 else "offline"
            info["fps"] = hb.get("fps", "0.0")
            info["faces_detected"] = hb.get("faces_detected", "0")
            info["error"] = hb.get("error", "") if age <= 25 else "Heartbeat stale (>25s)"
            info["last_seen_age_sec"] = age

    return {"cameras": list(seen_cams.values())}


@router.get("/teacher/overview")
async def teacher_overview_analytics(
    current_user: User = Depends(require_roles(["teacher"])),
    db: AsyncSession = Depends(get_db),
):
    sessions = (
        await db.execute(
            select(AttendanceSession, ClassroomCourse)
            .join(ClassroomCourse, AttendanceSession.class_id == ClassroomCourse.id)
            .where(AttendanceSession.teacher_id == current_user.id)
            .order_by(AttendanceSession.session_date.asc())
        )
    ).all()

    trend = []
    pending_reviews = 0
    for sess, course in sessions:
        recs = (await db.execute(select(AttendanceRecord).where(AttendanceRecord.session_id == sess.id))).scalars().all()
        total = len(recs)
        present = sum(1 for r in recs if r.status in ("present", "late"))
        pending_reviews += sum(1 for r in recs if r.status == "needs_review")
        trend.append({
            "label": f"{sess.session_date.strftime('%b %d')} ({course.course_code})",
            "percentage": round((present / total) * 100, 1) if total else 0,
            "present": present,
            "total": total,
        })

    pending_enquiries = (
        await db.execute(
            select(func.count(AttendanceEnquiry.id)).where(
                AttendanceEnquiry.teacher_id == current_user.id,
                AttendanceEnquiry.status == "pending",
            )
        )
    ).scalar() or 0

    return {
        "session_trend": trend[-10:],
        "total_sessions": len(sessions),
        "pending_reviews": pending_reviews,
        "pending_enquiries": pending_enquiries,
    }


@router.get("/student/me")
async def student_full_analytics(
    semester: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles(["student"])),
    db: AsyncSession = Depends(get_db),
):
    enrolled_rows = (
        await db.execute(
            select(ClassroomCourse, User)
            .join(ClassEnrollment, ClassEnrollment.class_id == ClassroomCourse.id)
            .join(User, ClassroomCourse.teacher_id == User.id)
            .where(ClassEnrollment.student_id == current_user.id)
        )
    ).all()

    course_by_id = {c.id: (c, t) for c, t in enrolled_rows}
    enrolled_class_ids = list(course_by_id.keys())

    face_cnt = (
        await db.execute(select(func.count(FaceEmbedding.id)).where(FaceEmbedding.student_id == current_user.id))
    ).scalar() or 0

    enquired_session_ids = set(
        (
            await db.execute(
                select(AttendanceEnquiry.session_id).where(AttendanceEnquiry.student_id == current_user.id)
            )
        ).scalars().all()
    )

    all_sessions = []
    if enrolled_class_ids:
        all_sessions = (
            await db.execute(
                select(AttendanceSession)
                .where(AttendanceSession.class_id.in_(enrolled_class_ids))
                .order_by(AttendanceSession.session_date.desc(), AttendanceSession.slot_number.asc())
            )
        ).scalars().all()

    student_records = (
        await db.execute(
            select(AttendanceRecord).where(AttendanceRecord.student_id == current_user.id)
        )
    ).scalars().all()
    rec_by_session = {r.session_id: r for r in student_records}

    sem_stats = {}
    for c, _ in enrolled_rows:
        sem_key = c.semester or "5th Sem"
        if sem_key not in sem_stats:
            sem_num = _parse_sem_number(sem_key)
            ay = c.academic_year or "2026-27 - Odd"
            sem_stats[sem_key] = {
                "semester": sem_key,
                "semester_number": sem_num,
                "academic_year": ay,
                "label": f"Semester - {sem_num} ({ay})" if sem_num else f"{sem_key} ({ay})",
                "present_slots": 0,
                "absent_slots": 0,
                "pending_slots": 0,
                "no_attendance_slots": 0,
                "total_slots": 0,
            }

    for sess in all_sessions:
        c, _ = course_by_id[sess.class_id]
        sem_key = c.semester or "5th Sem"
        st_bucket = sem_stats[sem_key]
        rec = rec_by_session.get(sess.id)
        if rec is None:
            st_bucket["no_attendance_slots"] += 1
        elif rec.status in ("present", "late"):
            st_bucket["present_slots"] += 1
            st_bucket["total_slots"] += 1
        elif rec.status == "absent":
            st_bucket["absent_slots"] += 1
            st_bucket["total_slots"] += 1
        elif rec.status == "needs_review":
            st_bucket["pending_slots"] += 1

    semesters_list = []
    for s in sorted(sem_stats.values(), key=lambda x: x["semester_number"], reverse=True):
        pct = round((s["present_slots"] / s["total_slots"]) * 100, 2) if s["total_slots"] else 0.0
        semesters_list.append({**s, "percentage": pct})

    available_sems = [s["semester"] for s in semesters_list]
    selected_sem = semester if (semester and semester in available_sems) else (available_sems[0] if available_sems else "5th Sem")
    selected_sem_meta = next((s for s in semesters_list if s["semester"] == selected_sem), None)

    sem_classes = sorted(
        [(c, t) for c, t in enrolled_rows if (c.semester or "5th Sem") == selected_sem],
        key=lambda pair: (pair[0].course_code, pair[0].slot_type),
    )

    course_rows_map = {}
    for c, t in sem_classes:
        course_rows_map[c.id] = {
            "class_id": str(c.id),
            "course_code": c.course_code,
            "course_name": c.course_name,
            "slot_type": c.slot_type or "Theory",
            "teacher_name": t.full_name,
            "conducted": 0,
            "present": 0,
            "absent": 0,
            "total": 0,
        }

    by_week = defaultdict(lambda: {"present": 0, "total": 0})
    by_month = defaultdict(lambda: {"present": 0, "total": 0})
    absent_days = []
    entry_logs = []
    date_matrix_map = {}

    for sess in all_sessions:
        c, teacher = course_by_id[sess.class_id]
        if (c.semester or "5th Sem") != selected_sem:
            continue

        rec = rec_by_session.get(sess.id)
        d_iso = sess.session_date.isoformat()
        day_entry = date_matrix_map.setdefault(
            d_iso,
            {
                "date_iso": d_iso,
                "date_display": sess.session_date.strftime("%d-%b-%y"),
                "day_short": sess.session_date.strftime("%a"),
                "slots": {
                    str(n): {"slot": n, "code": "-", "course_code": None, "course_name": None, "slot_type": None, "status": None, "session_id": None}
                    for n in range(1, 7)
                },
            },
        )

        slot_num = max(1, min(6, int(sess.slot_number or 1)))
        slot_key = str(slot_num)

        if rec is None:
            cell_code = "NA"
            cell_status = "no_attendance"
        elif rec.status in ("present", "late"):
            cell_code = "P"
            cell_status = rec.status
            course_rows_map[c.id]["conducted"] += 1
            course_rows_map[c.id]["total"] += 1
            course_rows_map[c.id]["present"] += 1
        elif rec.status == "absent":
            cell_code = "A"
            cell_status = "absent"
            course_rows_map[c.id]["conducted"] += 1
            course_rows_map[c.id]["total"] += 1
            course_rows_map[c.id]["absent"] += 1
            absent_days.append({
                "record_id": str(rec.id),
                "session_id": str(sess.id),
                "session_date": d_iso,
                "date_display": sess.session_date.strftime("%d-%b-%y"),
                "day_short": sess.session_date.strftime("%a"),
                "slot_number": slot_num,
                "period_label": sess.period_label,
                "course_code": c.course_code,
                "course_name": c.course_name,
                "slot_type": c.slot_type or "Theory",
                "teacher_name": teacher.full_name,
                "already_enquired": sess.id in enquired_session_ids,
            })
        else:
            cell_code = "NA"
            cell_status = "needs_review"

        day_entry["slots"][slot_key] = {
            "slot": slot_num,
            "code": cell_code,
            "course_code": c.course_code,
            "course_name": c.course_name,
            "slot_type": c.slot_type or "Theory",
            "status": cell_status,
            "session_id": str(sess.id),
            "check_in_time": rec.check_in_time.isoformat() if rec else None,
            "last_seen_time": (rec.last_seen_time or rec.check_in_time).isoformat() if rec else None,
            "presence_seconds": int(rec.presence_seconds or 0) if rec else 0,
        }

        if rec and rec.status in ("present", "late", "absent"):
            is_p = 1 if rec.status in ("present", "late") else 0
            _, iso_week, _ = sess.session_date.isocalendar()
            wk_label = f"W{iso_week} ({sess.session_date.strftime('%b')})"
            by_week[wk_label]["present"] += is_p
            by_week[wk_label]["total"] += 1

            mo_label = sess.session_date.strftime("%b %Y")
            by_month[mo_label]["present"] += is_p
            by_month[mo_label]["total"] += 1

            entry_logs.append({
                "record_id": str(rec.id),
                "session_id": str(sess.id),
                "course_code": c.course_code,
                "course_name": c.course_name,
                "slot_type": c.slot_type or "Theory",
                "slot_number": slot_num,
                "session_date": d_iso,
                "period_label": sess.period_label,
                "check_in_time": rec.check_in_time.isoformat(),
                "last_seen_time": (rec.last_seen_time or rec.check_in_time).isoformat(),
                "presence_seconds": int(rec.presence_seconds or 0),
                "presence_intervals": rec.presence_intervals or [],
                "status": rec.status,
                "confidence_score": round(rec.confidence_score, 3),
                "liveness_score": round(rec.liveness_score, 3),
                "verification_method": rec.verification_method,
            })

    course_breakdown = []
    for idx, row in enumerate(course_rows_map.values(), start=1):
        pct = round((row["present"] / row["conducted"]) * 100, 2) if row["conducted"] else 0.0
        course_breakdown.append({**row, "sr": idx, "percentage": pct})

    total_slots = selected_sem_meta["total_slots"] if selected_sem_meta else 0
    present_slots = selected_sem_meta["present_slots"] if selected_sem_meta else 0
    absent_slots = selected_sem_meta["absent_slots"] if selected_sem_meta else 0
    pending_slots = selected_sem_meta["pending_slots"] if selected_sem_meta else 0
    no_att_slots = selected_sem_meta["no_attendance_slots"] if selected_sem_meta else 0
    all_scheduled = total_slots + pending_slots + no_att_slots
    present_pct = round((present_slots / total_slots) * 100, 2) if total_slots else 0.0

    daily_slot_matrix = [
        {
            "date_iso": v["date_iso"],
            "date_display": v["date_display"],
            "day_short": v["day_short"],
            "slots": [v["slots"][str(n)] for n in range(1, 7)],
        }
        for _, v in sorted(date_matrix_map.items(), key=lambda kv: kv[0], reverse=True)
    ]

    weekly_chart = [
        {"label": k, "percentage": round((v["present"] / v["total"]) * 100, 1), "attended": v["present"], "total": v["total"]}
        for k, v in reversed(list(by_week.items()))
    ]
    monthly_chart = [
        {"label": k, "percentage": round((v["present"] / v["total"]) * 100, 1), "attended": v["present"], "total": v["total"]}
        for k, v in reversed(list(by_month.items()))
    ]

    return {
        "selected_semester": selected_sem,
        "selected_semester_meta": selected_sem_meta,
        "semesters": semesters_list,
        "slot_summary": {
            "total_slots": total_slots,
            "all_scheduled_slots": all_scheduled,
            "present_slots": present_slots,
            "absent_slots": absent_slots,
            "pending_slots": pending_slots,
            "no_attendance_slots": no_att_slots,
            "present_percentage": present_pct,
        },
        "overall_percentage": present_pct,
        "classes_attended": present_slots,
        "total_sessions": total_slots,
        "face_enrolled": face_cnt > 0,
        "enrolled_angles": face_cnt,
        "course_breakdown": course_breakdown,
        "absent_days": absent_days,
        "daily_slot_matrix": daily_slot_matrix,
        "weekly_analytics": weekly_chart,
        "monthly_analytics": monthly_chart,
        "entry_logs": entry_logs,
    }


async def _build_class_report_data(class_id: UUID, db: AsyncSession):
    row = (
        await db.execute(
            select(ClassroomCourse, User)
            .join(User, ClassroomCourse.teacher_id == User.id)
            .where(ClassroomCourse.id == class_id)
        )
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Class not found.")
    course, teacher = row

    sessions = (
        await db.execute(
            select(AttendanceSession)
            .where(AttendanceSession.class_id == class_id)
            .order_by(AttendanceSession.session_date.asc())
        )
    ).scalars().all()

    students = (
        await db.execute(
            select(User)
            .join(ClassEnrollment, ClassEnrollment.student_id == User.id)
            .where(ClassEnrollment.class_id == class_id)
            .order_by(User.identifier_code.asc())
        )
    ).scalars().all()

    total_sessions = len(sessions)
    student_rows = []
    for stu in students:
        recs = (
            await db.execute(
                select(AttendanceRecord)
                .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
                .where(AttendanceSession.class_id == class_id, AttendanceRecord.student_id == stu.id)
            )
        ).scalars().all()
        present_cnt = sum(1 for r in recs if r.status in ("present", "late"))
        absent_cnt = max(0, total_sessions - present_cnt)
        pct = round((present_cnt / total_sessions) * 100, 1) if total_sessions else 100.0
        student_rows.append({
            "usn": stu.identifier_code,
            "full_name": stu.full_name,
            "email": stu.email,
            "present": present_cnt,
            "absent": absent_cnt,
            "total": total_sessions,
            "percentage": pct,
            "standing": "Eligible" if pct >= 75.0 else "Below 75%",
        })

    avg_pct = round(sum(s["percentage"] for s in student_rows) / len(student_rows), 1) if student_rows else 0.0
    return {
        "institution": "AuraAttend Smart Campus Academic Portal",
        "course_code": course.course_code,
        "course_name": f"{course.course_name} ({course.slot_type})",
        "department": course.department,
        "semester": course.semester or "5th Sem",
        "room_number": course.room_number,
        "teacher_name": teacher.full_name,
        "teacher_designation": teacher.designation or "Faculty",
        "total_sessions": total_sessions,
        "average_attendance": avg_pct,
        "students": student_rows,
    }


@router.get("/report/class/{class_id}/preview")
async def preview_class_monthly_report(
    class_id: UUID,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role == "teacher":
        course = (
            await db.execute(
                select(ClassroomCourse).where(ClassroomCourse.id == class_id, ClassroomCourse.teacher_id == current_user.id)
            )
        ).scalar_one_or_none()
        if not course:
            raise HTTPException(status_code=403, detail="Access denied for this class.")
    return await _build_class_report_data(class_id, db)


@router.get("/export/class/{class_id}/pdf")
async def export_class_attendance_pdf(
    class_id: UUID,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role == "teacher":
        course = (
            await db.execute(
                select(ClassroomCourse).where(ClassroomCourse.id == class_id, ClassroomCourse.teacher_id == current_user.id)
            )
        ).scalar_one_or_none()
        if not course:
            raise HTTPException(status_code=403, detail="Access denied for this class.")

    data = await _build_class_report_data(class_id, db)
    pdf = FPDF()
    pdf.add_page()
    pdf.set_auto_page_break(auto=True, margin=15)

    pdf.set_fill_color(17, 18, 24)
    pdf.rect(0, 0, 210, 34, style="F")
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 16)
    pdf.set_xy(14, 9)
    pdf.cell(0, 8, "AuraAttend - Monthly Attendance Report", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_x(14)
    pdf.cell(0, 6, f"{data['course_code']} - {data['course_name']}  |  Dept: {data['department']} ({data['semester']})", ln=True)

    pdf.ln(14)
    pdf.set_text_color(30, 30, 40)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(95, 7, f"Faculty: {data['teacher_name']} ({data['teacher_designation']})")
    pdf.cell(95, 7, f"Room: {data['room_number']}", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.cell(95, 7, f"Total Periods Conducted: {data['total_sessions']}")
    pdf.cell(95, 7, f"Class Average Attendance: {data['average_attendance']}%", ln=True)
    pdf.ln(5)

    pdf.set_fill_color(99, 102, 241)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 9)
    widths = [32, 56, 22, 22, 24, 34]
    for w, h in zip(widths, ["USN / ID", "Student Name", "Present", "Absent", "Attendance %", "Standing"]):
        pdf.cell(w, 8, h, border=1, fill=True, align="C")
    pdf.ln()

    pdf.set_font("Helvetica", "", 9)
    pdf.set_text_color(30, 30, 40)
    for idx, s in enumerate(data["students"]):
        fill = idx % 2 == 1
        pdf.set_fill_color(242, 244, 248)
        pdf.cell(widths[0], 8, str(s["usn"]), border=1, fill=fill)
        pdf.cell(widths[1], 8, str(s["full_name"])[:28], border=1, fill=fill)
        pdf.cell(widths[2], 8, str(s["present"]), border=1, fill=fill, align="C")
        pdf.cell(widths[3], 8, str(s["absent"]), border=1, fill=fill, align="C")
        pdf.cell(widths[4], 8, f"{s['percentage']}%", border=1, fill=fill, align="C")
        pdf.cell(widths[5], 8, str(s["standing"]), border=1, fill=fill, align="C")
        pdf.ln()

    return Response(
        content=bytes(pdf.output()),
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=Attendance_Report_{data['course_code']}.pdf"},
    )


@router.get("/export/student/me/pdf")
async def export_student_personal_pdf(
    semester: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles(["student"])),
    db: AsyncSession = Depends(get_db),
):
    data = await student_full_analytics(semester=semester, current_user=current_user, db=db)
    sem_label = data["selected_semester_meta"]["label"] if data.get("selected_semester_meta") else data["selected_semester"]
    summary = data["slot_summary"]

    pdf = FPDF()
    pdf.add_page()
    pdf.set_auto_page_break(auto=True, margin=15)

    pdf.set_fill_color(17, 18, 24)
    pdf.rect(0, 0, 210, 34, style="F")
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 15)
    pdf.set_xy(14, 8)
    pdf.cell(0, 8, f"AuraAttend - Attendance Summary ({sem_label})", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_x(14)
    pdf.cell(0, 6, f"{current_user.full_name}  |  USN: {current_user.identifier_code}  |  {current_user.department}", ln=True)

    pdf.ln(14)
    pdf.set_text_color(30, 30, 40)
    pdf.set_font("Helvetica", "B", 10)
    pdf.cell(
        0,
        7,
        f"Total Slots: {summary['total_slots']}   |   Present: {summary['present_slots']}   |   Absent: {summary['absent_slots']}   |   Present %: {summary['present_percentage']}%",
        ln=True,
    )
    pdf.ln(4)

    pdf.set_fill_color(99, 102, 241)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font("Helvetica", "B", 9)
    widths = [12, 24, 78, 20, 18, 18, 22]
    for w, h in zip(widths, ["Sr.", "Slot Type", "Course", "Conducted", "Present", "Absent", "Att. %"]):
        pdf.cell(w, 8, h, border=1, fill=True, align="C")
    pdf.ln()

    pdf.set_font("Helvetica", "", 8.5)
    pdf.set_text_color(30, 30, 40)
    for idx, c in enumerate(data["course_breakdown"]):
        fill = idx % 2 == 1
        pdf.set_fill_color(242, 244, 248)
        pdf.cell(widths[0], 7.5, str(c["sr"]), border=1, fill=fill, align="C")
        pdf.cell(widths[1], 7.5, str(c["slot_type"]), border=1, fill=fill, align="C")
        pdf.cell(widths[2], 7.5, f"{c['course_code']} - {c['course_name']}"[:42], border=1, fill=fill)
        pdf.cell(widths[3], 7.5, str(c["conducted"]), border=1, fill=fill, align="C")
        pdf.cell(widths[4], 7.5, str(c["present"]), border=1, fill=fill, align="C")
        pdf.cell(widths[5], 7.5, str(c["absent"]), border=1, fill=fill, align="C")
        pdf.cell(widths[6], 7.5, f"{c['percentage']}%", border=1, fill=fill, align="C")
        pdf.ln()

    pdf.set_font("Helvetica", "B", 9)
    pdf.set_fill_color(230, 232, 245)
    pdf.cell(widths[0] + widths[1] + widths[2], 8, "Total", border=1, fill=True, align="R")
    pdf.cell(widths[3], 8, str(summary["total_slots"]), border=1, fill=True, align="C")
    pdf.cell(widths[4], 8, str(summary["present_slots"]), border=1, fill=True, align="C")
    pdf.cell(widths[5], 8, str(summary["absent_slots"]), border=1, fill=True, align="C")
    pdf.cell(widths[6], 8, f"{summary['present_percentage']}%", border=1, fill=True, align="C")
    pdf.ln()

    safe_sem = re.sub(r"[^A-Za-z0-9]+", "_", data["selected_semester"])
    return Response(
        content=bytes(pdf.output()),
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=Attendance_{current_user.identifier_code}_{safe_sem}.pdf"},
    )


@router.get("/export/class/{class_id}/csv")
async def export_class_attendance_csv(
    class_id: UUID,
    current_user: User = Depends(require_roles(["teacher", "admin"])),
    db: AsyncSession = Depends(get_db),
):
    if current_user.role == "teacher":
        course = (
            await db.execute(
                select(ClassroomCourse).where(ClassroomCourse.id == class_id, ClassroomCourse.teacher_id == current_user.id)
            )
        ).scalar_one_or_none()
        if not course:
            raise HTTPException(status_code=403, detail="Access denied for this class.")

    rows = (
        await db.execute(
            select(AttendanceRecord, AttendanceSession, User)
            .join(AttendanceSession, AttendanceRecord.session_id == AttendanceSession.id)
            .join(User, AttendanceRecord.student_id == User.id)
            .where(AttendanceSession.class_id == class_id)
            .order_by(AttendanceSession.session_date.desc(), AttendanceRecord.check_in_time.asc())
        )
    ).all()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([
        "Session Date", "Slot", "Period", "Teacher Accepted", "Student USN",
        "Student Name", "Status", "First Seen (From)", "Last Seen (To)",
        "Time in Frame", "Confidence", "Method"
    ])
    for rec, sess, student in rows:
        last_seen = rec.last_seen_time or rec.check_in_time
        writer.writerow([
            sess.session_date.isoformat(),
            f"Slot {sess.slot_number}",
            sess.period_label,
            "Yes" if sess.teacher_accepted else "Pending",
            student.identifier_code,
            student.full_name,
            rec.status,
            rec.check_in_time.isoformat(),
            last_seen.isoformat() if last_seen else "",
            _fmt_duration(rec.presence_seconds),
            round(rec.confidence_score, 3),
            rec.verification_method,
        ])

    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=attendance_{class_id}.csv"},
    )


@router.get("/audit-logs")
async def list_audit_logs(
    current_user: User = Depends(require_roles(["admin"])),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(AuditLog, User)
            .outerjoin(User, AuditLog.actor_id == User.id)
            .order_by(AuditLog.created_at.desc())
            .limit(80)
        )
    ).all()
    return [
        {
            "id": str(l.id),
            "actor_name": u.full_name if u else "System",
            "actor_role": l.actor_role,
            "action": l.action,
            "entity_type": l.entity_type,
            "details": l.details,
            "created_at": l.created_at.isoformat(),
        }
        for l, u in rows
    ]
