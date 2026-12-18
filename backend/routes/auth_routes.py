import re
import uuid
from flask import Blueprint, request, jsonify
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity
from backend.models import (
    db, User, PatientProfile, DoctorProfile, HospitalProfile,
    ApplicationReview, CaseAccessPermission, AuditLog, utcnow
)
from backend.services.otp_service import create_and_send_otp, verify_otp, get_email_by_mobile
from backend.services.password_service import hash_password, check_password
from backend.services.network_service import get_client_ip

auth_bp = Blueprint('auth', __name__, url_prefix='/api/auth')

def normalize_10_digit_phone(phone_str: str) -> str:
    """
    Validates and normalizes mobile number to exactly 10 numeric digits.
    Accepts 10 digits (e.g. '9876543210') or 12 digits with 91 prefix (e.g. '+91 98765 43210').
    Returns 10-digit string if valid, otherwise empty string.
    """
    if not phone_str:
        return ""
    digits = re.sub(r'[^0-9]', '', str(phone_str).strip())
    if len(digits) == 10:
        return digits
    if len(digits) == 12 and digits.startswith('91'):
        return digits[2:]
    return ""

@auth_bp.route('/signup/request-otp', methods=['POST'])
def request_signup_otp():
    """
    Requirement B & Centralized Email OTP:
    All account types must complete email-based OTP verification during signup.
    Registrations are separated by section/role: uses (email, role/section) as account identity.
    Validates that mobile number is of exactly 10 digits.
    """
    data = request.get_json() or {}
    email = data.get('email', '').strip().lower()
    phone = data.get('phone', '').strip()
    name = data.get('name', '').strip() or 'User'
    role = (data.get('role', '') or data.get('section', '') or 'patient').strip().lower()

    if not email:
        return jsonify({"error": "Valid email address is required for OTP delivery."}), 400

    if role not in ('patient', 'doctor', 'hospital', 'admin'):
        return jsonify({"error": "Invalid role or section specified."}), 400

    # Mobile number must be of exactly 10 digits
    norm_phone = normalize_10_digit_phone(phone)
    if not norm_phone:
        return jsonify({"error": "Mobile number must be of exactly 10 digits."}), 400

    # Account lookup by email and role as joint columns
    existing = User.query.filter(
        (User.email == email) & (User.role == role)
    ).first()
    if existing and existing.is_verified:
        return jsonify({"error": f"An account is already registered in the {role} section with this email."}), 409

    result = create_and_send_otp(email, purpose='signup', recipient_name=name, role=role)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 500
    return jsonify(result), 200

