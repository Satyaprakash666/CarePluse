import uuid
from flask import Blueprint, request, jsonify
from flask_jwt_extended import create_access_token, jwt_required, get_jwt_identity, get_jwt
from backend.models import db, User, ApplicationReview, DoctorProfile, HospitalProfile, AuditLog, utcnow
from backend.services.password_service import check_password, hash_password
from backend.services.network_service import get_client_ip

admin_bp = Blueprint('admin', __name__, url_prefix='/api/admin')

def to_utc_iso(dt) -> str:
    """Format a UTC datetime (naive or aware) as ISO-8601 with explicit 'Z' suffix."""
    if not dt:
        return ''
    s = dt.isoformat()
    return s if (s.endswith('Z') or '+' in s) else f"{s}Z"

@admin_bp.route('/login', methods=['POST'])
def admin_login():
    """
    Requirement I:
    Admin functionality directly via /admin route.
    Enforce administrator authorization on backend.
    """
    data = request.get_json() or {}
    email = data.get('email', '').strip().lower()
    password = data.get('password', '')

    user = User.query.filter_by(email=email, role='admin').first()
    if not user or not check_password(password, user.password_hash):
        # For secure fallback initialization if admin doesn't exist yet
        if email == 'admin@carepluse.in' and password == 'Admin@CarePluse2026':
            # Create root admin on the fly
            admin_id = 'admin-root-001'
            user = User(
                id=admin_id,
                name='System Administrator',
                email=email,
                password_hash=hash_password(password),
                role='admin',
                is_verified=True
            )
            db.session.add(user)
            db.session.commit()
        else:
            return jsonify({"error": "Invalid administrator credentials. Access denied."}), 401

    token = create_access_token(identity=user.id, additional_claims={"role": "admin", "email": user.email})
    return jsonify({
        "success": True,
        "message": "Admin authorization verified.",
        "access_token": token,
        "admin": {"id": user.id, "email": user.email, "name": user.name}
    }), 200

@admin_bp.route('/applications', methods=['GET'])
@jwt_required()
def list_applications():
    """Requirement I: Support doctor/hospital verification process."""
    claims = get_jwt()
    if claims.get('role') != 'admin':
        return jsonify({"error": "Forbidden: Administrator role required."}), 403

    db.session.expire_all()
    status_filter = request.args.get('status')
    query = ApplicationReview.query
    if status_filter:
        query = query.filter_by(status=status_filter)

    applications = query.order_by(ApplicationReview.submitted_at.desc()).all()

    results = []
    for app in applications:
        applicant = db.session.get(User, app.applicant_id)
        details = {}
        if app.applicant_type == 'doctor' and applicant and applicant.doctor_profile:
            p = applicant.doctor_profile
            details = {
                "name": applicant.name,
                "email": applicant.email,
                "phone": applicant.phone or '',
                "specialization": p.specialization,
                "licenseNumber": p.license_number,
                "hospital": p.hospital_name,
                "experience": p.experience_years
            }
        elif app.applicant_type == 'hospital' and applicant and applicant.hospital_profile:
            h = applicant.hospital_profile
            details = {
                "name": h.hospital_name,
                "email": applicant.email,
                "phone": applicant.phone or '',
                "registrationNumber": h.registration_number,
                "address": h.address,
                "type": h.org_type,
                "contactPerson": h.contact_person
            }

        results.append({
            "id": app.id,
            "applicationNumber": app.application_number,
            "applicantType": app.applicant_type,
            "status": app.status,
            "submittedAt": to_utc_iso(app.submitted_at),
            "reviewedAt": to_utc_iso(app.reviewed_at) if app.reviewed_at else None,
            "reviewedBy": app.reviewed_by,
            "notes": app.notes,
            "details": details
        })

    return jsonify({"applications": results}), 200

@admin_bp.route('/applications/<app_id>/review', methods=['POST'])
@jwt_required()
def review_application(app_id):
    claims = get_jwt()
    admin_id = get_jwt_identity()
    if claims.get('role') != 'admin':
        return jsonify({"error": "Forbidden: Administrator role required."}), 403

    data = request.get_json() or {}
    action = data.get('action') # 'approve' or 'reject'
    notes = data.get('notes', '')

    if action not in ('approve', 'reject'):
        return jsonify({"error": "Action must be 'approve' or 'reject'."}), 400

    app_review = db.session.get(ApplicationReview, app_id)
    if not app_review:
        return jsonify({"error": "Application not found."}), 404

    applicant = db.session.get(User, app_review.applicant_id)
    if not applicant:
        return jsonify({"error": "Applicant user not found."}), 404

    new_status = 'approved' if action == 'approve' else 'rejected'
    app_review.status = new_status
    app_review.notes = notes
    app_review.reviewed_by = admin_id
    app_review.reviewed_at = utcnow()

    if action == 'approve':
        applicant.is_verified = True
        if applicant.doctor_profile:
            applicant.doctor_profile.verification_status = 'approved'
        if applicant.hospital_profile:
            applicant.hospital_profile.verification_status = 'approved'
    else:
        applicant.is_verified = False
        if applicant.doctor_profile:
            applicant.doctor_profile.verification_status = 'rejected'
        if applicant.hospital_profile:
            applicant.hospital_profile.verification_status = 'rejected'

    # Audit log the administrative decision
    audit = AuditLog(
        id=str(uuid.uuid4()) if 'uuid' in dir() else app_id,
        actor_id=admin_id,
        actor_role="admin",
        action=f"APPLICATION_{new_status.upper()}",
        resource_type="application_review",
        resource_id=app_review.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Applicant: {applicant.name} ({app_review.applicant_type})",
        timestamp=utcnow()
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": f"Application {app_review.application_number} has been {new_status}."
    }), 200


