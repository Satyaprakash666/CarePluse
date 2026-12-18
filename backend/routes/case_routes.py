import uuid
import secrets
from datetime import timedelta
from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity, get_jwt
from backend.models import (
    db, Case, User, CaseAccessPermission, AuditLog, utcnow
)
from backend.config import Config
from backend.services.case_service import (
    normalize_case_code, is_valid_case_code, generate_unique_case_code,
    create_case, close_case, reopen_case, hide_case, unhide_case, verify_case
)
from backend.services.otp_service import (
    create_and_send_otp, verify_otp, get_email_by_mobile, normalize_mobile_digits
)
from backend.services.email_service import mask_email, mask_phone
from backend.services.network_service import get_client_ip

case_bp = Blueprint('cases', __name__, url_prefix='/api/cases')

def get_active_doctor_permission(doctor_id: str, session_token: str = None):
    """
    Retrieves the active, unexpired CaseAccessPermission for the requesting doctor.
    Enforces that permissions expire and require fresh OTP verification.
    """
    now = utcnow()
    query = CaseAccessPermission.query.filter_by(
        user_id=doctor_id,
        is_active=True
    ).filter(
        (CaseAccessPermission.expires_at == None) | (CaseAccessPermission.expires_at > now)
    )
    if session_token:
        query = query.filter_by(session_token=session_token)

    return query.order_by(CaseAccessPermission.otp_verified_at.desc()).first()

@case_bp.route('', methods=['GET'])
@jwt_required()
def list_cases():
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')

    if user.role == 'patient':
        # Patient sees their own non-hidden cases in ordinary view
        cases = Case.query.filter_by(patient_id=user_id, is_hidden=False).order_by(Case.updated_at.desc()).all()
    elif user.role in ('doctor', 'hospital'):
        # Doctor dashboard requires active verified session
        perm = get_active_doctor_permission(user_id, session_token)
        if not perm:
            # Automatic login session does NOT provide automatic access
            cases = []
        elif perm.access_scope == 'case':
            # Option A: Case ID verification allows access to the selected case ONLY
            cases = Case.query.filter_by(id=perm.case_id, is_hidden=False).all()
        elif perm.access_scope == 'patient':
            # Option B: Patient mobile verification allows access to ALL eligible non-hidden cases
            cases = Case.query.filter_by(patient_id=perm.granted_by_patient_id, is_hidden=False).order_by(Case.updated_at.desc()).all()
        else:
            cases = []
    else: # admin
        cases = Case.query.all()

    # Preload patient details for display
    results = []
    for c in cases:
        patient = db.session.get(User, c.patient_id)
        doc = db.session.get(User, c.responsible_doctor_id) if c.responsible_doctor_id else None
        hosp_name = doc.doctor_profile.hospital_name if (doc and doc.doctor_profile) else ""
        hosp_user = User.query.filter_by(role='hospital', name=hosp_name).first() if hosp_name else None
        results.append({
            "id": c.id,
            "caseCode": c.case_code,
            "title": c.title,
            "patientId": c.patient_id,
            "patientName": patient.name if patient else "Patient",
            "patientMobile": patient.phone if patient else "",
            "patientEmail": patient.email if patient else "",
            "responsibleDoctorId": c.responsible_doctor_id,
            "responsibleDoctorName": doc.name if doc else "",
            "responsibleDoctorEmail": doc.email if doc else "",
            "hospitalId": hosp_user.id if hosp_user else getattr(c, 'hospital_id', None),
            "hospitalName": hosp_name or (hosp_user.name if hosp_user else ""),
            "hospitalEmail": hosp_user.email if hosp_user else "",
            "verificationStatus": c.verification_status.lower(),
            "lifecycleStatus": c.lifecycle_status.lower(),
            "updatedAt": c.updated_at.isoformat() + 'Z',
            "createdAt": c.created_at.isoformat() + 'Z',
            "chiefComplaint": c.chief_complaint
        })

    return jsonify({"cases": results}), 200