@auth_bp.route('/signup/verify-and-register', methods=['POST'])
def verify_and_register():
    """
    Requirement B:
    An account must not become fully registered or usable as an authenticated account
    until its required OTP verification succeeds.
    Doctor and hospital registration must collect their required additional details
    and support administrator verification.
    Registrations are separated by section/role: uses (email, role/section) as account identity.
    Validates that mobile number is of exactly 10 digits.
    """
    data = request.get_json() or {}
    email = data.get('email', '').strip().lower()
    phone = data.get('phone', '').strip()
    otp_code = data.get('otp', '').strip()
    password = data.get('password', '')
    role = (data.get('role', '') or data.get('section', '') or 'patient').strip().lower()
    name = data.get('name', '').strip()

    target = email if email else phone
    if not target or not otp_code or not password:
        return jsonify({"error": "Email/phone, OTP, and password are required."}), 400

    if role not in ('patient', 'doctor', 'hospital', 'admin'):
        return jsonify({"error": "Invalid role or section specified."}), 400

    norm_phone = normalize_10_digit_phone(phone)
    if not norm_phone:
        return jsonify({"error": "Mobile number must be of exactly 10 digits."}), 400
    phone = norm_phone

    # Search database for existing account using email and role as joint columns
    existing = User.query.filter(
        (User.email == email) & (User.role == role)
    ).first()
    if existing and existing.is_verified:
        return jsonify({"error": f"An account is already registered in the {role} section with this email."}), 409
    if existing and existing.role in ('doctor', 'hospital') and not existing.is_verified:
        return jsonify({
            "error": f"An application for this {role} account is already submitted and pending administrator verification.",
            "status": "pending_admin_approval"
        }), 409

    # Verify OTP against email first, then fallback to phone if applicable
    otp_check = verify_otp(target, purpose='signup', entered_code=otp_code)
    if not otp_check.get('valid') and phone and target != phone:
        otp_check = verify_otp(phone, purpose='signup', entered_code=otp_code)

    if not otp_check.get('valid'):
        return jsonify({"error": otp_check.get('error')}), 400

    # Create User
    user_id = str(uuid.uuid4())
    pass_hash = hash_password(password)

    # For patients, account is immediately active once OTP succeeds.
    # For doctors and hospitals, registration requires admin verification.
    is_active = (role == 'patient')

    try:
        user = User(
            id=user_id,
            name=name,
            email=email,
            phone=phone,
            password_hash=pass_hash,
            role=role,
            is_verified=is_active,
            created_at=utcnow(),
            updated_at=utcnow()
        )
        db.session.add(user)
        # Flush User row immediately into active transaction so child foreign keys are satisfied
        db.session.flush()

        if role == 'patient':
            profile = PatientProfile(
                id=str(uuid.uuid4()),
                user_id=user_id,
                dob=data.get('dob', ''),
                blood_group=data.get('bloodGroup', ''),
                allergies=str(data.get('allergies', [])),
                ongoing_conditions=str(data.get('ongoingConditions', []))
            )
            db.session.add(profile)

        elif role == 'doctor':
            profile = DoctorProfile(
                id=str(uuid.uuid4()),
                user_id=user_id,
                specialization=data.get('specialization', 'General') or 'General',
                license_number=data.get('licenseNumber', f'MCI-{uuid.uuid4().hex[:8].upper()}'),
                hospital_name=data.get('hospital', ''),
                verification_status='pending',
                experience_years=int(data.get('experience', 0) or 0)
            )
            db.session.add(profile)
            # Create application review for admin
            app_num = f"APP-DR-{utcnow().year}-{uuid.uuid4().hex[:4].upper()}"
            app_review = ApplicationReview(
                id=str(uuid.uuid4()),
                application_number=app_num,
                applicant_type='doctor',
                applicant_id=user_id,
                status='pending',
                submitted_at=utcnow()
            )
            db.session.add(app_review)

        elif role == 'hospital':
            profile = HospitalProfile(
                id=str(uuid.uuid4()),
                user_id=user_id,
                hospital_name=data.get('hospitalName', name),
                registration_number=data.get('registrationNumber', f'REG-{uuid.uuid4().hex[:8].upper()}'),
                address=data.get('address', ''),
                org_type=data.get('type', 'Multispeciality Hospital'),
                contact_person=data.get('contactPerson', name),
                verification_status='pending'
            )
            db.session.add(profile)
            app_num = f"APP-HSP-{utcnow().year}-{uuid.uuid4().hex[:4].upper()}"
            app_review = ApplicationReview(
                id=str(uuid.uuid4()),
                application_number=app_num,
                applicant_type='hospital',
                applicant_id=user_id,
                status='pending',
                submitted_at=utcnow()
            )
            db.session.add(app_review)

        # Audit log registration
        audit = AuditLog(
            id=str(uuid.uuid4()),
            actor_id=user_id,
            actor_role=role,
            action="USER_REGISTERED_OTP_VERIFIED",
            resource_type="user",
            resource_id=user_id,
            ip_address=get_client_ip(),
            status="SUCCESS",
            details=f"Role: {role}, Email: {email}, Phone: {phone}"
        )
        db.session.add(audit)
        db.session.commit()
    except Exception as e:
        db.session.rollback()
        logger.error(f"Registration database error: {e}")
        return jsonify({"error": "Registration failed due to database error. Please try again."}), 500

    if is_active:
        token = create_access_token(identity=user_id, additional_claims={"role": role, "email": email})
        return jsonify({
            "success": True,
            "message": "Account registered and verified successfully.",
            "access_token": token,
            "user": {"id": user_id, "name": name, "email": email, "role": role}
        }), 201
    else:
        return jsonify({
            "success": True,
            "message": "OTP verified. Your application has been submitted for administrator review.",
            "status": "pending_admin_approval",
            "application_number": app_num
        }), 201

