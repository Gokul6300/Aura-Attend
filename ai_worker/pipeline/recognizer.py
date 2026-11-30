import logging
from typing import List, Optional
import numpy as np

logger = logging.getLogger("recognizer")


class ArcFaceRecognizer:
    def __init__(self, pack_name: str = "buffalo_l"):
        self.app = None
        self.ready = False
        try:
            from insightface.app import FaceAnalysis

            self.app = FaceAnalysis(
                name=pack_name,
                allowed_modules=["detection", "recognition"],
                providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
            )
            self.app.prepare(ctx_id=0, det_size=(320, 320))
            self.ready = True
            logger.info("Initialized fast InsightFace (%s: det+rec only).", pack_name)
        except Exception as exc:
            logger.warning("InsightFace initialization failed (%s). Run scripts/download_models.py.", exc)

    def extract_embedding(self, image_bgr: np.ndarray) -> Optional[List[float]]:
        if self.app is None or image_bgr is None or image_bgr.size == 0:
            return None
        faces = self.app.get(image_bgr)
        if not faces:
            return None
        primary = max(faces, key=lambda f: float(f.det_score))
        emb = primary.normed_embedding
        if emb is None:
            return None
        norm = np.linalg.norm(emb)
        return (emb / (norm + 1e-10)).astype(float).tolist()
