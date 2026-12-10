"""Verification-OTP email. Gmail or any SMTP server; with no credentials the OTP is logged instead."""

import logging
import smtplib
from email.message import EmailMessage
from html import escape

from ..config import settings

logger = logging.getLogger(__name__)


def _smtp_config() -> tuple[str, int, bool, str, str] | None:
    """(host, port, implicit_tls, user, password) or None for console fallback."""
    if settings.gmail_user and settings.gmail_app_password:
        return "smtp.gmail.com", 587, False, settings.gmail_user, settings.gmail_app_password
    if settings.smtp_host and settings.smtp_user and settings.smtp_pass:
        return settings.smtp_host, settings.smtp_port, settings.smtp_secure, settings.smtp_user, settings.smtp_pass
    return None


def send_verification_email(to: str, otp: str, display_name: str) -> bool:
    config = _smtp_config()
    if config is None:
        logger.warning(
            "\n======================================================\n"
            "[DEV EMAIL FALLBACK] ACCOUNT VERIFICATION\nTo: %s (%s)\nVerification OTP (5 mins): [ %s ]\n"
            "======================================================",
            to,
            display_name,
            otp,
        )
        return True

    host, port, implicit_tls, user, password = config
    msg = EmailMessage()
    msg["Subject"] = f"[{settings.app_name}] Mã xác thực tài khoản của bạn: {otp}"
    msg["From"] = f'"{settings.app_name}" <{user}>'
    msg["To"] = to
    msg.set_content(f"Mã OTP xác thực tài khoản của bạn: {otp} (hiệu lực 5 phút)")
    msg.add_alternative(_html(display_name, otp), subtype="html")

    try:
        smtp_cls = smtplib.SMTP_SSL if implicit_tls else smtplib.SMTP
        with smtp_cls(host, port, timeout=15) as smtp:
            if not implicit_tls:
                smtp.starttls()
            smtp.login(user, password)
            smtp.send_message(msg)
        logger.info("Verification email sent to %s", to)
        return True
    except (smtplib.SMTPException, OSError) as err:
        logger.error("Failed to send verification email to %s: %s", to, err)
        logger.warning("[RESCUE LOG] Verification OTP for %s is: [ %s ]", to, otp)
        return False


def _html(display_name: str, otp: str) -> str:
    name = escape(display_name)
    app = escape(settings.app_name)
    return f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Xác thực tài khoản</title></head>
<body style="margin:0;padding:0;background:#F4F4F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F4F4F5;padding:40px 20px;">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:500px;background:#FFFFFF;border-radius:20px;overflow:hidden;border:1px solid #E4E4E7;">
        <tr><td style="padding:30px;text-align:center;background:#0D9488;">
          <h1 style="margin:0;color:#FFFFFF;font-size:22px;">{app}</h1>
          <p style="margin:6px 0 0;color:#CCFBF1;font-size:13px;">Hệ thống xác thực tài khoản an toàn</p>
        </td></tr>
        <tr><td style="padding:30px;">
          <h2 style="margin:0 0 12px;color:#18181B;font-size:16px;">Xin chào {name}!</h2>
          <p style="margin:0 0 20px;color:#52525B;font-size:14px;line-height:1.6;">
            Cảm ơn bạn đã đăng ký tài khoản. Để kích hoạt tài khoản, vui lòng nhập mã OTP dưới đây vào ứng dụng:
          </p>
          <div style="background:#F0FDFA;border:2px dashed #14B8A6;border-radius:14px;padding:20px;text-align:center;margin:0 0 20px;">
            <span style="font-size:12px;font-weight:600;color:#0F766E;text-transform:uppercase;letter-spacing:1px;">Mã xác thực OTP</span>
            <div style="font-size:36px;font-weight:800;letter-spacing:8px;color:#115E59;margin:8px 0;font-family:monospace;">{otp}</div>
            <span style="font-size:12px;color:#6B7280;">Mã có hiệu lực trong vòng <strong>5 phút</strong></span>
          </div>
          <p style="margin:0;color:#71717A;font-size:12px;text-align:center;">Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""