@auth_bp.route('/login', methods=['POST'])
def login():
    """
    Section-separated Login:
    Uses (email, role/section) as primary key to find account.
    Prevents a user registered in patient section from logging into doctor section (and vice versa).
    """
    data = request.get_json() or {}
    email = data.get('email', '').strip().lower()
    password = data.get('password', '')
    role = (data.get('role', '') or data.get('section', '')).strip().lower()

    if not email or not password:
        return jsonify({"error": "Email and password are required."}), 400

    if role:
        # Search query in database using email and role as joint columns
        user = User.query.filter(
            (User.email == email) & (User.role == role)
        ).first()
        if not user:
            # Check if this email exists under a different portal section to provide clear error
            other_user = User.query.filter_by(email=email).first()
            if other_user:
                return jsonify({
                    "error": f"No account found in {role} section. This email is registered under the {other_user.role} section. Please sign in via the {other_user.role} portal or register a new {role} account."
                }), 401
            return jsonify({"error": f"No registered account found in {role} section with this email."}), 401

        if not check_password(password, user.password_hash):
            return jsonify({"error": "Invalid email or password."}), 401
    else:
        # Automated role detection: test all candidate accounts registered under this email
        candidates = User.query.filter_by(email=email).all()
        if not candidates:
            return jsonify({"error": "Invalid email or password."}), 401

        user = None
        for candidate in candidates:
            if check_password(password, candidate.password_hash):
                user = candidate
                break

        if not user:
            return jsonify({"error": "Invalid email or password."}), 401

    if not user.is_verified:
        return jsonify({
            "error": "Account pending administrator approval or email verification.",
            "status": "pending"
        }), 403

    # Mandatory Fresh OTP: Doctor/hospital login revokes any prior active case access sessions
    if user.role in ('doctor', 'hospital'):
        CaseAccessPermission.query.filter_by(user_id=user.id, is_active=True).update({"is_active": False})

    token = create_access_token(identity=user.id, additional_claims={"role": user.role, "email": user.email})

    # Audit log login
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="USER_LOGIN_SUCCESS",
        resource_type="user",
        resource_id=user.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Role: {user.role}, Section: {role or user.role}"
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "access_token": token,
        "user": {"id": user.id, "name": user.name, "email": user.email, "role": user.role}
    }), 200

@auth_bp.route('/password-reset/request-otp', methods=['POST'])
def request_password_reset_otp():
    """
    Requirement H & Centralized Email OTP:
    Password reset using registered mobile number or email.
    The registered mobile number determines the destination email address.
    Supports section/role disambiguation.
    """
    data = request.get_json() or {}
    phone = data.get('phone', '').strip()
    email = data.get('email', '').strip().lower()
    role = (data.get('role', '') or data.get('section', '')).strip().lower()
    purpose = data.get('purpose', 'password_reset').strip()

    target_email = None
    recipient_name = "User"

    if phone:
        lookup = get_email_by_mobile(phone, role=role if role else None)
        if not lookup.get('success'):
            role_hint = f" in {role} section" if role else ""
            return jsonify({"error": f"No registered account{role_hint} found with the provided contact information."}), 404
        target_email = lookup['email']
        recipient_name = lookup.get('user_name', 'User')
    elif email:
        query = User.query.filter_by(email=email)
        if role:
            query = query.filter_by(role=role)
        user = query.first()
        if not user:
            role_hint = f" in {role} section" if role else ""
            return jsonify({"error": f"No registered account{role_hint} found with the provided contact information."}), 404
        target_email = user.email
        recipient_name = user.name
    else:
        return jsonify({"error": "Registered phone number or email is required."}), 400

    result = create_and_send_otp(target_email, purpose=purpose, recipient_name=recipient_name, role=role if role else None)
    if not result.get('success'):
        return jsonify({"error": result.get('error')}), 500

    # Ensure canonical registered email is attached so frontend has authoritative account identity
    result['email'] = target_email
    result['destination_email'] = target_email

    # Also bind to phone so verify_otp can be submitted with phone or email
    if phone:
        result['target'] = phone
        result['phone'] = phone

    return jsonify(result), 200

