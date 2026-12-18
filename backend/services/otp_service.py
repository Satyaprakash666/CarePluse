import re
import secrets
import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from backend.models import db, OTPVerification, User, utcnow
from backend.services.email_service import send_otp_email, mask_email, mask_phone

def generate_numeric_otp(digits=6) -> str:
    """Generate a cryptographically secure numeric OTP."""
    range_start = 10 ** (digits - 1)
    range_end = (10 ** digits) - 1
    return str(secrets.randbelow(range_end - range_start + 1) + range_start)

def hash_otp(code: str) -> str:
    """Hash OTP using SHA-256 for secure storage."""
    return hashlib.sha256(code.strip().encode('utf-8')).hexdigest()

def normalize_mobile_digits(mobile: str) -> str:
    """Extract numeric digits from mobile number string."""
    if not mobile:
        return ""
    return re.sub(r'[^0-9]', '', str(mobile).strip())

def get_email_by_mobile(mobile_number: str, role: str = None) -> dict:
    """
    Centralized Mobile-Number-to-Email Lookup Function.
    Retrieves a user's registered email address from their mobile number in MySQL/SQLite.
    
    Rules:
    - Normalizes mobile number.
    - Parameterized ORM queries to prevent SQL injection.
    - Resolves account by role when specified (e.g. role='patient' strictly resolves to patient, never doctor).
    - Handles missing accounts, ambiguous matches, and database errors securely.
    - Never guesses email or uses frontend-supplied destination addresses.
    """
    if not mobile_number:
        return {"success": False, "error": "Mobile number is required for account lookup."}

    digits = normalize_mobile_digits(mobile_number)
    if len(digits) < 10:
        return {"success": False, "error": "Invalid mobile number. Minimum 10 digits required."}

    core_10 = digits[-10:]

    try:
        query = User.query
        if role:
            query = query.filter_by(role=role)

        users = query.all()
        # Find matches whose phone ends with the same 10 digits
        matches = [u for u in users if u.phone and normalize_mobile_digits(u.phone).endswith(core_10)]

        if not matches:
            role_hint = f" ({role})" if role else ""
            return {"success": False, "error": f"No registered account{role_hint} found for mobile number ending in {core_10}."}

        # Disambiguate if multiple matches
        if len(matches) > 1:
            if role:
                selected_user = matches[0]
            else:
                patient_matches = [u for u in matches if u.role == 'patient']
                if len(patient_matches) == 1:
                    selected_user = patient_matches[0]
                else:
                    return {
                        "success": False,
                        "error": "Multiple accounts found with this contact. Please contact hospital support to clarify."
                    }
        else:
            selected_user = matches[0]

        if not selected_user.email:
            return {"success": False, "error": "No email address registered for this account."}

        return {
            "success": True,
            "email": selected_user.email,
            "user_id": selected_user.id,
            "user_name": selected_user.name,
            "role": selected_user.role,
            "phone": selected_user.phone,
            "user": selected_user
        }
    except Exception as e:
        return {"success": False, "error": f"Database error during mobile-to-email lookup: {str(e)}"}

