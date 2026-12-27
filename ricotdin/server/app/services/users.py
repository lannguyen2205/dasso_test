"""Port of server-a's UsersService."""

from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..config import avatar_url
from ..database import utcnow
from ..models import User
from ..responses import ApiError, Codes
from ..schemas import CreateUserRequest, UpdateUserRequest
from ..security import hash_password


def _find(db: Session, key: str) -> User:
    user = db.scalar(select(User).where(or_(User.id == key, User.username == key, User.email == key)))
    if not user:
        raise ApiError(404, Codes.USER_NOT_FOUND, f'User with id or username "{key}" not found')
    return user


def find_all(db: Session, search: str | None, first: int, max_results: int) -> list[dict[str, Any]]:
    query = select(User)
    if search:
        q = f"%{search.lower()}%"
        query = query.where(
            or_(
                func.lower(User.email).like(q), func.lower(User.username).like(q), func.lower(User.display_name).like(q)
            )
        )
    query = query.order_by(User.created_at.desc()).offset(first).limit(max_results)
    return [u.to_public() for u in db.scalars(query)]


def find_one(db: Session, key: str) -> dict[str, Any]:
    return _find(db, key).to_public()


def create(db: Session, dto: CreateUserRequest) -> dict[str, Any]:
    email = dto.email.strip().lower()
    username = dto.username.strip().lower()
    if db.scalar(select(User).where(or_(User.email == email, User.username == username))):
        raise ApiError(409, Codes.USER_ALREADY_EXISTS, "A user with this email or username already exists")
    user = User(
        email=email,
        username=username,
        display_name=" ".join(filter(None, [dto.firstName, dto.lastName])) or username,
        password_hash=hash_password(dto.password),
        avatar_url=avatar_url(username),
        is_email_verified=True,
        email_verified_at=utcnow(),
        roles=["user"],
    )
    db.add(user)
    db.commit()
    return user.to_public()


def update(db: Session, key: str, dto: UpdateUserRequest) -> dict[str, Any]:
    user = _find(db, key)
    if dto.firstName or dto.lastName:
        user.display_name = " ".join(filter(None, [dto.firstName, dto.lastName]))
    if dto.email:
        email = dto.email.strip().lower()
        if email != user.email and db.scalar(select(User).where(User.email == email)):
            raise ApiError(409, Codes.EMAIL_ALREADY_EXISTS, "An account with this email address already exists")
        user.email = email
    db.commit()
    return user.to_public()


def remove(db: Session, key: str) -> dict[str, Any]:
    user = _find(db, key)
    db.delete(user)
    db.commit()
    return {"message": f"User {key} removed successfully"}
