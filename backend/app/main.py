from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.core.security import hash_password
from app.models.models import User
from app.api import auth, classes, students, sessions, analytics, websockets, admin, enquiries


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        async with AsyncSessionLocal() as db:
            users_without_pw = (
                await db.execute(select(User).where(User.password_hash.is_(None)))
            ).scalars().all()
            if users_without_pw:
                default_hash = hash_password("password123")
                for u in users_without_pw:
                    u.password_hash = default_hash
                await db.commit()
    except Exception:
        pass
    yield


app = FastAPI(
    title="AuraAttend Smart Classroom Attendance API",
    version="2.0.0",
    description="End-to-end AI classroom attendance platform with pgvector, Redis, WebSockets, PDF reports & Supabase Auth.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(classes.router)
app.include_router(students.router)
app.include_router(admin.router)
app.include_router(sessions.router)
app.include_router(enquiries.router)
app.include_router(analytics.router)
app.include_router(websockets.router)


@app.get("/health")
async def healthcheck():
    return {"status": "healthy", "service": "smart-classroom-attendance-api", "version": "2.0.0"}