@case_bp.route('/<case_id>', methods=['GET'])
@jwt_required()
def get_case_detail(case_id):
    """Retrieve details of a specific case enforcing scoping and isolation."""
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=normalize_case_code(case_id)).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    # Hidden case protection
    if case.is_hidden and user.role != 'admin' and case.patient_id != user.id:
        return jsonify({"error": "Case is restricted or non-existent."}), 404

    if user.role in ('doctor', 'hospital'):
        session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
        perm = get_active_doctor_permission(user.id, session_token)
        if not perm:
            return jsonify({"error": "Access denied: Fresh patient OTP consent required."}), 403

        # Enforce Option A scoping: selected case only
        if perm.access_scope == 'case' and perm.case_id != case.id:
            return jsonify({"error": "Access denied: Your current authorization is limited to your selected case."}), 403

        # Enforce Option B scoping: matching patient only
        if perm.access_scope == 'patient' and perm.granted_by_patient_id != case.patient_id:
            return jsonify({"error": "Access denied: Patient mismatch."}), 403

    patient = db.session.get(User, case.patient_id)
    doc = db.session.get(User, case.responsible_doctor_id) if case.responsible_doctor_id else None
    hosp_name = doc.doctor_profile.hospital_name if (doc and doc.doctor_profile) else ""
    hosp_user = User.query.filter_by(role='hospital', name=hosp_name).first() if hosp_name else None
    return jsonify({
        "case": {
            "id": case.id,
            "caseCode": case.case_code,
            "title": case.title,
            "patientId": case.patient_id,
            "patientName": patient.name if patient else "Patient",
            "patientMobile": patient.phone if patient else "",
            "patientEmail": patient.email if patient else "",
            "responsibleDoctorId": case.responsible_doctor_id,
            "responsibleDoctorName": doc.name if doc else "",
            "responsibleDoctorEmail": doc.email if doc else "",
            "hospitalId": hosp_user.id if hosp_user else getattr(case, 'hospital_id', None),
            "hospitalName": hosp_name or (hosp_user.name if hosp_user else ""),
            "hospitalEmail": hosp_user.email if hosp_user else "",
            "verificationStatus": case.verification_status.lower(),
            "lifecycleStatus": case.lifecycle_status.lower(),
            "chiefComplaint": case.chief_complaint,
            "summary": case.summary,
            "updatedAt": case.updated_at.isoformat(),
            "createdAt": case.created_at.isoformat()
        }
    }), 200

@case_bp.route('', methods=['POST'])
@jwt_required()
def create_new_case():
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'patient':
        return jsonify({"error": "Only registered patients can initiate a new medical case."}), 403

    data = request.get_json() or {}
    title = data.get('title', 'New Medical Case').strip()
    chief_complaint = data.get('chiefComplaint', '')
    # Patient-initiated cases are always UNVERIFIED until reviewed by a doctor or hospital
    verification_status = 'UNVERIFIED'

    case = create_case(
        patient_id=user_id,
        title=title,
        chief_complaint=chief_complaint,
        verification_status=verification_status
    )

    return jsonify({
        "success": True,
        "message": f"Case created with 8-character ID {case.case_code}",
        "case": {
            "id": case.id,
            "caseCode": case.case_code,
            "title": case.title,
            "verificationStatus": case.verification_status.upper(),
            "lifecycleStatus": case.lifecycle_status.upper()
        }
    }), 201

@case_bp.route('/<case_id>/verify', methods=['POST'])
@jwt_required()
def handle_verify_case(case_id):
    """
    Doctor or hospital verifies an unverified case.
    Prevents patient from creating unnecessary verified cases.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    result = verify_case(case_id, user)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 403

    return jsonify(result), 200

@case_bp.route('/<case_id>/take-responsibility', methods=['POST'])
@jwt_required()
def handle_take_responsibility(case_id):
    """Doctor takes responsibility as the responsible doctor for a case."""
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'doctor':
        return jsonify({"error": "Only a doctor can take case responsibility."}), 403

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=normalize_case_code(case_id)).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    if case.responsible_doctor_id == user.id:
        return jsonify({"error": "You are already the responsible doctor for this case."}), 400

    case.responsible_doctor_id = user.id
    db.session.commit()

    hosp_name = user.doctor_profile.hospital_name if user.doctor_profile else ""
    hosp_user = User.query.filter_by(role='hospital', name=hosp_name).first() if hosp_name else None

    return jsonify({
        "success": True,
        "case": {
            "id": case.id,
            "caseCode": case.case_code,
            "responsibleDoctorId": user.id,
            "responsibleDoctorName": user.name,
            "responsibleDoctorEmail": user.email,
            "hospitalName": hosp_name or (hosp_user.name if hosp_user else ""),
            "hospitalEmail": hosp_user.email if hosp_user else "",
        }
    }), 200

@case_bp.route('/<case_id>/close', methods=['POST'])
@jwt_required()
def handle_close_case(case_id):
    """
    Requirement C: Only doctor can close case.
    Patients and patient-facing AI MUST NOT close cases.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    data = request.get_json() or {}
    reason = data.get('reason', 'Clinical resolution')

    result = close_case(case_id, user, reason=reason)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 403

    return jsonify(result), 200

