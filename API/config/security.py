import secrets
import string
import time
from typing import Optional

import bcrypt
import jwt

from .settings import settings


def get_secret_key() -> str:
    return settings.jwt_secret or settings.app_secret_key


def generate_secure_password(length: int = 12) -> str:
    """Genera una contraseña temporal segura con mayúsculas, minúsculas, números y símbolos."""
    chars_lower = string.ascii_lowercase
    chars_upper = string.ascii_uppercase
    chars_digits = string.digits
    chars_special = "@#$%&*!?"

    # Asegurar al menos uno de cada categoría
    password_chars = [
        secrets.choice(chars_lower),
        secrets.choice(chars_upper),
        secrets.choice(chars_digits),
        secrets.choice(chars_special),
    ]

    all_chars = chars_lower + chars_upper + chars_digits + chars_special
    password_chars += [secrets.choice(all_chars) for _ in range(max(4, length - 4))]
    secrets.SystemRandom().shuffle(password_chars)
    return "".join(password_chars)


def validate_password_strength(password: str) -> tuple[bool, str]:
    """Valida que una contraseña cumpla con: mínimo 8 caracteres, al menos una mayúscula, minúscula, número y carácter especial."""
    if len(password) < 8:
        return False, "La contraseña debe tener un mínimo de 8 caracteres."
    if not any(c.isupper() for c in password):
        return False, "La contraseña debe contener al menos una letra mayúscula."
    if not any(c.islower() for c in password):
        return False, "La contraseña debe contener al menos una letra minúscula."
    if not any(c.isdigit() for c in password):
        return False, "La contraseña debe contener al menos un número."
    if not any(c in "@#$%&*!?_.-" for c in password):
        return False, "La contraseña debe contener al menos un carácter especial (@#$%&*!?_.-)."
    return True, ""


def hash_password(password: str) -> str:
    pwd_bytes = password.encode("utf-8")[:72]
    return bcrypt.hashpw(pwd_bytes, bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: Optional[str]) -> bool:
    if not password_hash:
        return False
    try:
        pwd_bytes = password.encode("utf-8")[:72]
        return bcrypt.checkpw(pwd_bytes, password_hash.encode("utf-8"))
    except Exception:
        return False


def create_access_token(payload: dict) -> str:
    """Genera un token JWT firmado con HS256 según la configuración del .env."""
    data = {**payload}
    if "sub" in data:
        data["sub"] = str(data["sub"])
    data["exp"] = int(time.time()) + settings.jwt_expires_seconds
    data["iat"] = int(time.time())
    return jwt.encode(data, get_secret_key(), algorithm="HS256")


def decode_access_token(token: str) -> dict:
    """Decodifica y valida un token JWT usando HS256 y la clave secreta."""
    try:
        return jwt.decode(token, get_secret_key(), algorithms=["HS256"])
    except jwt.ExpiredSignatureError as exc:
        raise ValueError("token expirado") from exc
    except jwt.InvalidTokenError as exc:
        raise ValueError("token inválido") from exc
    except Exception as exc:
        raise ValueError("token inválido o expirado") from exc
