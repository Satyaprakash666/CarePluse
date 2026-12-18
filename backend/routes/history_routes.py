import uuid
from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from backend.models import (
    db, Case, User, MedicalHistoryEntry, Attachment, EditAudit,
    CaseAccessPermission, AuditLog, AIConversation, AIMessage, utcnow
)
from backend.services.network_service import get_client_ip

history_bp = Blueprint('history', __name__, url_prefix='/api/cases/<case_id>/history')

def check_case_access(case, user, session_token=None):
    """
    Verify viewer has verified permission to view this case's medical history.
    Enforces that doctor access requires fresh patient consent OTP verification,
    respects access scoping (Option A vs Option B), and strictly isolates hidden cases.
    """
    if user.role == 'admin':
        return True
    if case.patient_id == user.id:
        return True

    # Doctors and hospital users MUST NOT access hidden cases
    if case.is_hidden:
        return False

    # Doctor/Hospital: Check active CaseAccessPermission
    now = utcnow()
    query = CaseAccessPermission.query.filter_by(
        user_id=user.id,
        is_active=True
    ).filter(
        (CaseAccessPermission.expires_at == None) | (CaseAccessPermission.expires_at > now)
    )
    if session_token:
        query = query.filter_by(session_token=session_token)

    active_perms = query.all()
    for perm in active_perms:
        # Option A: Scoped strictly to the single selected case
        if perm.access_scope == 'case' and perm.case_id == case.id:
            return True
        # Option B: Scoped to all eligible non-hidden cases of the patient
        if perm.access_scope == 'patient' and perm.granted_by_patient_id == case.patient_id:
            return True

    return False

