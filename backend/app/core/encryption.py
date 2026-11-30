import base64
import json
import os
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from app.core.config import settings


def _get_key_bytes() -> bytes:
    raw = bytes.fromhex(settings.BIOMETRIC_AES_KEY)
    if len(raw) != 32:
        raise ValueError("BIOMETRIC_AES_KEY must be a 64-character hex string (32 bytes).")
    return raw


def encrypt_embedding(embedding: list[float]) -> str:
    aesgcm = AESGCM(_get_key_bytes())
    nonce = os.urandom(12)
    plaintext = json.dumps(embedding).encode("utf-8")
    ciphertext = aesgcm.encrypt(nonce, plaintext, None)
    return base64.b64encode(nonce + ciphertext).decode("utf-8")


def decrypt_embedding(token: str) -> list[float]:
    aesgcm = AESGCM(_get_key_bytes())
    raw = base64.b64decode(token.encode("utf-8"))
    nonce, ciphertext = raw[:12], raw[12:]
    plaintext = aesgcm.decrypt(nonce, ciphertext, None)
    return json.loads(plaintext.decode("utf-8"))
