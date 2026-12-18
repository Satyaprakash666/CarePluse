import uuid
from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from backend.models import db, User, DoctorProfile, HospitalProfile, DoctorHospitalAffiliation, AuditLog, utcnow

affiliation_bp = Blueprint('affiliations', __name__, url_prefix='/api')

def format_affiliation_for_doctor(aff):
    hosp = aff.hospital
    hosp_prof = hosp.hospital_profile if hosp else None
    hosp_name = hosp_prof.hospital_name if hosp_prof else (hosp.name if hosp else 'Unknown Hospital')
    return {
        "id": aff.id,
        "hospitalId": aff.hospital_id,
        "hospitalName": hosp_name,
        "orgType": hosp_prof.org_type if hosp_prof else 'Hospital',
        "address": hosp_prof.address if hosp_prof else '',
        "registrationNumber": hosp_prof.registration_number if hosp_prof else '',
        "contactPerson": hosp_prof.contact_person if hosp_prof else '',
        "phone": hosp.phone if hosp else '',
        "email": hosp.email if hosp else '',
        "status": aff.status,
        "requestedAt": aff.requested_at.isoformat() if aff.requested_at else None,
        "respondedAt": aff.responded_at.isoformat() if aff.responded_at else None,
        "startDate": aff.start_date.isoformat() if aff.start_date else None,
        "endDate": aff.end_date.isoformat() if aff.end_date else None,
        "notes": aff.notes or ''
    }

def format_affiliation_for_hospital(aff):
    doc = aff.doctor
    doc_prof = doc.doctor_profile if doc else None
    return {
        "id": aff.id,
        "doctorId": aff.doctor_id,
        "doctorName": doc.name if doc else 'Unknown Doctor',
        "email": doc.email if doc else '',
        "phone": doc.phone if doc else '',
        "specialization": doc_prof.specialization if doc_prof else 'General Medicine',
        "licenseNumber": doc_prof.license_number if doc_prof else 'N/A',
        "experienceYears": doc_prof.experience_years if doc_prof else 0,
        "status": aff.status,
        "requestedAt": aff.requested_at.isoformat() if aff.requested_at else None,
        "respondedAt": aff.responded_at.isoformat() if aff.responded_at else None,
        "startDate": aff.start_date.isoformat() if aff.start_date else None,
        "endDate": aff.end_date.isoformat() if aff.end_date else None,
        "notes": aff.notes or ''
    }

@affiliation_bp.route('/hospitals', methods=['GET'])
def list_registered_hospitals():
    """
    Returns list of registered hospitals for dropdown search and affiliation selection.
    """
    search = request.args.get('search', '').strip().lower()
    query = User.query.filter_by(role='hospital')
    
    hospitals = query.all()
    result = []
    for h in hospitals:
        prof = h.hospital_profile
        h_name = prof.hospital_name if prof else h.name
        org_type = prof.org_type if prof else 'Hospital'
        address = prof.address if prof else ''
        reg_num = prof.registration_number if prof else ''
        
        # Filter if search query is provided
        if search:
            searchable_text = f"{h_name} {org_type} {address} {reg_num}".lower()
            if search not in searchable_text:
                continue

        result.append({
            "id": h.id,
            "name": h_name,
            "hospitalName": h_name,
            "orgType": org_type,
            "address": address,
            "registrationNumber": reg_num,
            "contactPerson": prof.contact_person if prof else '',
            "phone": h.phone or '',
            "email": h.email
        })

    # Sort alphabetically by hospital name
    result.sort(key=lambda x: x["name"].lower())
    return jsonify({"success": True, "hospitals": result}), 200

@affiliation_bp.route('/affiliations/apply', methods=['POST'])
@jwt_required()
def apply_affiliation():
    """
    Doctor applies to associate with a registered hospital.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'doctor':
        return jsonify({"error": "Only registered doctors can apply for hospital affiliation."}), 403

    data = request.get_json() or {}
    hospital_id = data.get('hospital_id') or data.get('hospitalId')
    notes = data.get('notes', '').strip()

    if not hospital_id:
        return jsonify({"error": "hospital_id is required."}), 400

    hospital = db.session.get(User, hospital_id)
    if not hospital or hospital.role != 'hospital':
        return jsonify({"error": "Selected hospital was not found."}), 404

    # Check for active affiliation
    existing_active = DoctorHospitalAffiliation.query.filter_by(
        doctor_id=user.id,
        hospital_id=hospital.id,
        status='active'
    ).first()
    if existing_active:
        return jsonify({"error": "You are already actively associated with this hospital."}), 400

    # Check for pending application
    existing_pending = DoctorHospitalAffiliation.query.filter_by(
        doctor_id=user.id,
        hospital_id=hospital.id,
        status='pending'
    ).first()
    if existing_pending:
        return jsonify({"error": "An affiliation request to this hospital is already pending approval."}), 400

    new_aff = DoctorHospitalAffiliation(
        id=str(uuid.uuid4()),
        doctor_id=user.id,
        hospital_id=hospital.id,
        status='pending',
        requested_at=utcnow(),
        notes=notes
    )
    db.session.add(new_aff)

    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role='doctor',
        action='AFFILIATION_REQUEST_SUBMITTED',
        resource_type='doctor_hospital_affiliation',
        resource_id=new_aff.id,
        ip_address=request.remote_addr,
        details=f"Doctor {user.name} applied to associate with {hospital.name}."
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": f"Affiliation application submitted successfully to {hospital.name}.",
        "affiliation": format_affiliation_for_doctor(new_aff)
    }), 201

@affiliation_bp.route('/affiliations/doctor', methods=['GET'])
@jwt_required()
def get_doctor_affiliations():
    """
    Returns the doctor's active affiliations, pending applications, and complete association history.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'doctor':
        return jsonify({"error": "Access restricted to doctors."}), 403

    all_affs = DoctorHospitalAffiliation.query.filter_by(doctor_id=user.id).order_by(
        DoctorHospitalAffiliation.requested_at.desc()
    ).all()

    active = []
    pending = []
    history = []

    for aff in all_affs:
        formatted = format_affiliation_for_doctor(aff)
        if aff.status == 'active':
            active.append(formatted)
        elif aff.status == 'pending':
            pending.append(formatted)
        history.append(formatted)

    return jsonify({
        "success": True,
        "active": active,
        "pending": pending,
        "history": history,
        "totalActive": len(active)
    }), 200

