import re
import secrets
import uuid
from datetime import datetime, timezone
from backend.models import db, Case, User, CaseAccessPermission, AuditLog, utcnow
from backend.services.network_service import get_client_ip

def normalize_case_code(code: str) -> str:
    """Normalize user input: strip non-alphanumeric, convert to uppercase."""
    return re.sub(r'[^a-zA-Z0-9]', '', code).upper()

def is_valid_case_code(code: str) -> bool:
    """Requirement C: Exactly 8 uppercase alphanumeric characters."""
    normalized = normalize_case_code(code)
    return bool(re.match(r'^[A-Z0-9]{8}$', normalized))

def generate_unique_case_code() -> str:
    """Generate a unique 8-character uppercase alphanumeric case ID."""
    chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    for _ in range(100):
        code = ''.join(secrets.choice(chars) for _ in range(8))
        if not Case.query.filter_by(case_code=code).first():
            return code
    raise RuntimeError("Failed to generate unique case code after 100 attempts.")

def create_case(patient_id: str, title: str, chief_complaint=None, verification_status="UNVERIFIED") -> Case:
    """Creates a new case with unique 8-char ID and initial OPEN lifecycle state."""
    code = generate_unique_case_code()
    case = Case(
        id=str(uuid.uuid4()),
        case_code=code,
        title=title,
        patient_id=patient_id,
        verification_status=verification_status.upper(), # VERIFIED, UNVERIFIED, TEMPORARY
        lifecycle_status="OPEN",                        # OPEN, CLOSED
        is_hidden=False,
        chief_complaint=chief_complaint,
        created_at=utcnow(),
        updated_at=utcnow()
    )
    db.session.add(case)
    db.session.flush()

    try:
        ip_addr = get_client_ip()
    except Exception:
        ip_addr = "127.0.0.1"

    log = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=patient_id,
        actor_role="patient",
        action="CASE_CREATED",
        resource_type="case",
        resource_id=case.id,
        ip_address=ip_addr,
        status="SUCCESS",
        details=f"Case {case.case_code} created ({case.title[:60]})",
        timestamp=utcnow()
    )
    db.session.add(log)
    db.session.commit()
    return case

def close_case(case_id: str, actor_user: User, reason=None) -> dict:
    """
    Requirement C:
    Only a doctor or the appropriately authorized AI associated with that doctor may close a case.
    A patient and the general patient-facing AI must not close cases.
    """
    if actor_user.role != 'doctor':
        return {
            "success": False,
            "error": "Forbidden: Only a licensed doctor is authorized to close a medical case."
        }

    case = db.session.get(Case, case_id)
    if not case:
        return {"success": False, "error": "Case not found."}

    case.lifecycle_status = "CLOSED"
    case.updated_at = utcnow()

    # Log audit event
    log = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=actor_user.id,
        actor_role=actor_user.role,
        action="CASE_CLOSED",
        resource_type="case",
        resource_id=case.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        timestamp=utcnow()
    )
    db.session.add(log)
    db.session.commit()

    return {"success": True, "message": f"Case {case.case_code} marked as CLOSED.", "status": "CLOSED"}

def reopen_case(case_id: str, actor_user: User) -> dict:
    """Requirement C: Closed cases must be reopenable when authorized."""
    if actor_user.role not in ('doctor', 'admin'):
        return {
            "success": False,
            "error": "Forbidden: Only a doctor or administrator is authorized to reopen a closed case."
        }

    case = db.session.get(Case, case_id)
    if not case:
        return {"success": False, "error": "Case not found."}

    case.lifecycle_status = "OPEN"
    case.updated_at = utcnow()

    log = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=actor_user.id,
        actor_role=actor_user.role,
        action="CASE_REOPENED",
        resource_type="case",
        resource_id=case.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        timestamp=utcnow()
    )
    db.session.add(log)
    db.session.commit()

    return {"success": True, "message": f"Case {case.case_code} successfully reopened.", "status": "OPEN"}

def hide_case(case_id: str, patient_user: User) -> dict:
    """
    Requirement H:
    Patients can hide individual cases.
    Hiding a case must not be treated as deletion, case closure, or verification status change.
    """
    case = db.session.get(Case, case_id)
    if not case:
        return {"success": False, "error": "Case not found."}

    if case.patient_id != patient_user.id:
        return {"success": False, "error": "Forbidden: Only the case owner can hide this case."}

    case.is_hidden = True
    case.updated_at = utcnow()
    db.session.commit()
    return {"success": True, "message": f"Case {case.case_code} moved to Hidden section."}

def unhide_case(case_id: str, patient_user: User) -> dict:
    case = db.session.get(Case, case_id)
    if not case:
        return {"success": False, "error": "Case not found."}

    if case.patient_id != patient_user.id:
        return {"success": False, "error": "Forbidden: Only the case owner can unhide this case."}

    case.is_hidden = False
    case.updated_at = utcnow()
    db.session.commit()
    return {"success": True, "message": f"Case {case.case_code} restored to standard view."}

def verify_case(case_id: str, actor_user: User) -> dict:
    """
    Requirement: Doctor or Hospital verifies an unverified case.
    When a doctor or hospital reviews a patient's case and confirms it is legitimate,
    they mark it as VERIFIED.
    """
    if actor_user.role not in ('doctor', 'hospital', 'admin'):
        return {
            "success": False,
            "error": "Forbidden: Only an authorized doctor, hospital, or administrator can verify a medical case."
        }

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return {"success": False, "error": "Case not found."}

    case.verification_status = "VERIFIED"
    if actor_user.role == 'doctor' and not case.responsible_doctor_id:
        case.responsible_doctor_id = actor_user.id
    case.updated_at = utcnow()

    log = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=actor_user.id,
        actor_role=actor_user.role,
        action="CASE_VERIFIED",
        resource_type="case",
        resource_id=case.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Case {case.case_code} verified by {actor_user.name} ({actor_user.role})",
        timestamp=utcnow()
    )
    db.session.add(log)
    db.session.commit()

    return {
        "success": True,
        "message": f"Case {case.case_code} has been successfully verified.",
        "status": "VERIFIED",
        "case": {
            "id": case.id,
            "caseCode": case.case_code,
            "verificationStatus": "VERIFIED",
            "lifecycleStatus": case.lifecycle_status
        }
    }

