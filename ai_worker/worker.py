import base64
import json
import logging
import threading
import time
from datetime import datetime, timezone
from typing import Dict, Optional
import cv2
import httpx
import redis

from config import settings
from pipeline.ingestion import CameraStreamWorker, enhance_classroom_lighting
from pipeline.detector import FaceDetector
from pipeline.tracker import MultiFaceTracker
from pipeline.liveness import PassiveLivenessDetector
from pipeline.recognizer import ArcFaceRecognizer
from pipeline.dedup import RedisDeduplicator
from pipeline.stream_server import start_stream_server

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s")
logger = logging.getLogger("ai_worker")

ABSENCE_GAP_SECONDS = 6.0
HEARTBEAT_INTERVAL_SEC = 2.0


def encode_crop_b64(crop, quality: int = 68) -> str:
    if crop is None or crop.size == 0:
        return ""
    _, buf = cv2.imencode(".jpg", crop, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    return base64.b64encode(buf.tobytes()).decode("utf-8")


def ts_to_iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()


def fmt_mmss(total_seconds: int) -> str:
    sec = max(0, int(total_seconds))
    hrs, rem = divmod(sec, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}:{mins:02d}:{secs:02d}"
    return f"{mins:02d}:{secs:02d}"


class AttendanceAIOrchestrator:
    def __init__(self, start_cameras: bool = True):
        self.redis = redis.Redis.from_url(settings.REDIS_URL, decode_responses=True)
        self.http = httpx.Client(
            base_url=settings.BACKEND_API_URL,
            headers={"X-Worker-Key": settings.WORKER_API_KEY},
            timeout=6.0,
        )
        self._inference_lock = threading.Lock()
        self.recognizer = ArcFaceRecognizer(pack_name=settings.INSIGHTFACE_PACK)
        self.detector = FaceDetector(
            yolo_model_path=settings.YOLO_MODEL_PATH,
            conf_threshold=settings.DETECTION_CONFIDENCE,
            min_face_size=settings.MIN_FACE_SIZE_PX,
            min_blur_variance=settings.MIN_BLUR_VARIANCE,
        )
        self.liveness = PassiveLivenessDetector(
            onnx_path=settings.LIVENESS_ONNX_PATH,
            threshold=settings.LIVENESS_THRESHOLD,
        )
        self.dedup = RedisDeduplicator(
            redis_client=self.redis,
            cooldown_seconds=settings.DEDUP_COOLDOWN_SECONDS,
            required_frames=settings.CONSENSUS_REQUIRED_FRAMES,
            consensus_window_seconds=settings.CONSENSUS_WINDOW_SECONDS,
        )

        self.cameras: Dict[str, CameraStreamWorker] = {}
        self.trackers: Dict[str, MultiFaceTracker] = {}
        self._last_session_by_cam: Dict[str, str] = {}
        self._last_frame_ts: Dict[str, float] = {}
        self._presence: Dict[str, Dict[str, dict]] = {}

        if start_cameras:
            for cam_id, source in settings.parsed_cameras().items():
                self.cameras[cam_id] = CameraStreamWorker(
                    camera_id=cam_id,
                    source=source,
                    redis_client=self.redis,
                    target_fps=20,
                )
                self.trackers[cam_id] = MultiFaceTracker()

    def get_active_session(self, camera_id: str) -> Optional[str]:
        try:
            return self.redis.get(f"camera:active_session:{camera_id}")
        except Exception:
            return None

    def extract_faces_from_frame(self, frame) -> dict:
        """Fast single-pass face extraction for mobile camera scanning."""
        t0 = time.perf_counter()
        h, w = frame.shape[:2]
        if max(h, w) > 640:
            scale = 640.0 / max(h, w)
            frame = cv2.resize(frame, (int(w * scale), int(h * scale)))
            h, w = frame.shape[:2]

        ai_frame = enhance_classroom_lighting(frame)
        with self._inference_lock:
            detections = self.detector.detect(ai_frame, insightface_app=self.recognizer.app)

        faces_out = []
        for det in detections:
            x1, y1, x2, y2 = det.bbox
            bbox_norm = [
                round(max(0.0, x1 / float(w)), 4),
                round(max(0.0, y1 / float(h)), 4),
                round(min(1.0, x2 / float(w)), 4),
                round(min(1.0, y2 / float(h)), 4),
            ]
            is_live, liveness_score = self.liveness.verify(det.crop)
            embedding = None
            crop_b64 = ""
            if is_live:
                if det.embedding is not None:
                    embedding = det.embedding
                else:
                    with self._inference_lock:
                        embedding = self.recognizer.extract_embedding(det.crop)
                crop_b64 = encode_crop_b64(det.crop, quality=65)

            faces_out.append({
                "bbox_norm": bbox_norm,
                "is_live": bool(is_live),
                "liveness_score": round(float(liveness_score), 3),
                "embedding": embedding,
                "crop_b64": crop_b64,
            })

        return {
            "worker_ms": int((time.perf_counter() - t0) * 1000),
            "faces_count": len(faces_out),
            "faces": faces_out,
        }

    def enroll_student_embedding(self, student_id: str, pose_label: str, embedding: list) -> Optional[dict]:
        try:
            resp = self.http.post(
                "/api/students/enroll-embedding-worker",
                json={"student_id": student_id, "pose_label": pose_label, "embedding": embedding},
            )
            if resp.status_code == 200:
                return resp.json()
            logger.error("Enrollment backend error %s: %s", resp.status_code, resp.text)
        except Exception as exc:
            logger.error("Enrollment call failed: %s", exc)
        return None

    def _submit_embedding_match(
        self,
        session_id: str,
        camera_id: str,
        embedding: list,
        liveness_score: float,
        crop,
        commit_record: bool = False,
    ) -> Optional[dict]:
        payload = {
            "session_id": session_id,
            "camera_id": camera_id,
            "embedding": embedding,
            "liveness_score": liveness_score,
            "snapshot_b64": encode_crop_b64(crop),
            "commit_record": commit_record,
        }
        try:
            resp = self.http.post("/api/sessions/ai-ingest", json=payload)
            if resp.status_code == 200:
                return resp.json()
        except Exception as exc:
            logger.error("Backend match call failed: %s", exc)
        return None

    def _send_presence_heartbeat(self, session_id: str, student_id: str, camera_id: str, entry: dict) -> None:
        intervals = list(entry["closed_intervals"])
        total_sec = float(entry["completed_seconds"])
        if entry["in_frame"]:
            active_dur = max(1.0, entry["last_seen_ts"] - entry["interval_start_ts"])
            total_sec += active_dur
            intervals.append({
                "start": ts_to_iso(entry["interval_start_ts"]),
                "end": ts_to_iso(entry["last_seen_ts"]),
            })

        payload = {
            "session_id": session_id,
            "student_id": student_id,
            "camera_id": camera_id,
            "in_frame": entry["in_frame"],
            "first_seen_at": ts_to_iso(entry["first_seen_ts"]),
            "last_seen_at": ts_to_iso(entry["last_seen_ts"]),
            "presence_seconds": max(1, int(round(total_sec))),
            "intervals": intervals,
        }
        try:
            self.http.post("/api/sessions/presence-heartbeat", json=payload)
            entry["last_synced_ts"] = time.time()
        except Exception as exc:
            logger.debug("Presence heartbeat skipped: %s", exc)

    def _record_student_seen(self, session_id: str, student_id: str, student_name: str, camera_id: str, now: float) -> int:
        sess_map = self._presence.setdefault(session_id, {})
        entry = sess_map.get(student_id)
        if entry is None:
            entry = {
                "student_name": student_name,
                "first_seen_ts": now,
                "last_seen_ts": now,
                "interval_start_ts": now,
                "completed_seconds": 0.0,
                "closed_intervals": [],
                "in_frame": True,
                "last_synced_ts": 0.0,
            }
            sess_map[student_id] = entry
            self._send_presence_heartbeat(session_id, student_id, camera_id, entry)
        elif not entry["in_frame"]:
            entry["in_frame"] = True
            entry["interval_start_ts"] = now
            entry["last_seen_ts"] = now
            self._send_presence_heartbeat(session_id, student_id, camera_id, entry)
        else:
            entry["last_seen_ts"] = now
            if now - entry["last_synced_ts"] >= HEARTBEAT_INTERVAL_SEC:
                self._send_presence_heartbeat(session_id, student_id, camera_id, entry)

        live_total = entry["completed_seconds"] + max(1.0, now - entry["interval_start_ts"])
        return int(round(live_total))

    def _check_departed_students(self, session_id: str, camera_id: str, seen_ids: set, now: float) -> None:
        sess_map = self._presence.get(session_id)
        if not sess_map:
            return
        for sid, entry in sess_map.items():
            if entry["in_frame"] and sid not in seen_ids:
                if now - entry["last_seen_ts"] >= ABSENCE_GAP_SECONDS:
                    dur = max(1.0, entry["last_seen_ts"] - entry["interval_start_ts"])
                    entry["completed_seconds"] += dur
                    entry["closed_intervals"].append({
                        "start": ts_to_iso(entry["interval_start_ts"]),
                        "end": ts_to_iso(entry["last_seen_ts"]),
                    })
                    entry["in_frame"] = False
                    self._send_presence_heartbeat(session_id, sid, camera_id, entry)

    def _flush_session_presence(self, session_id: str, camera_id: str) -> None:
        sess_map = self._presence.pop(session_id, None)
        if not sess_map:
            return
        for sid, entry in sess_map.items():
            if entry["in_frame"]:
                dur = max(1.0, entry["last_seen_ts"] - entry["interval_start_ts"])
                entry["completed_seconds"] += dur
                entry["closed_intervals"].append({
                    "start": ts_to_iso(entry["interval_start_ts"]),
                    "end": ts_to_iso(entry["last_seen_ts"]),
                })
                entry["in_frame"] = False
                self._send_presence_heartbeat(session_id, sid, camera_id, entry)

    def run_forever(self) -> None:
        for cam in self.cameras.values():
            cam.start()

        start_stream_server(self, port=settings.WORKER_HTTP_PORT)
        logger.info("AI Worker active for cameras: %s (HTTP port %d)", list(self.cameras.keys()), settings.WORKER_HTTP_PORT)

        try:
            while True:
                now = time.time()
                for cam_id, cam_worker in self.cameras.items():
                    session_id = self.get_active_session(cam_id)
                    prev_session = self._last_session_by_cam.get(cam_id)
                    if session_id != prev_session:
                        if prev_session:
                            self._flush_session_presence(prev_session, cam_id)
                        self.trackers[cam_id].reset()
                        self._last_session_by_cam[cam_id] = session_id or ""

                    frame, ts = cam_worker.read_latest()
                    if frame is None or ts == self._last_frame_ts.get(cam_id):
                        if session_id:
                            self._check_departed_students(session_id, cam_id, set(), now)
                        continue
                    self._last_frame_ts[cam_id] = ts

                    ai_frame = enhance_classroom_lighting(frame)
                    with self._inference_lock:
                        detections = self.detector.detect(ai_frame, insightface_app=self.recognizer.app)
                    tracks = self.trackers[cam_id].update([d.bbox for d in detections])

                    overlays = []
                    seen_student_ids = set()

                    for det, track in zip(detections, tracks):
                        box_color = (240, 190, 60)
                        label = f"Track #{track.track_id} | Scanning..."

                        if track.verified_student_id and session_id:
                            sid = track.verified_student_id
                            sname = track.verified_label
                            seen_student_ids.add(sid)
                            total_sec = self._record_student_seen(session_id, sid, sname, cam_id, now)
                            box_color = (110, 230, 120)
                            label = f"{sname} | {fmt_mmss(total_sec)}"
                        elif session_id:
                            is_live, liveness_score = self.liveness.verify(det.crop)
                            if not is_live:
                                box_color = (85, 85, 245)
                                label = f"SPOOF BLOCKED ({liveness_score:.2f})"
                                try:
                                    self.redis.publish(
                                        f"session:events:{session_id}",
                                        json.dumps({
                                            "event": "spoof_blocked",
                                            "camera_id": cam_id,
                                            "liveness_score": round(liveness_score, 3),
                                        }),
                                    )
                                except Exception:
                                    pass
                            else:
                                with self._inference_lock:
                                    embedding = det.embedding or self.recognizer.extract_embedding(det.crop)
                                if embedding:
                                    probe = self._submit_embedding_match(
                                        session_id=session_id,
                                        camera_id=cam_id,
                                        embedding=embedding,
                                        liveness_score=liveness_score,
                                        crop=det.crop,
                                        commit_record=False,
                                    )
                                    if probe and probe.get("matched") and probe.get("student_id"):
                                        sid = probe["student_id"]
                                        sname = probe.get("student_name", "Student")
                                        sim = probe.get("similarity", 0.0)
                                        tier = probe.get("tier", "high")
                                        if self.dedup.is_on_cooldown(session_id, sid):
                                            self.trackers[cam_id].mark_verified(track.track_id, sid, sname)
                                            seen_student_ids.add(sid)
                                            total_sec = self._record_student_seen(session_id, sid, sname, cam_id, now)
                                            box_color = (110, 230, 120)
                                            label = f"{sname} | {fmt_mmss(total_sec)}"
                                        elif self.dedup.record_frame_hit(session_id, sid):
                                            self._submit_embedding_match(
                                                session_id=session_id,
                                                camera_id=cam_id,
                                                embedding=embedding,
                                                liveness_score=liveness_score,
                                                crop=det.crop,
                                                commit_record=True,
                                            )
                                            self.trackers[cam_id].mark_verified(track.track_id, sid, sname)
                                            seen_student_ids.add(sid)
                                            total_sec = self._record_student_seen(session_id, sid, sname, cam_id, now)
                                            logger.info("Confirmed %s in session %s (tier=%s, sim=%.2f)", sname, session_id, tier, sim)
                                            box_color = (110, 230, 120) if tier == "high" else (60, 190, 250)
                                            label = f"{sname} | {fmt_mmss(total_sec)}"
                                        else:
                                            box_color = (240, 190, 60)
                                            label = f"{sname} (Confirming...)"
                                    else:
                                        label = "Unrecognized (Enroll Face)"
                        else:
                            label = "Face Detected (Live Preview)"

                        overlays.append((det.bbox, label, box_color))

                    if session_id:
                        self._check_departed_students(session_id, cam_id, seen_student_ids, now)

                    cam_worker.set_overlays(overlays, session_id, len(detections))

                time.sleep(0.22)
        except KeyboardInterrupt:
            logger.info("Shutting down AI Worker...")
            for cam_id, prev_sess in list(self._last_session_by_cam.items()):
                if prev_sess:
                    self._flush_session_presence(prev_sess, cam_id)
        finally:
            for cam in self.cameras.values():
                cam.stop()


if __name__ == "__main__":
    AttendanceAIOrchestrator().run_forever()
