from dataclasses import dataclass, field
from typing import Dict, List, Tuple
import time


def compute_iou(box_a: Tuple[int, int, int, int], box_b: Tuple[int, int, int, int]) -> float:
    ax1, ay1, ax2, ay2 = box_a
    bx1, by1, bx2, by2 = box_b
    inter_area = max(0, min(ax2, bx2) - max(ax1, bx1)) * max(0, min(ay2, by2) - max(ay1, by1))
    area_a = max(0, ax2 - ax1) * max(0, ay2 - ay1)
    area_b = max(0, bx2 - bx1) * max(0, by2 - by1)
    union = area_a + area_b - inter_area
    return inter_area / union if union > 0 else 0.0


@dataclass
class TrackState:
    track_id: int
    bbox: Tuple[int, int, int, int]
    last_seen: float = field(default_factory=time.time)
    verified_student_id: str = ""
    verified_label: str = ""
    frames_seen: int = 1


class MultiFaceTracker:
    def __init__(self, iou_threshold: float = 0.35, max_age_seconds: float = 8.0):
        self.iou_threshold = iou_threshold
        self.max_age_seconds = max_age_seconds
        self._next_id = 1
        self._tracks: Dict[int, TrackState] = {}

    def reset(self) -> None:
        self._tracks.clear()

    def update(self, bboxes: List[Tuple[int, int, int, int]]) -> List[TrackState]:
        now = time.time()
        stale = [tid for tid, tr in self._tracks.items() if now - tr.last_seen > self.max_age_seconds]
        for tid in stale:
            del self._tracks[tid]

        matched_states: List[TrackState] = []
        used = set()
        for box in bboxes:
            best_tid = None
            best_iou = self.iou_threshold
            for tid, tr in self._tracks.items():
                if tid in used:
                    continue
                score = compute_iou(box, tr.bbox)
                if score > best_iou:
                    best_iou = score
                    best_tid = tid
            if best_tid is not None:
                tr = self._tracks[best_tid]
                tr.bbox = box
                tr.last_seen = now
                tr.frames_seen += 1
                used.add(best_tid)
                matched_states.append(tr)
            else:
                tid = self._next_id
                self._next_id += 1
                tr = TrackState(track_id=tid, bbox=box, last_seen=now)
                self._tracks[tid] = tr
                used.add(tid)
                matched_states.append(tr)
        return matched_states

    def mark_verified(self, track_id: int, student_id: str, label: str = "") -> None:
        if track_id in self._tracks:
            self._tracks[track_id].verified_student_id = student_id
            self._tracks[track_id].verified_label = label
