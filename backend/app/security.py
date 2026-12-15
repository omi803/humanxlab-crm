"""Password hashing (PBKDF2-SHA256, 120k rounds) and JWT tokens."""
import base64, hashlib, hmac, os, re
from datetime import datetime, timedelta, timezone
import jwt
from .config import SECRET_KEY, TOKEN_HOURS

ROUNDS = 310_000  # OWASP guidance for PBKDF2-SHA256


def password_problem(pw: str) -> str | None:
    """8+ characters with upper and lower case letters, a number and a special character."""
    missing = [label for label, ok in [
        ("at least 8 characters", len(pw) >= 8), ("a capital letter", re.search(r"[A-Z]", pw)),
        ("a small letter", re.search(r"[a-z]", pw)), ("a number", re.search(r"[0-9]", pw)),
        ("a special character such as @", re.search(r"[^A-Za-z0-9]", pw))] if not ok]
    return "Password needs " + ", ".join(missing) if missing else None


def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, ROUNDS)
    return f"pbkdf2_sha256${ROUNDS}${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(pw: str, stored: str) -> bool:
    try:
        algo, rounds, salt, dk = stored.split("$")
        calc = hashlib.pbkdf2_hmac("sha256", pw.encode(), base64.b64decode(salt), int(rounds))
        return hmac.compare_digest(calc, base64.b64decode(dk))
    except Exception:
        return False


def make_token(user_id: int) -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=TOKEN_HOURS)
    return jwt.encode({"sub": str(user_id), "exp": exp}, SECRET_KEY, algorithm="HS256")


def read_token(token: str) -> int | None:
    try:
        return int(jwt.decode(token, SECRET_KEY, algorithms=["HS256"])["sub"])
    except Exception:
        return None