@history_bp.route('', methods=['GET'])
@jwt_required()
def get_case_history(case_id):
    """
    Requirement D:
    Chronological, group-chat-style persistent medical record.
    Preserves creation time and last-update timestamp separately.
    Returns entries with viewer-specific alignment metadata.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
    if not check_case_access(case, user, session_token):
        return jsonify({"error": "Access denied: Patient consent verification via OTP required."}), 403

    entries = MedicalHistoryEntry.query.filter_by(case_id=case.id, is_archived=False)\
        .order_by(MedicalHistoryEntry.created_at.asc()).all()

    feed = []
    for entry in entries:
        attachments = [{
            "id": att.id,
            "name": att.name,
            "fileType": att.file_type,
            "url": att.url,
            "sizeBytes": att.size_bytes,
            "uploadedBy": att.uploaded_by,
            "uploadedAt": att.uploaded_at.isoformat() if att.uploaded_at else None
        } for att in entry.attachments]

        edits = [{
            "id": audit.id,
            "editedByName": audit.edited_by_name,
            "previousContent": audit.previous_content,
            "reason": audit.reason,
            "editedAt": audit.edited_at.isoformat() if audit.edited_at else None
        } for audit in entry.edit_history]

        feed.append({
            "id": entry.id,
            "caseId": case.id,
            "caseCode": case.case_code,
            "authorId": entry.author_id,
            "authorRole": entry.author_role,
            "authorName": entry.author_name,
            "content": entry.content,
            "entryType": entry.entry_type,
            # Requirement D: Separate creation timestamp and last-update timestamp
            "createdAt": entry.created_at.isoformat(),
            "updatedAt": entry.updated_at.isoformat(),
            # Requirement D: Viewer-specific alignment rule
            "isCurrentViewer": (entry.author_id == user.id),
            "alignment": "right" if entry.author_id == user.id else "left",
            "isEdited": entry.is_edited,
            "isAiGenerated": entry.is_ai_generated,
            "attachments": attachments,
            "editAudits": edits
        })

    return jsonify({
        "caseId": case.id,
        "caseCode": case.case_code,
        "caseTitle": case.title,
        "viewerId": user.id,
        "viewerRole": user.role,
        "entries": feed
    }), 200

@history_bp.route('', methods=['POST'])
@jwt_required()
def add_history_entry(case_id):
    """
    Requirement D:
    Add persistent chronological entry to Medical History.
    Preserves author identity, creation time, and update time.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
    if not check_case_access(case, user, session_token):
        return jsonify({"error": "Access denied: Patient consent verification via OTP required."}), 403

    data = request.get_json() or {}
    content = data.get('content', '').strip()
    entry_type = data.get('entryType', 'note')
    is_ai_generated = bool(data.get('isAiGenerated', False))

    if not content:
        return jsonify({"error": "Entry content cannot be empty."}), 400

    now = utcnow()
    entry = MedicalHistoryEntry(
        id=str(uuid.uuid4()),
        case_id=case.id,
        author_id=user.id,
        author_role=user.role,
        author_name=user.name,
        content=content,
        entry_type=entry_type,
        is_ai_generated=is_ai_generated,
        is_archived=False,
        created_at=now,
        updated_at=now
    )
    db.session.add(entry)
    case.updated_at = now

    # Check if attachment metadata or binary was provided
    attachment_obj = data.get('attachment')
    saved_attachments = []
    if attachment_obj and isinstance(attachment_obj, dict):
        att_name = attachment_obj.get('name', 'Document').strip()
        att_type = attachment_obj.get('fileType', 'application/octet-stream').strip()
        att_url = attachment_obj.get('url', '').strip()
        att_size = int(attachment_obj.get('sizeBytes', 0))
        mongo_id = attachment_obj.get('mongoFileId', '')

        if attachment_obj.get('dataBase64'):
            import base64
            from backend.services.mongodb_service import store_file
            b64_raw = attachment_obj.get('dataBase64')
            if ',' in b64_raw:
                b64_raw = b64_raw.split(',', 1)[1]
            try:
                f_bytes = base64.b64decode(b64_raw)
                mongo_id = store_file(att_name, att_type, f_bytes, {
                    "uploaded_by": user.name,
                    "case_id": case.id,
                    "entry_id": entry.id
                })
                att_size = len(f_bytes)
            except Exception:
                pass

        att_id = attachment_obj.get('id') or str(uuid.uuid4())
        download_url = f"/api/cases/{case.case_code}/attachments/{att_id}/download?mongo_id={mongo_id}"
        final_url = download_url if mongo_id else (att_url or download_url)

        existing_att = db.session.get(Attachment, att_id)
        if existing_att:
            if not existing_att.entry_id:
                existing_att.entry_id = entry.id
            attachment = existing_att
        else:
            attachment = Attachment(
                id=att_id,
                entry_id=entry.id,
                name=att_name,
                file_type=(att_type or 'application/octet-stream')[:120],
                url=final_url,
                size_bytes=att_size,
                uploaded_by=user.name,
                uploaded_at=now
            )
            db.session.add(attachment)
        saved_attachments.append({
            "id": attachment.id,
            "name": attachment.name,
            "fileType": attachment.file_type,
            "url": attachment.url,
            "sizeBytes": attachment.size_bytes,
            "uploadedBy": attachment.uploaded_by,
            "uploadedAt": attachment.uploaded_at.isoformat()
        })

    # Audit log entry creation
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="HISTORY_ENTRY_ADDED",
        resource_type="medical_history",
        resource_id=entry.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Case: {case.case_code}, Type: {entry_type}"
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": "Medical History entry added successfully.",
        "entry": {
            "id": entry.id,
            "authorId": entry.author_id,
            "authorRole": entry.author_role,
            "authorName": entry.author_name,
            "content": entry.content,
            "entryType": entry.entry_type,
            "attachments": saved_attachments,
            "createdAt": entry.created_at.isoformat(),
            "updatedAt": entry.updated_at.isoformat(),
            "isCurrentViewer": True,
            "alignment": "right"
        }
    }), 201

