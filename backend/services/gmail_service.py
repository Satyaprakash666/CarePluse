"""
gmail_service.py — Single Centralized Gmail API Service for CarePluse

Sends all platform OTP and verification emails exclusively via GMAIL_TOKEN_JSON
(OAuth2 REST API over HTTPS port 443 — zero SMTP, zero extra fallbacks).
"""

import os
import json
import base64
import logging
import requests
from pathlib import Path
from email.mime.text import MIMEText
from dotenv import load_dotenv

logger = logging.getLogger('carepluse.gmail')

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "email_templates"
DEFAULT_OTP_TEMPLATE = "otp_email.html"
_ENV_PATH = Path(__file__).resolve().parent.parent.parent / ".env"


def _load_token_json_dict() -> dict:
    """Reads GMAIL_TOKEN_JSON from environment / .env file."""
    load_dotenv(dotenv_path=_ENV_PATH)
    raw = os.getenv("GMAIL_TOKEN_JSON", "").strip()
    if not raw:
        try:
            from backend.config import Config
            raw = (getattr(Config, "GMAIL_TOKEN_JSON", "") or "").strip()
        except Exception:
            pass

    if not raw:
        raise RuntimeError(
            "GMAIL_TOKEN_JSON is not set in .env. Please configure GMAIL_TOKEN_JSON in the project root .env."
        )

    try:
        return json.loads(raw)
    except json.JSONDecodeError as e:
        raise RuntimeError(f"GMAIL_TOKEN_JSON in .env is invalid JSON: {e}") from e


def get_gmail_access_token() -> str:
    """
    Uses refresh_token, client_id, and client_secret from GMAIL_TOKEN_JSON
    to obtain a fresh OAuth2 access token from Google.
    """
    creds_data = _load_token_json_dict()
    refresh_token = creds_data.get("refresh_token", "").strip()
    client_id = creds_data.get("client_id", "").strip()
    client_secret = creds_data.get("client_secret", "").strip()
    token_uri = creds_data.get("token_uri", "https://oauth2.googleapis.com/token").strip()
    existing_token = creds_data.get("token", "").strip()

    if refresh_token and client_id and client_secret:
        resp = requests.post(
            token_uri,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            timeout=15,
        )
        if resp.status_code == 200:
            access_token = resp.json().get("access_token", "").strip()
            if access_token:
                return access_token
        raise RuntimeError(f"Gmail OAuth2 token refresh failed ({resp.status_code}): {resp.text}")

    if existing_token:
        return existing_token

    raise RuntimeError("GMAIL_TOKEN_JSON does not contain valid refresh credentials.")


def get_gmail_service():
    """
    Compatibility wrapper returning an authenticated access token / session context.
    """
    return get_gmail_access_token()


get_gmail_services = get_gmail_service


def get_email_body(otp, name, template_name=DEFAULT_OTP_TEMPLATE, template_path=None) -> str:
    """Loads an HTML template from backend/email_templates/ and substitutes placeholders."""
    path = Path(template_path) if template_path else (TEMPLATES_DIR / template_name)
    if not path.is_file():
        direct_path = Path(template_name)
        if direct_path.is_file():
            path = direct_path
        else:
            raise FileNotFoundError(f"Email template not found: {path}")

    body = path.read_text(encoding="utf-8")
    return body.replace("{{name}}", str(name)).replace("{{otp}}", str(otp))


def send_otp_via_gmail(
    to_email: str,
    otp_code: str,
    recipient_name: str = "User",
    purpose_desc: str = "Email Verification",
    expiry_minutes: int = 10,
    template_name: str = DEFAULT_OTP_TEMPLATE,
    template_path: str = None,
    service=None,
    subject: str = None,
    **kwargs,
) -> dict:
    """
    Sends an OTP email exclusively via Gmail REST API using GMAIL_TOKEN_JSON.
    """
    if not to_email or '@' not in to_email:
        return {"success": False, "error": "Invalid destination email address."}

    if not subject:
        subject = f"CarePluse – Verification Code ({purpose_desc})"

    try:
        html_body = get_email_body(
            otp=otp_code,
            name=recipient_name,
            template_name=template_name,
            template_path=template_path,
        )

        message = MIMEText(html_body, "html", "utf-8")
        message["to"] = to_email
        message["subject"] = subject
        raw = base64.urlsafe_b64encode(message.as_bytes()).decode("utf-8")

        access_token = service if isinstance(service, str) and service else get_gmail_access_token()

        resp = requests.post(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
            },
            json={"raw": raw},
            timeout=20,
        )

        if resp.status_code not in (200, 201):
            raise RuntimeError(f"Gmail API HTTP {resp.status_code}: {resp.text}")

        data = resp.json()
        logger.info(f"[Gmail] OTP dispatched to {to_email} (Message ID: {data.get('id')})")
        return {
            "success": True,
            "message": f"OTP dispatched via Gmail to {to_email}",
            "message_id": data.get("id"),
        }
    except Exception as e:
        logger.error(f"[Gmail] Failed to send OTP to {to_email}: {str(e)}")
        return {"success": False, "error": f"Gmail delivery failed: {str(e)}"}


def send_otp(service, email, otp, name, template_path=None):
    return send_otp_via_gmail(
        to_email=email,
        otp_code=otp,
        recipient_name=name,
        template_path=template_path,
        service=service,
    )