@case_bp.route('/<case_id>/reopen', methods=['POST'])
@jwt_required()
def handle_reopen_case(case_id):
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    result = reopen_case(case_id, user)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 403

    return jsonify(result), 200

@case_bp.route('/<case_id>/hide', methods=['POST'])
@jwt_required()
def handle_hide_case(case_id):
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'patient':
        return jsonify({"error": "Only the patient owner can hide this case."}), 403

    result = hide_case(case_id, user)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 403

    return jsonify(result), 200

@case_bp.route('/<case_id>/unhide', methods=['POST'])
@jwt_required()
def handle_unhide_case(case_id):
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'patient':
        return jsonify({"error": "Only the patient owner can unhide this case."}), 403

    result = unhide_case(case_id, user)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 403

    return jsonify(result), 200

@case_bp.route('/hidden/unlock', methods=['POST'])
@jwt_required()
def unlock_hidden_cases():
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'patient':
        return jsonify({"error": "Forbidden: Only patient accounts maintain hidden cases."}), 403

    from backend.services.password_service import check_password
    data = request.get_json() or {}
    password = data.get('password', '')

    if not password or not check_password(password, user.password_hash):
        return jsonify({"error": "Incorrect account password. Access denied."}), 401

    hidden_cases = Case.query.filter_by(patient_id=user_id, is_hidden=True).all()
    return jsonify({
        "success": True,
        "message": "Hidden section unlocked.",
        "hiddenCases": [{
            "id": c.id,
            "caseCode": c.case_code,
            "title": c.title,
            "verificationStatus": c.verification_status.lower(),
            "lifecycleStatus": c.lifecycle_status.lower(),
            "updatedAt": c.updated_at.isoformat()
        } for c in hidden_cases]
    }), 200

# ══════════════════════════════════════════════════════════════════════════════
# DOCTOR DASHBOARD: TWO PATIENT-ACCESS OPTIONS & EMAIL OTP ENDPOINTS
# ══════════════════════════════════════════════════════════════════════════════

# ──────────────────────────────────────────────────────────────────────────────
# OPTION A: Use Case No. to View
# ──────────────────────────────────────────────────────────────────────────────
@case_bp.route('/access/case/request-otp', methods=['POST'])
@jwt_required()
def request_case_access_by_code():
    """
    Option A Step 1-6:
    1. Doctor enters an eight-character alphanumeric Case ID.
    2. Normalize Case ID to uppercase.
    3. Validate that case exists and identify associated patient.
    4. Retrieve patient's registered mobile number.
    5. Call centralized mobile-number-to-email lookup function.
    6. Generate OTP and send to patient's email address.
    """
    doctor_id = get_jwt_identity()
    doctor = db.session.get(User, doctor_id)
    if not doctor or doctor.role not in ('doctor', 'hospital'):
        return jsonify({"error": "Forbidden: Doctor or hospital credentials required."}), 403

    data = request.get_json() or {}
    raw_code = data.get('caseCode', '') or data.get('caseId', '') or data.get('identifier', '')
    if not raw_code:
        return jsonify({"error": "Eight-character Case ID is required."}), 400

    normalized_code = normalize_case_code(raw_code)
    if not is_valid_case_code(normalized_code):
        return jsonify({"error": "Invalid Case ID format. Must be an 8-character alphanumeric code."}), 400

    case = Case.query.filter_by(case_code=normalized_code).first()
    if not case:
        return jsonify({"error": "No matching case found. Case may be non-existent."}), 404

    # Hidden cases must remain inaccessible
    if case.is_hidden:
        return jsonify({"error": "Case is protected or restricted and cannot be accessed."}), 404

    patient = db.session.get(User, case.patient_id)
    if not patient or not patient.phone:
        return jsonify({"error": "Patient does not have a registered mobile number for consent lookup."}), 400

    # Step 5: Centralized mobile-to-email lookup (strictly resolves to patient)
    email_lookup = get_email_by_mobile(patient.phone, role='patient')
    if not email_lookup.get('success'):
        return jsonify({"error": f"Patient contact lookup error: {email_lookup.get('error')}"}), 400

    patient_email = email_lookup['email']

    # Step 6: Generate and send OTP to patient's email
    purpose = f"doctor_case_access_{case.id}"
    otp_res = create_and_send_otp(
        target=patient_email,
        purpose=purpose,
        recipient_name=patient.name,
        role='patient'
    )
    if not otp_res.get('success'):
        return jsonify({"error": otp_res.get('error')}), 500

    return jsonify({
        "success": True,
        "accessMethod": "case_id",
        "caseId": case.id,
        "caseCode": case.case_code,
        "caseTitle": case.title,
        "patientMaskedName": patient.name[:2] + '****' if len(patient.name) >= 2 else 'Patient',
        "maskedEmail": mask_email(patient_email),
        "message": f"Consent OTP email dispatched to patient's registered email ({mask_email(patient_email)})."
    }), 200