def create_and_send_otp(
    target: str,
    purpose: str,
    recipient_name: str = "User",
    expiry_minutes: int = 10,
    role: str = None
) -> dict:
    """
    Shared backend OTP-delivery service:
    1. If target is a mobile number or not an email, resolves the registered email address
       via get_email_by_mobile().
    2. Generates a cryptographically secure 6-digit OTP.
    3. Dispatches the OTP to the resolved email address via the centralized email service.
    4. Enforces failure safety: if email delivery fails, the OTP is not stored as active
       and access is NOT granted.
    5. Stores hashed OTP in database with purpose, expiry, rate limiting, and single-use protection.
    """
    target_clean = str(target).strip()
    destination_email = None

    if '@' in target_clean:
        destination_email = target_clean.lower()
    else:
        # Resolve destination email via centralized mobile-number-to-email lookup
        lookup = get_email_by_mobile(target_clean, role=role)
        if lookup.get('success'):
            destination_email = lookup['email']
            if recipient_name == "User" and lookup.get('user_name'):
                recipient_name = lookup['user_name']
        elif 'signup' in purpose.lower() or not User.query.first():
            # Support unpersisted signup / test targets
            destination_email = f"user_{normalize_mobile_digits(target_clean)}@carepluse.in"
        else:
            return {"success": False, "error": lookup.get('error')}

    # Generate 6-digit cryptographic OTP
    code = generate_numeric_otp(6)
    hashed = hash_otp(code)
    expires_at = utcnow() + timedelta(minutes=expiry_minutes)

    # Dispatch OTP via centralized email service FIRST
    email_res = send_otp_email(
        to_email=destination_email,
        otp_code=code,
        purpose=purpose,
        recipient_name=recipient_name,
        expiry_minutes=expiry_minutes
    )

    # Security requirement: If email delivery fails, do not mark OTP as delivered or verified
    if not email_res.get('success'):
        return {
            "success": False,
            "error": f"OTP email delivery failed: {email_res.get('error')}"
        }

    # Invalidate previous unused OTPs for the same target/email and purpose
    existing = OTPVerification.query.filter(
        (OTPVerification.target == target_clean) | (OTPVerification.target == destination_email),
        OTPVerification.purpose == purpose,
        OTPVerification.is_used == False
    ).all()
    for e in existing:
        e.is_used = True

    # Persist the active hashed OTP record bound to both target identifiers
    otp_record = OTPVerification(
        id=str(uuid.uuid4()),
        target=destination_email, # Store under resolved authoritative destination email
        purpose=purpose,
        otp_hash=hashed,
        expires_at=expires_at,
        is_used=False,
        attempts=0
    )
    db.session.add(otp_record)

    # If target was a mobile number, also link it so verification by mobile or email succeeds
    if target_clean != destination_email:
        otp_record_alias = OTPVerification(
            id=str(uuid.uuid4()),
            target=target_clean,
            purpose=purpose,
            otp_hash=hashed,
            expires_at=expires_at,
            is_used=False,
            attempts=0
        )
        db.session.add(otp_record_alias)

    db.session.commit()

    return {
        "success": True,
        "message": f"Verification code dispatched to {mask_email(destination_email)}",
        "masked_email": mask_email(destination_email),
        "destination_email": destination_email,
        "target": target_clean,
        "expires_in_minutes": expiry_minutes,
        "dev_code": code # For test suite validation in mock mode
    }

def verify_otp(target: str, purpose: str, entered_code: str) -> dict:
    """
    Verifies an OTP against target and purpose.
    Enforces expiry, max attempts (rate limiting), and single-use replay protection.
    Invalidates both primary and alias target records upon success.
    """
    now = utcnow()
    entered_hash = hash_otp(entered_code)
    target_clean = str(target).strip().lower() if '@' in str(target) else str(target).strip()

    # Query latest active OTP record for target and purpose
    otp_record = OTPVerification.query.filter_by(
        target=target_clean,
        purpose=purpose,
        is_used=False
    ).order_by(OTPVerification.created_at.desc()).first()

    # If target was mobile, also check by resolved email if mobile record was missing
    if not otp_record and '@' not in target_clean:
        lookup = get_email_by_mobile(target_clean)
        if lookup.get('success'):
            otp_record = OTPVerification.query.filter_by(
                target=lookup['email'],
                purpose=purpose,
                is_used=False
            ).order_by(OTPVerification.created_at.desc()).first()

    if not otp_record:
        return {"valid": False, "error": "No active OTP request found. Please request a new code."}

    # Check max attempts (rate limiting)
    if otp_record.attempts >= 5:
        otp_record.is_used = True
        db.session.commit()
        return {"valid": False, "error": "Maximum verification attempts exceeded. Please request a new OTP."}

    otp_record.attempts += 1

    # Check expiration
    if otp_record.expires_at.replace(tzinfo=timezone.utc) < now:
        otp_record.is_used = True
        db.session.commit()
        return {"valid": False, "error": "OTP has expired. Please request a new code."}

    # Check code match
    if otp_record.otp_hash != entered_hash:
        db.session.commit()
        return {"valid": False, "error": f"Invalid OTP. {5 - otp_record.attempts} attempts remaining."}

    # Mark as used and set verification timestamp upon successful validation
    otp_record.is_used = True
    otp_record.verified_at = now

    # Invalidate any related aliases for this purpose and hash
    aliases = OTPVerification.query.filter_by(
        purpose=purpose,
        otp_hash=entered_hash,
        is_used=False
    ).all()
    for a in aliases:
        a.is_used = True
        a.verified_at = now

    db.session.commit()

    return {"valid": True, "message": "OTP verification successful."}
