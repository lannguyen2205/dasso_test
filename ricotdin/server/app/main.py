import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from .config import settings
from .database import SessionLocal, init_db
from .responses import STATUS_CODES, ApiError, Codes, error_body
from .routers import auth, system, users
from .services.auth import seed_test_user

logging.basicConfig(level=logging.INFO, format="%(levelname)s [%(name)s] %(message)s")
logger = logging.getLogger("ricotdin")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    with SessionLocal() as db:
        try:
            seed_test_user(db)
        except Exception as err:  # a seed failure must not stop the API
            logger.warning("Could not seed default user: %s", err)
    logger.info("%s running on http://localhost:%s (docs: /api/docs)", settings.app_name, settings.port)
    yield


app = FastAPI(
    title=f"{settings.app_name} API",
    description="FastAPI backend for the Ricotdin mock app: Email registration, OTP verification, "
    "local JWT login, Keycloak SSO token verification and user management.",
    version="1.0.0",
    docs_url="/api/docs",
    redoc_url=None,
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Error envelope, same shape as server-a's AllExceptionsFilter
@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError):
    return JSONResponse(error_body(exc.code, exc.message, exc.details), status_code=exc.status)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_: Request, exc: RequestValidationError):
    errors = [
        {"field": ".".join(str(p) for p in err["loc"] if p != "body"), "message": err["msg"]} for err in exc.errors()
    ]
    message = "; ".join(f"{e['field']}: {e['message']}" if e["field"] else e["message"] for e in errors)
    return JSONResponse(error_body(Codes.VALIDATION_ERROR, message, errors), status_code=400)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(_: Request, exc: StarletteHTTPException):
    code = STATUS_CODES.get(exc.status_code, Codes.SERVER_ERROR)
    return JSONResponse(error_body(code, str(exc.detail)), status_code=exc.status_code)


@app.exception_handler(Exception)
async def unhandled_error_handler(_: Request, exc: Exception):
    logger.exception("Internal error: %s", exc)
    return JSONResponse(error_body(Codes.SERVER_ERROR, "An unexpected internal server error occurred"), status_code=500)


app.include_router(system.router)
app.include_router(auth.router)
app.include_router(users.router)
