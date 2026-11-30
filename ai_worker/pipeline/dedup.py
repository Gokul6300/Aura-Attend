import time
import redis


class RedisDeduplicator:
    def __init__(
        self,
        redis_client: redis.Redis,
        cooldown_seconds: int = 1800,
        required_frames: int = 2,
        consensus_window_seconds: int = 6,
    ):
        self.redis = redis_client
        self.cooldown_seconds = cooldown_seconds
        self.required_frames = required_frames
        self.consensus_window = consensus_window_seconds

    def is_on_cooldown(self, session_id: str, student_id: str) -> bool:
        return self.redis.exists(f"dedup:{session_id}:{student_id}") == 1

    def record_frame_hit(self, session_id: str, student_id: str) -> bool:
        if self.is_on_cooldown(session_id, student_id):
            return False

        consensus_key = f"consensus:{session_id}:{student_id}"
        pipe = self.redis.pipeline()
        pipe.incr(consensus_key)
        pipe.expire(consensus_key, self.consensus_window)
        hits, _ = pipe.execute()

        if int(hits) >= self.required_frames:
            self.redis.setex(f"dedup:{session_id}:{student_id}", self.cooldown_seconds, str(int(time.time())))
            self.redis.delete(consensus_key)
            return True

        return False
