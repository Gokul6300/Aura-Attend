from dataclasses import dataclass
from typing import List, Optional, Tuple
import os
import logging
import cv2
import numpy as np

logger = logging.getLogger("detector")


@dataclass
class DetectedFace:
    bbox: Tuple[int, int, int, int]
    confidence: float
    crop: np.ndarray
    landmarks: Optional[np.ndarray] = None
    blur_score: float = 0.0
    embedding: Optional[List[float]] = None


class FaceDetector:
    def __init__(
        self,
        yolo_model_path: str = "models/yolo11n-face.pt",
        conf_threshold: float = 0.50,
        min_face_size: int = 36,
        min_blur_variance: float = 25.0,
    ):
        self.conf_threshold = conf_threshold
        self.min_face_size = min_face_size
        self.min_blur_variance = min_blur_variance
        self.yolo_model = None

        if os.path.exists(yolo_model_path):
            try:
                from ultralytics import YOLO

                self.yolo_model = YOLO(yolo_model_path)
                logger.info("Loaded YOLO face detector from %s", yolo_model_path)
            except Exception as exc:
                logger.warning("YOLO load failed (%s); falling back to SCRFD.", exc)

    @staticmethod
    def _compute_blur(crop: np.ndarray) -> float:
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        return float(cv2.Laplacian(gray, cv2.CV_64F).var())

    def _passes_quality_gate(self, crop: np.ndarray) -> Tuple[bool, float]:
        if crop is None or crop.size == 0:
            return False, 0.0
        h, w = crop.shape[:2]
        if h < self.min_face_size or w < self.min_face_size:
            return False, 0.0
        blur = self._compute_blur(crop)
        if blur < self.min_blur_variance:
            return False, blur
        return True, blur

    def detect(self, frame: np.ndarray, insightface_app=None) -> List[DetectedFace]:
        h_img, w_img = frame.shape[:2]
        results: List[DetectedFace] = []

        if insightface_app is not None and self.yolo_model is None:
            faces = insightface_app.get(frame)
            for face in faces:
                if float(face.det_score) < self.conf_threshold:
                    continue
                x1, y1, x2, y2 = map(int, face.bbox)
                x1, y1 = max(0, x1), max(0, y1)
                x2, y2 = min(w_img, x2), min(h_img, y2)
                crop = frame[y1:y2, x1:x2]
                ok, blur = self._passes_quality_gate(crop)
                if ok:
                    emb = None
                    if getattr(face, "normed_embedding", None) is not None:
                        vec = face.normed_embedding
                        emb = (vec / (np.linalg.norm(vec) + 1e-10)).astype(float).tolist()
                    results.append(
                        DetectedFace(
                            bbox=(x1, y1, x2, y2),
                            confidence=float(face.det_score),
                            crop=crop,
                            landmarks=getattr(face, "kps", None),
                            blur_score=blur,
                            embedding=emb,
                        )
                    )
            return results

        if self.yolo_model is not None:
            preds = self.yolo_model.predict(frame, conf=self.conf_threshold, verbose=False)
            for r in preds:
                for box in r.boxes:
                    x1, y1, x2, y2 = map(int, box.xyxy[0].tolist())
                    x1, y1 = max(0, x1), max(0, y1)
                    x2, y2 = min(w_img, x2), min(h_img, y2)
                    crop = frame[y1:y2, x1:x2]
                    ok, blur = self._passes_quality_gate(crop)
                    if ok:
                        results.append(
                            DetectedFace(
                                bbox=(x1, y1, x2, y2),
                                confidence=float(box.conf[0]),
                                crop=crop,
                                blur_score=blur,
                            )
                        )
        return results