@auth_bp.route('/password-reset/verify-and-change', methods=['POST'])
def verify_and_change_password():
    data = request.get_json() or {}
    phone = data.get('phone', '').strip()
    email = data.get('email', '').strip().lower()
    otp_code = data.get('otp', '').strip()
    new_password = data.get('newPassword', '')
    role = (data.get('role', '') or data.get('section', '')).strip().lower()
    purpose = data.get('purpose', 'password_reset').strip()

    target = phone if phone else email
    if not target or not otp_code or not new_password or len(new_password) < 8:
        return jsonify({"error": "Target, valid 6-digit OTP, and minimum 8-character new password required."}), 400

    otp_check = verify_otp(target, purpose=purpose, entered_code=otp_code)
    if not otp_check.get('valid') and purpose != 'password_reset':
        otp_check = verify_otp(target, purpose='password_reset', entered_code=otp_code)
    # If phone was used as target but OTP was saved under resolved email
    if not otp_check.get('valid') and email and target != email:
        otp_check = verify_otp(email, purpose=purpose, entered_code=otp_code)
        if not otp_check.get('valid') and purpose != 'password_reset':
            otp_check = verify_otp(email, purpose='password_reset', entered_code=otp_code)
    if not otp_check.get('valid'):
        return jsonify({"error": otp_check.get('error')}), 400

    user = None

    # 1. Primary lookup: Email + Role (joint-column query for strict section separation)
    if email and role:
        user = User.query.filter((User.email == email) & (User.role == role)).first()

    # 2. Secondary lookup: Mobile lookup with robust formatting tolerance (+91, spaces, 10-digit ends)
    if not user and phone:
        lookup = get_email_by_mobile(phone, role=role if role else None)
        if lookup.get('success'):
            if lookup.get('user'):
                user = lookup['user']
            elif lookup.get('email'):
                user = User.query.filter((User.email == lookup['email']) & (User.role == role)).first() if role else User.query.filter_by(email=lookup['email']).first()

    # 3. In-memory candidate search for formatted phone numbers (e.g. '+91 76671 63466')
    if not user and phone:
        digits = re.sub(r'[^0-9]', '', str(phone))
        core_10 = digits[-10:] if len(digits) >= 10 else digits
        cand_query = User.query.filter_by(role=role) if role else User.query
        for cand in cand_query.all():
            if cand.phone:
                cand_digits = re.sub(r'[^0-9]', '', str(cand.phone))
                if cand_digits.endswith(core_10) or cand.phone == phone:
                    user = cand
                    break

    # 4. Fallback lookup: Email alone
    if not user and email:
        user = User.query.filter_by(email=email).first()

    # 5. Fallback lookup: Target if it looks like an email
    if not user and target and '@' in target:
        user = User.query.filter((User.email == target.lower()) & (User.role == role)).first() if role else User.query.filter_by(email=target.lower()).first()

    if not user:
        return jsonify({"error": "User record not found."}), 404

    user.password_hash = hash_password(new_password)
    user.updated_at = utcnow()
    db.session.commit()

    return jsonify({"success": True, "message": "Password reset successfully."}), 200


