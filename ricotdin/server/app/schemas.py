"""Request bodies (the NestJS DTOs). Field names are camelCase to match the existing frontends."""

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class _Body(BaseModel):
    # Same as Nest's ValidationPipe({ forbidNonWhitelisted: true })
    model_config = ConfigDict(extra="forbid")


class RegisterRequest(_Body):
    email: EmailStr = Field(examples=["user@example.com"])
    password: str = Field(min_length=6, examples=["SecurePass123!"])
    displayName: str | None = Field(default=None, examples=["Nguyen Van A"])
    username: str | None = Field(default=None, min_length=3, max_length=30, examples=["nguyenvana"])


class VerifyEmailRequest(_Body):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6, examples=["123456"])


class ResendVerificationRequest(_Body):
    email: EmailStr


class LoginRequest(_Body):
    """`email`, `username` or `identifier`: any of them, matched against email or username."""

    email: str | None = Field(default=None, examples=["testuser@example.com"])
    username: str | None = None
    identifier: str | None = None
    password: str = Field(min_length=6, examples=["Test@123"])

    @property
    def login_id(self) -> str:
        return (self.identifier or self.email or self.username or "").strip().lower()


class RefreshTokenRequest(_Body):
    refreshToken: str | None = None


class CreateUserRequest(_Body):
    username: str = Field(min_length=3, max_length=30)
    email: EmailStr
    password: str = Field(min_length=6)
    firstName: str | None = None
    lastName: str | None = None
    enabled: bool | None = None


class UpdateUserRequest(_Body):
    email: EmailStr | None = None
    firstName: str | None = None
    lastName: str | None = None
    enabled: bool | None = None