@admin_bp.route('/stats', methods=['GET'])
@jwt_required()
def get_admin_stats():
    """Retrieve authoritative real-time administrative metrics and counts from the database."""
    claims = get_jwt()
    if claims.get('role') != 'admin':
        return jsonify({"error": "Forbidden: Administrator role required."}), 403

    from backend.models import Case
    db.session.expire_all()

    pending_count = ApplicationReview.query.filter_by(status='pending').count()
    approved_physicians = User.query.filter_by(role='doctor', is_verified=True).count()
    approved_hospitals = User.query.filter_by(role='hospital', is_verified=True).count()
    total_patients = User.query.filter_by(role='patient').count()
    total_cases = Case.query.count()
    rejected_count = ApplicationReview.query.filter_by(status='rejected').count()
    total_applications = ApplicationReview.query.count()
    total_audit_logs = AuditLog.query.count()

    return jsonify({
        "success": True,
        "stats": {
            "pendingVerifications": pending_count,
            "approvedPhysicians": approved_physicians,
            "approvedHospitals": approved_hospitals,
            "totalPatients": total_patients,
            "totalCases": total_cases,
            "rejectedApplications": rejected_count,
            "totalApplications": total_applications,
            "totalAuditLogs": total_audit_logs
        }
    }), 200


@admin_bp.route('/users', methods=['GET'])
@jwt_required()
def list_users():
    """Retrieve all registered users across all roles directly from the database."""
    claims = get_jwt()
    if claims.get('role') != 'admin':
        return jsonify({"error": "Forbidden: Administrator role required."}), 403

    db.session.expire_all()
    role_filter = request.args.get('role')
    query = User.query
    if role_filter:
        query = query.filter_by(role=role_filter)

    users = query.order_by(User.created_at.desc()).all()
    results = [{
        "id": u.id,
        "name": u.name,
        "email": u.email,
        "phone": u.phone or '',
        "role": u.role,
        "isVerified": bool(u.is_verified),
        "createdAt": to_utc_iso(u.created_at)
    } for u in users]

    return jsonify({"success": True, "users": results}), 200


@admin_bp.route('/cases', methods=['GET'])
@jwt_required()
def list_cases():
    """Retrieve all clinical cases directly from the database."""
    claims = get_jwt()
    if claims.get('role') != 'admin':
        return jsonify({"error": "Forbidden: Administrator role required."}), 403

    from backend.models import Case
    db.session.expire_all()
    cases = Case.query.order_by(Case.created_at.desc()).all()
    results = []
    for c in cases:
        patient = db.session.get(User, c.patient_id)
        results.append({
            "id": c.id,
            "caseCode": c.case_code,
            "title": c.title,
            "patientId": c.patient_id,
            "patientName": patient.name if patient else 'Unknown',
            "patientEmail": patient.email if patient else '',
            "patientMobile": patient.phone if patient else '',
            "verificationStatus": c.verification_status,
            "lifecycleStatus": c.lifecycle_status,
            "createdAt": to_utc_iso(c.created_at)
        })

    return jsonify({"success": True, "cases": results}), 200


@admin_bp.route('/audit-logs', methods=['GET'])
@jwt_required()
def list_audit_logs():
    """Retrieve security audit events from the audit_logs table."""
    claims = get_jwt()
    if claims.get('role') != 'admin':
        return jsonify({"error": "Forbidden: Administrator role required."}), 403

    db.session.expire_all()
    limit = int(request.args.get('limit', 250))
    total_count = AuditLog.query.count()
    logs = AuditLog.query.order_by(AuditLog.timestamp.desc()).limit(limit).all()
    results = [{
        "id": l.id,
        "action": l.action,
        "actorRole": l.actor_role,
        "actorId": l.actor_id,
        "status": l.status,
        "ipAddress": l.ip_address,
        "details": l.details,
        "timestamp": to_utc_iso(l.timestamp)
    } for l in logs]

    return jsonify({"success": True, "logs": results, "totalCount": total_count}), 200