@auth_bp.route('/change-password', methods=['POST'])
@jwt_required()
def change_password():
    """
    Authenticated password change endpoint.
    Requires current password verification before accepting new password.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    data = request.get_json() or {}
    current_password = data.get('currentPassword', '')
    new_password = data.get('newPassword', '')

    if not current_password or not new_password:
        return jsonify({"error": "Current password and new password are required."}), 400

    if len(new_password) < 6:
        return jsonify({"error": "New password must be at least 6 characters long."}), 400

    if not check_password(current_password, user.password_hash):
        return jsonify({"error": "Current password is incorrect."}), 401

    user.password_hash = hash_password(new_password)
    user.updated_at = utcnow()
    db.session.commit()

    return jsonify({"success": True, "message": "Password changed successfully."}), 200


@auth_bp.route('/profile', methods=['GET'])
@jwt_required(optional=True)
def get_user_profile():
    """Fetch user profile. Allows querying any doctor, hospital, or user's public credentials and email."""
    target_id = request.args.get('user_id') or request.args.get('id')
    if target_id:
        user = db.session.get(User, target_id) or User.query.filter(
            (User.name == target_id) | (User.email == target_id)
        ).first()
    else:
        user_id = get_jwt_identity()
        user = db.session.get(User, user_id) if user_id else None

    if not user:
        return jsonify({"error": "User not found."}), 404

    profile_data = {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone or "",
        "role": user.role,
        "createdAt": user.created_at.isoformat() if user.created_at else None,
    }

    if user.role == 'patient':
        profile = user.patient_profile
        if not profile:
            profile = PatientProfile(
                id=str(uuid.uuid4()),
                user_id=user.id,
                dob='',
                blood_group='',
                allergies=[],
                ongoing_conditions=[],
                vitals={}
            )
            db.session.add(profile)
            db.session.commit()

        # Parse allergies
        allergies = profile.allergies or []
        if isinstance(allergies, str):
            try:
                import json
                allergies = json.loads(allergies)
            except Exception:
                allergies = [a.strip() for a in allergies.split(',') if a.strip()]

        # Parse ongoing conditions
        ongoing = profile.ongoing_conditions or []
        if isinstance(ongoing, str):
            try:
                import json
                ongoing = json.loads(ongoing)
            except Exception:
                ongoing = [o.strip() for o in ongoing.split(',') if o.strip()]

        # Parse vitals
        vitals = getattr(profile, 'vitals', None) or {}
        if isinstance(vitals, str):
            try:
                import json
                vitals = json.loads(vitals)
            except Exception:
                vitals = {}

        profile_data.update({
            "dob": profile.dob or '',
            "bloodGroup": profile.blood_group or '',
            "allergies": allergies if isinstance(allergies, list) else [],
            "ongoingConditions": ongoing if isinstance(ongoing, list) else [],
            "vitals": vitals if isinstance(vitals, dict) else {},
        })
    elif user.role == 'doctor':
        doc_prof = user.doctor_profile
        if doc_prof:
            profile_data.update({
                "specialization": doc_prof.specialization or '',
                "licenseNumber": doc_prof.license_number or '',
                "hospitalName": doc_prof.hospital_name or '',
                "hospitalId": doc_prof.hospital_id or '',
                "experienceYears": doc_prof.experience_years or 0,
                "verificationStatus": doc_prof.verification_status or 'pending',
            })
    elif user.role == 'hospital':
        hosp_prof = user.hospital_profile
        if hosp_prof:
            profile_data.update({
                "hospitalName": hosp_prof.hospital_name or user.name,
                "registrationNumber": hosp_prof.registration_number or '',
                "address": hosp_prof.address or '',
                "orgType": hosp_prof.org_type or '',
                "contactPerson": hosp_prof.contact_person or '',
                "verificationStatus": hosp_prof.verification_status or 'pending',
            })

    return jsonify({"success": True, "profile": profile_data}), 200


