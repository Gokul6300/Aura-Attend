from pydantic_settings import BaseSettings
from typing import Dict


class WorkerSettings(BaseSettings):
    BACKEND_API_URL: str = "http://localhost:8000"
    WORKER_API_KEY: str = "internal-edge-worker-shared-secret"
    WORKER_HTTP_PORT: int = 8090
    REDIS_URL: str = "redis://localhost:6379/0"

    CAMERA_SOURCES: str = "CAM_101=0"
    FRAME_SAMPLE_FPS: int = 5

    DETECTION_CONFIDENCE: float = 0.50
    MIN_FACE_SIZE_PX: int = 36
    MIN_BLUR_VARIANCE: float = 25.0
    SIMILARITY_HIGH_THRESHOLD: float = 0.65
    SIMILARITY_REVIEW_THRESHOLD: float = 0.45
    LIVENESS_THRESHOLD: float = 0.58

    DEDUP_COOLDOWN_SECONDS: int = 1800
    CONSENSUS_REQUIRED_FRAMES: int = 2
    CONSENSUS_WINDOW_SECONDS: int = 6

    YOLO_MODEL_PATH: str = "models/yolo11n-face.pt"
    LIVENESS_ONNX_PATH: str = "models/minifasnet_v2.onnx"
    INSIGHTFACE_PACK: str = "buffalo_l"

    class Config:
        env_file = ".env"
        extra = "ignore"

    def parsed_cameras(self) -> Dict[str, str]:
        cameras: Dict[str, str] = {}
        for entry in self.CAMERA_SOURCES.split(","):
            entry = entry.strip()
            if "=" in entry:
                cam_id, src = entry.split("=", 1)
                cameras[cam_id.strip()] = src.strip()
        return cameras


settings = WorkerSettings()
