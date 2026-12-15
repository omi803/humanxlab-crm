from fastapi import Depends, HTTPException, Header
from sqlalchemy.orm import Session
from .db import get_db
from .models import User
from .security import read_token


def current_user(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Not signed in")
    uid = read_token(authorization.split(" ", 1)[1])
    user = db.get(User, uid) if uid else None
    if not user or user.status != "active":
        raise HTTPException(401, "Session expired or account not active")
    return user


def admin_only(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Only an administrator can do this")
    return user
