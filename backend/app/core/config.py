from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    APP_ENV: str = "development"
    AUTH_PROVIDER: str = "local_jwt"
    SECRET_KEY: str = "change-this-to-a-64-char-random-hex-secret"
    BIOMETRIC_AES_KEY: str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480

    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""

    DATABASE_URL: str = "postgresql+asyncpg://smart_attend:smart_attend_secure_pw@localhost:5432/smart_classroom"
    REDIS_URL: str = "redis://localhost:6379/0"
    WORKER_API_KEY: str = "internal-edge-worker-shared-secret"

    SIMILARITY_HIGH_THRESHOLD: float = 0.65
    SIMILARITY_REVIEW_THRESHOLD: float = 0.45

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
