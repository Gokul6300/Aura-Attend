import os
import time
import logging
from config import settings
from worker import AttendanceAIOrchestrator
from pipeline.stream_server import start_stream_server

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(name)s | %(message)s")
logger = logging.getLogger("mobile_ai_server")


def main():
    port = int(os.getenv("PORT", str(settings.WORKER_HTTP_PORT)))
    logger.info("Starting headless Mobile AI Vision Server on port %d (no local webcam required)...", port)
    orchestrator = AttendanceAIOrchestrator(start_cameras=False)
    start_stream_server(orchestrator, port=port)
    logger.info("Mobile AI Vision Server ready: POST /extract-faces & GET /health")
    while True:
        time.sleep(60)


if __name__ == "__main__":
    main()
