from typing import Annotated

from fastapi import APIRouter, Depends, Query

from ..deps import CurrentPrincipal, DbSession, get_current_principal
from ..responses import Codes, ok
from ..schemas import CreateUserRequest, UpdateUserRequest
from ..services import auth as auth_service
from ..services import users as service

# Same as server-a: every route needs a valid token, no role check
router = APIRouter(prefix="/api/v1/users", tags=["Users Management"], dependencies=[Depends(get_current_principal)])


@router.get("/me", summary="Get current authenticated user profile")
def get_me(principal: CurrentPrincipal, db: DbSession):
    profile = auth_service.get_profile(db, principal)
    return ok({**profile, "sessionId": principal.session_id, "roles": principal.roles}, Codes.PROFILE_FETCHED)


@router.get("", summary="List users")
def find_all(
    db: DbSession,
    search: str | None = None,
    first: Annotated[int, Query(ge=0)] = 0,
    max_results: Annotated[int, Query(alias="max", ge=1, le=500)] = 50,
):
    return ok(service.find_all(db, search, first, max_results), Codes.USERS_FETCHED)


@router.get("/{key}", summary="Get single user by id, username or email")
def find_one(key: str, db: DbSession):
    return ok(service.find_one(db, key), Codes.PROFILE_FETCHED)


@router.post("", status_code=201, summary="Create new user directly (already verified)")
def create(dto: CreateUserRequest, db: DbSession):
    return ok(service.create(db, dto), Codes.USER_CREATED)


@router.patch("/{key}", summary="Update user profile attributes")
def update(key: str, dto: UpdateUserRequest, db: DbSession):
    return ok(service.update(db, key, dto), Codes.PROFILE_UPDATED)


@router.delete("/{key}", summary="Delete user account")
def remove(key: str, db: DbSession):
    return ok(service.remove(db, key), Codes.USER_DELETED)
