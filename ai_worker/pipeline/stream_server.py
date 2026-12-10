import base64
import json
import time
import threading
import logging
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
import cv2
import numpy as np

logger = logging.getLogger("stream_server")


def build_offline_frame(camera_id: str, message: str) -> bytes:
    img = np.zeros((360, 640, 3), dtype=np.uint8)
    img[:] = (22, 18, 16)
    cv2.rectangle(img, (16, 16), (624, 344), (60, 60, 75), 1)
    cv2.putText(img, f"{camera_id}  |  STREAM OFFLINE", (40, 150), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (110, 120, 245), 2)
    cv2.putText(img, message[:62], (40, 195), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (180, 180, 195), 1)
    cv2.putText(img, "Ensure camera is attached in CAMERA_SOURCES", (40, 230), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (130, 130, 145), 1)
    _, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
    return buf.tobytes()


def start_stream_server(orchestrator, port: int = 8090) -> ThreadingHTTPServer:
    class WorkerHTTPHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def _send_cors_headers(self):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Worker-Key")
            self.send_header("Access-Control-Allow-Private-Network", "true")

        def _send_json(self, data: dict, status: int = 200):
            body = json.dumps(data).encode("utf-8")
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_GET(self):
            parsed = urlparse(self.path)
            if parsed.path == "/health":
                cams = {}
                for cid, cam in orchestrator.cameras.items():
                    cams[cid] = {
                        "camera_id": cid,
                        "status": cam.status,
                        "fps": round(cam.fps, 1),
                        "faces_detected": cam.faces_detected,
                        "active_session_id": orchestrator.get_active_session(cid),
                        "error": cam.last_error,
                    }
                self._send_json({
                    "worker_online": True,
                    "mobile_scan_ready": True,
                    "models": {
                        "insightface_arcface": orchestrator.recognizer.ready,
                        "yolo_face": orchestrator.detector.yolo_model is not None,
                        "liveness_mode": "MiniFASNet ONNX" if orchestrator.liveness.using_onnx else "Passive Texture/FFT Fallback",
                    },
                    "cameras": cams,
                })
                return

            if parsed.path.startswith("/snapshot/"):
                cam_id = parsed.path.split("/snapshot/", 1)[1].strip("/")
                cam = orchestrator.cameras.get(cam_id)
                if cam is None:
                    jpg = build_offline_frame(cam_id, "Camera ID not configured on this edge node.")
                else:
                    frame = cam.read_annotated()
                    if frame is None:
                        jpg = build_offline_frame(cam_id, cam.last_error or "Waiting for camera frames...")
                    else:
                        _, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 72])
                        jpg = buf.tobytes()

                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(jpg)))
                self.end_headers()
                self.wfile.write(jpg)
                return

            if parsed.path.startswith("/stream/"):
                cam_id = parsed.path.split("/stream/", 1)[1].strip("/")
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Cache-Control", "no-cache, private")
                self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
                self.end_headers()

                try:
                    while True:
                        cam = orchestrator.cameras.get(cam_id)
                        if cam is None:
                            jpg = build_offline_frame(cam_id, "Camera ID not configured on this edge node.")
                        else:
                            frame = cam.read_annotated()
                            if frame is None:
                                jpg = build_offline_frame(cam_id, cam.last_error or "Waiting for camera frames...")
                            else:
                                _, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 72])
                                jpg = buf.tobytes()

                        self.wfile.write(b"--frame\r\n")
                        self.wfile.write(b"Content-Type: image/jpeg\r\n")
                        self.wfile.write(f"Content-Length: {len(jpg)}\r\n\r\n".encode("utf-8"))
                        self.wfile.write(jpg + b"\r\n")
                        time.sleep(0.15)
                except (BrokenPipeError, ConnectionResetError, OSError):
                    return

            self._send_json({"error": "Not found"}, status=404)

        def do_POST(self):
            parsed = urlparse(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                payload = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json({"error": "Invalid JSON body"}, status=400)
                return

            if parsed.path == "/extract-faces":
                image_b64 = payload.get("image_b64")
                if not image_b64:
                    self._send_json({"error": "image_b64 is required"}, status=400)
                    return

                try:
                    img_bytes = base64.b64decode(image_b64.split(",")[-1])
                    frame = cv2.imdecode(np.frombuffer(img_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
                except Exception as exc:
                    self._send_json({"error": f"Invalid image_b64: {exc}"}, status=400)
                    return

                if frame is None or frame.size == 0:
                    self._send_json({"error": "Could not decode image frame"}, status=422)
                    return

                result = orchestrator.extract_faces_from_frame(frame)
                self._send_json(result)
                return

            if parsed.path == "/enroll":
                student_id = payload.get("student_id")
                camera_id = payload.get("camera_id", "CAM_101")
                pose_label = payload.get("pose_label", "frontal")
                image_b64 = payload.get("image_b64")

                if not student_id:
                    self._send_json({"error": "student_id is required"}, status=400)
                    return

                frame = None
                if image_b64:
                    try:
                        img_bytes = base64.b64decode(image_b64.split(",")[-1])
                        frame = cv2.imdecode(np.frombuffer(img_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
                    except Exception as exc:
                        self._send_json({"error": f"Invalid image_b64: {exc}"}, status=400)
                        return
                else:
                    cam = orchestrator.cameras.get(camera_id)
                    if cam:
                        frame, _ = cam.read_latest()

                if frame is None:
                    self._send_json({"error": f"No live frame available from {camera_id}"}, status=503)
                    return

                embedding = orchestrator.recognizer.extract_embedding(frame)
                if not embedding:
                    self._send_json(
                        {"error": "No clear face detected in frame. Look directly at the camera with good lighting."},
                        status=422,
                    )
                    return

                res = orchestrator.enroll_student_embedding(student_id, pose_label, embedding)
                if not res:
                    self._send_json({"error": "Backend failed to store biometric embedding."}, status=502)
                    return

                self._send_json({"status": "enrolled", "student_id": student_id, "pose_label": pose_label, "backend": res})
                return

            self._send_json({"error": "Not found"}, status=404)

    server = ThreadingHTTPServer(("0.0.0.0", port), WorkerHTTPHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    logger.info("Live Snapshot/Mobile-Scan & Diagnostics server running on http://localhost:%d", port)
    return server
