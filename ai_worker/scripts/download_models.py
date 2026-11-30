import logging
from pathlib import Path

logging.basicConfig(level=logging.INFO, format="[%(levelname)s] %(message)s")
logger = logging.getLogger("model_downloader")

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
MODELS_DIR.mkdir(parents=True, exist_ok=True)


def download_insightface():
    try:
        from insightface.app import FaceAnalysis

        logger.info("Downloading/verifying InsightFace `buffalo_l` (ArcFace + SCRFD)...")
        app = FaceAnalysis(name="buffalo_l", providers=["CPUExecutionProvider"])
        app.prepare(ctx_id=-1, det_size=(640, 640))
        logger.info("InsightFace `buffalo_l` is ready.")
    except Exception as exc:
        logger.warning("Could not auto-download InsightFace pack: %s", exc)


def download_yolo():
    try:
        from ultralytics import YOLO

        target = MODELS_DIR / "yolo11n.pt"
        logger.info("Downloading/verifying Ultralytics YOLO11n...")
        YOLO(str(target))
        logger.info("YOLO11n ready at %s", target)
    except Exception as exc:
        logger.warning("Could not auto-download YOLO11n: %s", exc)


def check_liveness_model():
    liveness_path = MODELS_DIR / "minifasnet_v2.onnx"
    if liveness_path.exists():
        logger.info("MiniFASNet ONNX found at %s", liveness_path)
    else:
        logger.info("MiniFASNet ONNX not found — passive frequency/chroma fallback active.")


if __name__ == "__main__":
    download_insightface()
    download_yolo()
    check_liveness_model()
