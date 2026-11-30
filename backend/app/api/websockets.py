import asyncio
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from app.core.redis_client import redis_client

router = APIRouter(tags=["Live WebSockets"])


@router.websocket("/ws/sessions/{session_id}")
async def live_session_socket(websocket: WebSocket, session_id: str):
    await websocket.accept()
    pubsub = redis_client.pubsub()
    channel = f"session:events:{session_id}"
    await pubsub.subscribe(channel)
    try:
        while True:
            message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
            if message and message.get("data"):
                await websocket.send_text(str(message["data"]))
            await asyncio.sleep(0.05)
    except WebSocketDisconnect:
        pass
    finally:
        await pubsub.unsubscribe(channel)
        await pubsub.close()
