"""
email_service.py — CarePluse Single Centralized Gmail OTP Delivery Layer

All OTP emails across the platform (signup, case access, password reset,
hidden-case vault reset) are dispatched exclusively via GMAIL_TOKEN_JSON
through `backend/services/gmail_service.py`.
"""

import logging
from flask import current_app, has_app_context
from backend.services.gmail_service import send_otp_via_gmail

logger = logging.getLogger('carepluse.email')

# ── Testing hook (used by offline pytest suite) ───────────────────────────────
_LAST_SENT_EMAIL: dict | None = None


def get_last_sent_email() -> dict | None:
    """Return the most recently dispatched email dict (for unit tests)."""
    return _LAST_SENT_EMAIL


def clear_last_sent_email() -> None:
    global _LAST_SENT_EMAIL
    _LAST_SENT_EMAIL = None


def mask_email(email: str) -> str:
    """Mask email for privacy in API responses (e.g. sa****@gmail.com)."""
    if not email or '@' not in email:
        return '***@***.***'
    name, domain = email.split('@', 1)
    masked = (name[0] + '****') if len(name) <= 2 else (name[:2] + '****')
    return f"{masked}@{domain}"


def mask_phone(phone: str) -> str:
    """Mask phone number for privacy (e.g. +91 98765 *****)."""
    if not phone:
        return '***'
    cleaned = phone.strip()
    if len(cleaned) <= 6:
        return '***'
    return cleaned[:6] + ' ' + '*' * (len(cleaned) - 6)


def format_purpose_description(purpose: str) -> str:
    """Convert machine purpose strings into human-readable descriptions."""
    p = purpose.lower()
    if 'signup' in p:
        return "Account Registration Verification"
    if 'password_reset' in p:
        return "Account Password Recovery"
    if 'hidden_case' in p or 'vault' in p:
        return "Hidden Case Vault Recovery"
    if 'doctor_case_access' in p or 'case_access' in p:
        return "Doctor Clinical Case Access Consent"
    if 'doctor_patient_access' in p or 'patient_access' in p:
        return "Doctor Patient Profile & Cases Access Consent"
    return "Identity & Action Verification"


def send_otp_email(
    to_email: str,
    otp_code: str,
    purpose: str,
    recipient_name: str = "User",
    expiry_minutes: int = 10
) -> dict:
    """
    Single centralized OTP email delivery via GMAIL_TOKEN_JSON.
    """
    global _LAST_SENT_EMAIL

    if not to_email or '@' not in to_email:
        return {"success": False, "error": "Invalid destination email address."}

    purpose_desc = format_purpose_description(purpose)
    subject = f"CarePluse – Verification Code ({purpose_desc})"

    p = purpose.lower()
    if 'hidden_case' in p or 'vault' in p:
        template_name = "hidden_case_reset_email.html"
    elif 'password_reset' in p or 'reset' in p:
        template_name = "password_reset_email.html"
    else:
        template_name = "otp_email.html"

    # Record for test inspection
    _LAST_SENT_EMAIL = {
        "to": to_email,
        "otp": otp_code,
        "purpose": purpose,
        "recipient": recipient_name,
        "subject": subject
    }

    # In automated pytest (TESTING=True), skip external network calls
    if has_app_context() and current_app.config.get('TESTING'):
        return {
            "success": True,
            "message": f"OTP recorded in test mode for {mask_email(to_email)}",
            "masked_email": mask_email(to_email),
            "dev_code": otp_code
        }

    result = send_otp_via_gmail(
        to_email=to_email,
        otp_code=otp_code,
        recipient_name=recipient_name,
        purpose_desc=purpose_desc,
        expiry_minutes=expiry_minutes,
        template_name=template_name,
        subject=subject
    )

    if result.get('success'):
        return {
            "success": True,
            "message": f"OTP dispatched via Gmail to {mask_email(to_email)}",
            "masked_email": mask_email(to_email),
            "message_id": result.get('message_id')
        }

    error_msg = result.get('error', 'Gmail delivery failed.')
    logger.error(f"Gmail OTP delivery failed for {to_email}: {error_msg}")
    return {
        "success": False,
        "error": error_msg,
        "masked_email": mask_email(to_email)
    }