@history_bp.route('/<entry_id>', methods=['PUT'])
@jwt_required()
def edit_history_entry(case_id, entry_id):
    """
    Requirement D:
    Edit existing entry while preserving audit trail in edit_audits table.
    Updates last-update timestamp without modifying original creation timestamp.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    entry = db.session.get(MedicalHistoryEntry, entry_id)
    if not entry:
        return jsonify({"error": "Medical History entry not found."}), 404

    # Only original author, doctor, or admin can edit
    if entry.author_id != user.id and user.role not in ['doctor', 'admin']:
        return jsonify({"error": "Unauthorized to edit this entry."}), 403

    data = request.get_json() or {}
    new_content = data.get('content', '').strip()
    reason = data.get('reason', 'Correction/amendment').strip()
    ai_message_id = data.get('aiMessageId')

    if not new_content:
        return jsonify({"error": "Updated content cannot be empty."}), 400

    ai_msg = None
    if ai_message_id:
        ai_msg = db.session.get(AIMessage, ai_message_id)
        if ai_msg:
            conv = db.session.get(AIConversation, ai_msg.conversation_id)
            if not conv or conv.case_id != entry.case_id or conv.user_id != user.id:
                return jsonify({"error": "Unauthorized AI message reference."}), 403
            if ai_msg.is_committed:
                return jsonify({"error": "This edit has already been applied to Medical History.", "alreadyCommitted": True}), 409

    now = utcnow()
    # Save edit audit record
    audit = EditAudit(
        id=str(uuid.uuid4()),
        entry_id=entry.id,
        edited_by_id=user.id,
        edited_by_name=user.name,
        previous_content=entry.content,
        reason=reason,
        edited_at=now
    )
    db.session.add(audit)

    entry.content = new_content
    entry.is_edited = True
    entry.updated_at = now
    case = db.session.get(Case, entry.case_id)
    if case:
        case.updated_at = now
    if ai_msg:
        ai_msg.is_committed = True

    audit_log = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="HISTORY_ENTRY_EDITED",
        resource_type="medical_history",
        resource_id=entry.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Reason: {reason}"
    )
    db.session.add(audit_log)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": "Entry updated and audit trail preserved.",
        "entry": {
            "id": entry.id,
            "content": entry.content,
            "createdAt": entry.created_at.isoformat(),
            "updatedAt": entry.updated_at.isoformat(),
            "isEdited": True
        }
    }), 200

@history_bp.route('/<entry_id>/attachments', methods=['POST'])
@jwt_required()
def add_attachment(case_id, entry_id):
    """
    Requirement D & Phase 3:
    Protected file attachment creation for a medical history entry.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
    if not check_case_access(case, user, session_token):
        return jsonify({"error": "Access denied: Patient consent verification required."}), 403

    entry = db.session.get(MedicalHistoryEntry, entry_id)
    if not entry or entry.case_id != case.id:
        return jsonify({"error": "Medical history entry not found for this case."}), 404

    data = request.get_json() or {}
    name = data.get('name', 'Document').strip()
    file_type = data.get('fileType', 'application/pdf').strip()
    url = data.get('url', '').strip()
    size_bytes = int(data.get('sizeBytes', 0))

    if not url:
        return jsonify({"error": "Storage reference URL is required."}), 400

    now = utcnow()
    attachment = Attachment(
        id=str(uuid.uuid4()),
        entry_id=entry.id,
        name=name,
        file_type=file_type,
        url=url,
        size_bytes=size_bytes,
        uploaded_by=user.name,
        uploaded_at=now
    )
    db.session.add(attachment)

    audit_log = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="ATTACHMENT_UPLOADED",
        resource_type="attachment",
        resource_id=attachment.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"File: {name}, Type: {file_type}"
    )
    db.session.add(audit_log)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": "Attachment registered securely.",
        "attachment": {
            "id": attachment.id,
            "name": attachment.name,
            "fileType": attachment.file_type,
            "sizeBytes": attachment.size_bytes,
            "uploadedBy": attachment.uploaded_by,
            "uploadedAt": attachment.uploaded_at.isoformat()
        }
    }), 201

@history_bp.route('/attachments/<attachment_id>', methods=['GET'])
@jwt_required()
def get_attachment(case_id, attachment_id):
    """
    Requirement D & Phase 3:
    Protected authenticated download/access route for sensitive medical documents.
    """
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "User not found."}), 404

    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
    if not check_case_access(case, user, session_token):
        return jsonify({"error": "Access denied: Patient consent verification required."}), 403

    attachment = db.session.get(Attachment, attachment_id)
    if not attachment:
        return jsonify({"error": "Attachment not found."}), 404

    # Log document access in AuditLog
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="SENSITIVE_DOCUMENT_ACCESSED",
        resource_type="attachment",
        resource_id=attachment.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Case: {case.case_code}, Document: {attachment.name}"
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "id": attachment.id,
        "name": attachment.name,
        "fileType": attachment.file_type,
        "url": attachment.url,
        "sizeBytes": attachment.size_bytes,
        "uploadedBy": attachment.uploaded_by,
        "uploadedAt": attachment.uploaded_at.isoformat()
    }), 200