@affiliation_bp.route('/affiliations/hospital', methods=['GET'])
@jwt_required()
def get_hospital_affiliations():
    """
    Returns the hospital's associated doctors, pending requests, and complete doctor history.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'hospital':
        return jsonify({"error": "Access restricted to hospitals."}), 403

    all_affs = DoctorHospitalAffiliation.query.filter_by(hospital_id=user.id).order_by(
        DoctorHospitalAffiliation.requested_at.desc()
    ).all()

    associated = []
    requested = []
    history = []

    for aff in all_affs:
        formatted = format_affiliation_for_hospital(aff)
        if aff.status == 'active':
            associated.append(formatted)
        elif aff.status == 'pending':
            requested.append(formatted)
        history.append(formatted)

    return jsonify({
        "success": True,
        "totalAssociated": len(associated),
        "associated": associated,
        "requested": requested,
        "history": history
    }), 200

@affiliation_bp.route('/affiliations/<affiliation_id>/respond', methods=['POST'])
@jwt_required()
def respond_affiliation(affiliation_id):
    """
    Hospital approves or rejects a pending doctor affiliation request.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'hospital':
        return jsonify({"error": "Access restricted to hospitals."}), 403

    aff = db.session.get(DoctorHospitalAffiliation, affiliation_id)
    if not aff or aff.hospital_id != user.id:
        return jsonify({"error": "Affiliation request not found."}), 404

    if aff.status != 'pending':
        return jsonify({"error": f"Affiliation request is already {aff.status}."}), 400

    data = request.get_json() or {}
    action = data.get('action', '').strip().lower()

    if action not in ['approve', 'reject']:
        return jsonify({"error": "Action must be 'approve' or 'reject'."}), 400

    doc_name = aff.doctor.name if aff.doctor else 'Doctor'

    if action == 'approve':
        aff.status = 'active'
        aff.start_date = utcnow()
        aff.responded_at = utcnow()
        msg = f"Dr. {doc_name} is now successfully associated with your hospital."
        action_name = 'AFFILIATION_APPROVED'
    else:
        aff.status = 'rejected'
        aff.responded_at = utcnow()
        msg = f"Affiliation request from Dr. {doc_name} has been rejected."
        action_name = 'AFFILIATION_REJECTED'

    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role='hospital',
        action=action_name,
        resource_type='doctor_hospital_affiliation',
        resource_id=aff.id,
        ip_address=request.remote_addr,
        details=f"Hospital {user.name} {action}ed affiliation for {doc_name}."
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": msg,
        "affiliation": format_affiliation_for_hospital(aff)
    }), 200

@affiliation_bp.route('/affiliations/<affiliation_id>/remove', methods=['POST'])
@jwt_required()
def remove_associated_doctor(affiliation_id):
    """
    Hospital removes an actively associated doctor with confirmation.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'hospital':
        return jsonify({"error": "Access restricted to hospitals."}), 403

    aff = db.session.get(DoctorHospitalAffiliation, affiliation_id)
    if not aff or aff.hospital_id != user.id:
        return jsonify({"error": "Affiliation record not found."}), 404

    if aff.status != 'active':
        return jsonify({"error": "Doctor is not currently actively associated with this hospital."}), 400

    doc_name = aff.doctor.name if aff.doctor else 'Doctor'

    aff.status = 'removed'
    aff.end_date = utcnow()

    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role='hospital',
        action='AFFILIATION_REMOVED',
        resource_type='doctor_hospital_affiliation',
        resource_id=aff.id,
        ip_address=request.remote_addr,
        details=f"Hospital {user.name} removed Dr. {doc_name} from active affiliations."
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": f"Dr. {doc_name} has been removed from this hospital's active staff.",
        "affiliation": format_affiliation_for_hospital(aff)
    }), 200

@affiliation_bp.route('/affiliations/<affiliation_id>/cancel', methods=['POST', 'DELETE'])
@jwt_required()
def cancel_affiliation_request(affiliation_id):
    """
    Doctor cancels their pending affiliation application.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user or user.role != 'doctor':
        return jsonify({"error": "Access restricted to doctors."}), 403

    aff = db.session.get(DoctorHospitalAffiliation, affiliation_id)
    if not aff or aff.doctor_id != user.id:
        return jsonify({"error": "Affiliation request not found."}), 404

    if aff.status != 'pending':
        return jsonify({"error": f"Cannot cancel an application that is {aff.status}."}), 400

    db.session.delete(aff)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": "Affiliation request cancelled successfully."
    }), 200
