import os
import time
import threading
import logging
from typing import List, Optional, Tuple
import cv2
import numpy as np
import redis

logger = logging.getLogger("ingestion")
os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = "rtsp_transport;tcp|stimeout;5000000"


def enhance_classroom_lighting(frame: np.ndarray) -> np.ndarray:
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    l_chan, a_chan, b_chan = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    l_enhanced = clahe.apply(l_chan)
    merged = cv2.merge((l_enhanced, a_chan, b_chan))
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)


class CameraStreamWorker:
    def __init__(self, camera_id: str, source: str, redis_client: redis.Redis, target_fps: int = 20):
        self.camera_id = camera_id
        self.source = int(source) if source.isdigit() else source
        self.redis = redis_client
        self.frame_interval = 1.0 / max(target_fps, 15)

        self._cap: Optional[cv2.VideoCapture] = None
        self._lock = threading.Lock()
        self._latest_frame: Optional[np.ndarray] = None
        self._latest_ts: float = 0.0

        self._overlays: List[Tuple[Tuple[int, int, int, int], str, Tuple[int, int, int]]] = []
        self._active_session: Optional[str] = None

        self.status: str = "initializing"
        self.last_error: str = ""
        self.fps: float = 0.0
        self.faces_detected: int = 0
        self._running = False
        self._thread: Optional[threading.Thread] = None

    def start(self) -> None:
        self._running = True
        self._thread = threading.Thread(target=self._capture_loop, daemon=True)
        self._thread.start()
        logger.info("Started camera worker %s -> %s", self.camera_id, self.source)

    def stop(self) -> None:
        self._running = False
        if self._thread:
            self._thread.join(timeout=3.0)
        if self._cap:
            self._cap.release()

    def _open_capture(self) -> bool:
        if self._cap:
            self._cap.release()
        if isinstance(self.source, int):
            self._cap = cv2.VideoCapture(self.source, cv2.CAP_MSMF)
            if not self._cap.isOpened():
                self._cap = cv2.VideoCapture(self.source)
            self._cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
            self._cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
            self._cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
            self._cap.set(cv2.CAP_PROP_FPS, 30)
        else:
            self._cap = cv2.VideoCapture(self.source, cv2.CAP_FFMPEG)
        self._cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        return self._cap.isOpened()

    def _emit_heartbeat(self, status: str, error: str = "") -> None:
        self.status = status
        self.last_error = error
        try:
            self.redis.hset(
                f"camera:health:{self.camera_id}",
                mapping={
                    "camera_id": self.camera_id,
                    "status": status,
                    "last_seen": str(int(time.time())),
                    "fps": f"{self.fps:.1f}",
                    "faces_detected": str(self.faces_detected),
                    "error": error,
                },
            )
            self.redis.expire(f"camera:health:{self.camera_id}", 30)
        except Exception:
            pass

    def _capture_loop(self) -> None:
        backoff = 1.0
        while self._running:
            if not self._open_capture():
                err = f"Cannot open camera source '{self.source}'. Check webcam permissions or RTSP URL."
                logger.warning("Camera %s offline: %s", self.camera_id, err)
                self._emit_heartbeat("offline", err)
                time.sleep(backoff)
                backoff = min(backoff * 2.0, 15.0)
                continue

            backoff = 1.0
            self._emit_heartbeat("online", "")
            last_hb = time.time()
            fps_frames = 0
            fps_window_start = time.time()

            while self._running and self._cap and self._cap.isOpened():
                ok, frame = self._cap.read()
                if not ok or frame is None:
                    self._emit_heartbeat("reconnecting", "Stream dropped; attempting reconnect.")
                    break

                now = time.time()
                fps_frames += 1
                if now - fps_window_start >= 1.0:
                    self.fps = fps_frames / (now - fps_window_start)
                    fps_frames = 0
                    fps_window_start = now

                with self._lock:
                    self._latest_frame = frame
                    self._latest_ts = now

                if now - last_hb >= 3.0:
                    self._emit_heartbeat("online", "")
                    last_hb = now

                time.sleep(0.01)

    def read_latest(self) -> Tuple[Optional[np.ndarray], float]:
        with self._lock:
            if self._latest_frame is None:
                return None, 0.0
            return self._latest_frame.copy(), self._latest_ts

    def set_overlays(
        self,
        overlays: List[Tuple[Tuple[int, int, int, int], str, Tuple[int, int, int]]],
        active_session: Optional[str],
        faces_count: int = 0,
    ) -> None:
        self.faces_detected = faces_count
        with self._lock:
            self._overlays = overlays
            self._active_session = active_session

    def read_annotated(self) -> Optional[np.ndarray]:
        with self._lock:
            if self._latest_frame is None:
                return None
            frame = self._latest_frame.copy()
            overlays = list(self._overlays)
            active_session = self._active_session

        for (x1, y1, x2, y2), label, color in overlays:
            cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
            box_w = min(frame.shape[1], x1 + max(195, len(label) * 8 + 10))
            cv2.rectangle(frame, (x1, max(0, y1 - 24)), (box_w, y1), color, -1)
            cv2.putText(frame, label, (x1 + 5, max(15, y1 - 7)), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (15, 15, 20), 2)

        w = frame.shape[1]
        cv2.rectangle(frame, (0, 0), (w, 34), (15, 16, 24), -1)
        mode_text = "ATTENDANCE ACTIVE" if active_session else "STANDBY (LIVE PREVIEW)"
        mode_color = (129, 230, 140) if active_session else (220, 200, 110)
        cv2.putText(frame, f"{self.camera_id} | {mode_text}", (12, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.52, mode_color, 2)
        cv2.putText(
            frame,
            f"Faces: {self.faces_detected} | {self.fps:.1f} FPS",
            (max(12, w - 190), 22),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.48,
            (210, 215, 230),
            1,
        )
        return frame