@case_bp.route('/access/case/verify-otp', methods=['POST'])
@jwt_required()
def verify_case_access_by_code():
    """
    Option A Step 7-9:
    Verifies OTP sent to patient's email.
    Grants access ONLY to the selected case and relevant profile info.
    Doctor must NOT view other cases of the same patient.
    """
    doctor_id = get_jwt_identity()
    doctor = db.session.get(User, doctor_id)
    if not doctor or doctor.role not in ('doctor', 'hospital'):
        return jsonify({"error": "Forbidden."}), 403

    data = request.get_json() or {}
    case_id = data.get('caseId')
    case_code = data.get('caseCode')
    otp_code = data.get('otp', '').strip()

    if not otp_code or (not case_id and not case_code):
        return jsonify({"error": "Case ID and 6-digit OTP are required."}), 400

    case = None
    if case_id:
        case = db.session.get(Case, case_id)
    if not case and case_code:
        case = Case.query.filter_by(case_code=normalize_case_code(case_code)).first()

    if not case or case.is_hidden:
        return jsonify({"error": "Case not found or restricted."}), 404

    patient = db.session.get(User, case.patient_id)
    if not patient:
        return jsonify({"error": "Patient record not found."}), 404

    # Resolve destination email
    email_lookup = get_email_by_mobile(patient.phone, role='patient')
    target_email = email_lookup.get('email', patient.email)

    purpose = f"doctor_case_access_{case.id}"
    otp_check = verify_otp(target_email, purpose=purpose, entered_code=otp_code)
    if not otp_check.get('valid'):
        return jsonify({"error": otp_check.get('error')}), 400

    # Invalidate previous permissions for this doctor to enforce fresh OTP rule
    previous_perms = CaseAccessPermission.query.filter_by(user_id=doctor.id, is_active=True).all()
    for p in previous_perms:
        p.is_active = False

    # Issue fresh short-lived session authorization scoped to this single case ONLY
    session_token = secrets.token_hex(24)
    duration_mins = getattr(Config, 'DOCTOR_ACCESS_DURATION_MINUTES', 30)
    expires_at = utcnow() + timedelta(minutes=duration_mins)

    perm = CaseAccessPermission(
        id=str(uuid.uuid4()),
        case_id=case.id,
        user_id=doctor.id,
        granted_by_patient_id=patient.id,
        access_scope='case', # Scoped strictly to this selected case
        session_token=session_token,
        otp_verified_at=utcnow(),
        expires_at=expires_at,
        is_active=True
    )
    db.session.add(perm)

    # Audit log access grant
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=doctor.id,
        actor_role=doctor.role,
        action="ACCESS_GRANTED_CASE_ID",
        resource_type="case",
        resource_id=case.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Scope: case, Target: {case.case_code}"
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "accessScope": "case",
        "sessionToken": session_token,
        "expiresAt": expires_at.isoformat(),
        "case": {
            "id": case.id,
            "caseCode": case.case_code,
            "title": case.title,
            "verificationStatus": case.verification_status.lower(),
            "lifecycleStatus": case.lifecycle_status.lower(),
            "chiefComplaint": case.chief_complaint,
            "summary": case.summary,
            "updatedAt": case.updated_at.isoformat(),
            "createdAt": case.created_at.isoformat()
        },
        "patient": {
            "id": patient.id,
            "name": patient.name,
            "maskedMobile": mask_phone(patient.phone),
            "phone": patient.phone,
            "dob": patient.patient_profile.dob if patient.patient_profile else None,
            "bloodGroup": patient.patient_profile.blood_group if patient.patient_profile else None,
            "allergies": patient.patient_profile.allergies if patient.patient_profile else [],
            "ongoingConditions": patient.patient_profile.ongoing_conditions if patient.patient_profile else [],
            "vitals": getattr(patient.patient_profile, 'vitals', {}) if patient.patient_profile else {}
        },
        "message": f"Consent verified. Access granted to Case {case.case_code} only."
    }), 200

