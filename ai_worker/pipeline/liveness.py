import os
import logging
from typing import Tuple
import cv2
import numpy as np

logger = logging.getLogger("liveness")


class PassiveLivenessDetector:
    def __init__(self, onnx_path: str = "models/minifasnet_v2.onnx", threshold: float = 0.58):
        self.threshold = threshold
        self.session = None
        self.using_onnx = False

        if os.path.exists(onnx_path):
            try:
                import onnxruntime as ort

                self.session = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
                self.using_onnx = True
                logger.info("Loaded MiniFASNet passive liveness ONNX from %s", onnx_path)
            except Exception as exc:
                logger.warning("Failed to load MiniFASNet ONNX (%s); using passive heuristic.", exc)

    def _run_minifasnet(self, crop: np.ndarray) -> float:
        resized = cv2.resize(crop, (80, 80)).astype(np.float32)
        blob = np.transpose(resized, (2, 0, 1))[np.newaxis, ...]
        input_name = self.session.get_inputs()[0].name
        logits = self.session.run(None, {input_name: blob})[0][0]
        exp = np.exp(logits - np.max(logits))
        probs = exp / np.sum(exp)
        return float(probs[1]) if len(probs) > 1 else float(probs[0])

    @staticmethod
    def _passive_texture_score(crop: np.ndarray) -> float:
        ycrcb = cv2.cvtColor(crop, cv2.COLOR_BGR2YCrCb)
        cr_std = float(np.std(ycrcb[:, :, 1]))
        cb_std = float(np.std(ycrcb[:, :, 2]))
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        fft = np.fft.fftshift(np.fft.fft2(gray))
        mag = np.log1p(np.abs(fft))
        high_freq_ratio = float(np.mean(mag) / (np.max(mag) + 1e-6))

        chroma_component = min((cr_std + cb_std) / 20.0, 1.0)
        freq_component = 1.0 - min(abs(high_freq_ratio - 0.45) * 1.3, 0.42)
        return round(0.55 * chroma_component + 0.45 * freq_component, 4)

    def verify(self, face_crop: np.ndarray) -> Tuple[bool, float]:
        score = self._run_minifasnet(face_crop) if self.session is not None else self._passive_texture_score(face_crop)
        return score >= self.threshold, score