@auth_bp.route('/profile', methods=['PUT'])
@jwt_required()
def update_user_profile():
    """Update authenticated user profile and medical baseline parameters."""
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    data = request.get_json() or {}

    # Prevent doctor and hospital from changing their name after registration
    if user.role in ['doctor', 'hospital']:
        requested_name = data.get('name')
        if requested_name is not None and requested_name.strip() and requested_name.strip() != user.name:
            return jsonify({
                "error": f"{user.role.capitalize()} name cannot be changed after registration for regulatory and licensing compliance."
            }), 400
    else:
        # Patients and other roles can update their name
        if 'name' in data and data['name'].strip():
            user.name = data['name'].strip()

    if 'phone' in data:
        user.phone = data['phone'].strip()

    if user.role == 'patient':
        profile = user.patient_profile
        if not profile:
            profile = PatientProfile(
                id=str(uuid.uuid4()),
                user_id=user.id,
                dob='',
                blood_group='',
                allergies=[],
                ongoing_conditions=[],
                vitals={}
            )
            db.session.add(profile)

        if 'dob' in data:
            profile.dob = str(data['dob']).strip()
        if 'bloodGroup' in data:
            profile.blood_group = str(data['bloodGroup']).strip()
        if 'allergies' in data:
            profile.allergies = data['allergies'] if isinstance(data['allergies'], list) else []
        if 'ongoingConditions' in data:
            profile.ongoing_conditions = data['ongoingConditions'] if isinstance(data['ongoingConditions'], list) else []
        if 'vitals' in data:
            profile.vitals = data['vitals'] if isinstance(data['vitals'], dict) else {}

    elif user.role == 'doctor':
        doc_prof = user.doctor_profile
        if not doc_prof:
            doc_prof = DoctorProfile(
                id=str(uuid.uuid4()),
                user_id=user.id,
                specialization='',
                license_number='',
                hospital_name='',
                experience_years=0
            )
            db.session.add(doc_prof)
        if 'specialization' in data:
            doc_prof.specialization = str(data['specialization']).strip()
        if 'hospitalName' in data:
            doc_prof.hospital_name = str(data['hospitalName']).strip()
        if 'experienceYears' in data:
            try:
                doc_prof.experience_years = int(data['experienceYears'])
            except (ValueError, TypeError):
                pass
        if 'licenseNumber' in data and data['licenseNumber'].strip() and not doc_prof.license_number:
            doc_prof.license_number = str(data['licenseNumber']).strip()

    elif user.role == 'hospital':
        hosp_prof = user.hospital_profile
        if not hosp_prof:
            hosp_prof = HospitalProfile(
                id=str(uuid.uuid4()),
                user_id=user.id,
                hospital_name=user.name,
                registration_number='',
                address='',
                org_type='',
                contact_person=''
            )
            db.session.add(hosp_prof)
        # Prevent hospital from changing hospitalName after registration
        requested_hosp_name = data.get('hospitalName')
        current_hosp_name = hosp_prof.hospital_name or user.name
        if requested_hosp_name is not None and requested_hosp_name.strip() and requested_hosp_name.strip() != current_hosp_name:
            return jsonify({
                "error": "Hospital name cannot be changed after registration for regulatory and accreditation compliance."
            }), 400
        if not hosp_prof.hospital_name:
            hosp_prof.hospital_name = user.name
        if 'address' in data:
            hosp_prof.address = str(data['address']).strip()
        if 'orgType' in data:
            hosp_prof.org_type = str(data['orgType']).strip()
        if 'contactPerson' in data:
            hosp_prof.contact_person = str(data['contactPerson']).strip()
        if 'registrationNumber' in data and data['registrationNumber'].strip() and not hosp_prof.registration_number:
            hosp_prof.registration_number = str(data['registrationNumber']).strip()

    user.updated_at = utcnow()
    db.session.commit()

    return jsonify({"success": True, "message": "Profile updated successfully."}), 200