# ──────────────────────────────────────────────────────────────────────────────
# OPTION B: Use Patient Mobile No. to View
# ──────────────────────────────────────────────────────────────────────────────
@case_bp.route('/access/patient/request-otp', methods=['POST'])
@jwt_required()
def request_patient_access_by_mobile():
    """
    Option B Step 1-5:
    1. Doctor enters patient's registered mobile number.
    2. Validate number and identify patient account.
    3. Retrieve patient's registered email via centralized lookup function.
    4. Generate OTP and send to that email address.
    """
    doctor_id = get_jwt_identity()
    doctor = db.session.get(User, doctor_id)
    if not doctor or doctor.role not in ('doctor', 'hospital'):
        return jsonify({"error": "Forbidden: Doctor or hospital credentials required."}), 403

    data = request.get_json() or {}
    mobile = data.get('mobile', '') or data.get('phone', '') or data.get('identifier', '')
    if not mobile:
        return jsonify({"error": "Patient registered mobile number is required."}), 400

    # Step 2 & 3: Centralized mobile-to-email lookup strictly for role='patient'
    lookup = get_email_by_mobile(mobile, role='patient')
    if not lookup.get('success'):
        return jsonify({"error": lookup.get('error')}), 404

    patient_email = lookup['email']
    patient_id = lookup['user_id']
    patient_name = lookup['user_name']

    # Step 4: Dispatch OTP to patient's registered email address
    purpose = f"doctor_patient_access_{patient_id}"
    otp_res = create_and_send_otp(
        target=patient_email,
        purpose=purpose,
        recipient_name=patient_name,
        role='patient'
    )
    if not otp_res.get('success'):
        return jsonify({"error": otp_res.get('error')}), 500

    return jsonify({
        "success": True,
        "accessMethod": "patient_mobile",
        "patientId": patient_id,
        "patientMaskedName": patient_name[:2] + '****' if len(patient_name) >= 2 else 'Patient',
        "maskedEmail": mask_email(patient_email),
        "message": f"Consent OTP email dispatched to patient's registered email ({mask_email(patient_email)})."
    }), 200

@case_bp.route('/access/patient/verify-otp', methods=['POST'])
@jwt_required()
def verify_patient_access_by_mobile():
    """
    Option B Step 6-7:
    Verifies OTP sent to patient's email.
    Grants access to patient's complete profile and ALL eligible cases for doctor access.
    Hidden cases remain strictly inaccessible.
    """
    doctor_id = get_jwt_identity()
    doctor = db.session.get(User, doctor_id)
    if not doctor or doctor.role not in ('doctor', 'hospital'):
        return jsonify({"error": "Forbidden."}), 403

    data = request.get_json() or {}
    patient_id = data.get('patientId')
    mobile = data.get('mobile')
    otp_code = data.get('otp', '').strip()

    if not otp_code or (not patient_id and not mobile):
        return jsonify({"error": "Patient identifier and 6-digit OTP are required."}), 400

    patient = None
    if patient_id:
        patient = db.session.get(User, patient_id)
    if not patient and mobile:
        lookup = get_email_by_mobile(mobile, role='patient')
        if lookup.get('success'):
            patient = db.session.get(User, lookup['user_id'])

    if not patient or patient.role != 'patient':
        return jsonify({"error": "Patient record not found."}), 404

    purpose = f"doctor_patient_access_{patient.id}"
    otp_check = verify_otp(patient.email, purpose=purpose, entered_code=otp_code)
    if not otp_check.get('valid'):
        return jsonify({"error": otp_check.get('error')}), 400

    # Invalidate previous permissions for this doctor (mandatory fresh OTP)
    previous_perms = CaseAccessPermission.query.filter_by(user_id=doctor.id, is_active=True).all()
    for p in previous_perms:
        p.is_active = False

    # Issue fresh authorization record scoped to patient (Option B)
    session_token = secrets.token_hex(24)
    duration_mins = getattr(Config, 'DOCTOR_ACCESS_DURATION_MINUTES', 30)
    expires_at = utcnow() + timedelta(minutes=duration_mins)

    perm = CaseAccessPermission(
        id=str(uuid.uuid4()),
        case_id=None, # Nullable for patient-wide scope
        user_id=doctor.id,
        granted_by_patient_id=patient.id,
        access_scope='patient', # Grants access to all non-hidden eligible cases
        session_token=session_token,
        otp_verified_at=utcnow(),
        expires_at=expires_at,
        is_active=True
    )
    db.session.add(perm)

    # Audit log access grant
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=doctor.id,
        actor_role=doctor.role,
        action="ACCESS_GRANTED_PATIENT_MOBILE",
        resource_type="user",
        resource_id=patient.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details="Scope: patient, Eligible cases granted"
    )
    db.session.add(audit)
    db.session.commit()

    # Query all eligible cases, strictly excluding hidden cases
    eligible_cases = Case.query.filter_by(patient_id=patient.id, is_hidden=False)\
        .order_by(Case.updated_at.desc()).all()

    profile_info = {
        "id": patient.id,
        "name": patient.name,
        "email": patient.email,
        "phone": patient.phone,
        "dob": patient.patient_profile.dob if patient.patient_profile else None,
        "bloodGroup": patient.patient_profile.blood_group if patient.patient_profile else None,
        "allergies": patient.patient_profile.allergies if patient.patient_profile else [],
        "ongoingConditions": patient.patient_profile.ongoing_conditions if patient.patient_profile else [],
        "vitals": getattr(patient.patient_profile, 'vitals', {}) if patient.patient_profile else {}
    }

    return jsonify({
        "success": True,
        "accessScope": "patient",
        "sessionToken": session_token,
        "expiresAt": expires_at.isoformat(),
        "patient": profile_info,
        "cases": [{
            "id": c.id,
            "caseCode": c.case_code,
            "title": c.title,
            "verificationStatus": c.verification_status.lower(),
            "lifecycleStatus": c.lifecycle_status.lower(),
            "updatedAt": c.updated_at.isoformat() + 'Z',
            "createdAt": c.created_at.isoformat() + 'Z',
            "chiefComplaint": c.chief_complaint
        } for c in eligible_cases],
        "message": f"Consent verified. Access granted to patient profile and {len(eligible_cases)} eligible cases."
    }), 200

# ──────────────────────────────────────────────────────────────────────────────
# ACCESS SESSION TERMINATION
# ──────────────────────────────────────────────────────────────────────────────
@case_bp.route('/access/end-session', methods=['POST'])
@jwt_required()
def end_access_session():
    """Revoke and end current doctor patient-access session."""
    doctor_id = get_jwt_identity()
    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')

    perms = CaseAccessPermission.query.filter_by(user_id=doctor_id, is_active=True).all()
    for p in perms:
        if not session_token or p.session_token == session_token:
            p.is_active = False

    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=doctor_id,
        actor_role="doctor",
        action="ACCESS_SESSION_REVOKED",
        resource_type="session",
        resource_id=doctor_id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details="Doctor patient-access session terminated"
    )
    db.session.add(audit)
    db.session.commit()
    return jsonify({"success": True, "message": "Doctor patient-access session terminated."}), 200

# ──────────────────────────────────────────────────────────────────────────────
# BACKWARD COMPATIBLE LOOKUP ENDPOINTS
# ──────────────────────────────────────────────────────────────────────────────
@case_bp.route('/lookup/request-consent-otp', methods=['POST'])
@jwt_required()
def request_case_access_otp():
    """Backward compatible lookup router mapping to Option A or B."""
    data = request.get_json() or {}
    ident = data.get('identifier', '').strip()
    norm = normalize_case_code(ident)
    if is_valid_case_code(norm):
        data['caseCode'] = norm
        return request_case_access_by_code()
    else:
        data['mobile'] = ident
        return request_patient_access_by_mobile()

@case_bp.route('/lookup/verify-consent-otp', methods=['POST'])
@jwt_required()
def verify_case_access_otp():
    """Backward compatible verify router."""
    data = request.get_json() or {}
    if data.get('caseId') or data.get('caseCode'):
        return verify_case_access_by_code()
    return verify_patient_access_by_mobile()
