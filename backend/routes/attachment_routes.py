import uuid
import base64
from flask import Blueprint, request, jsonify, Response
from flask_jwt_extended import jwt_required, get_jwt_identity, verify_jwt_in_request
from backend.models import db, Case, User, MedicalHistoryEntry, Attachment, AuditLog, utcnow
from backend.services.network_service import get_client_ip
from backend.services.mongodb_service import store_file, get_file, delete_file
from backend.routes.history_routes import check_case_access

attachment_bp = Blueprint('attachments', __name__, url_prefix='/api/cases/<case_id>/attachments')

@attachment_bp.route('/upload', methods=['POST'])
@jwt_required()
def upload_file_to_mongodb(case_id):
    """
    Requirement: Store medical file / photo / document in MongoDB,
    and return reference to be linked in SQL Attachment model.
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

    filename = "document"
    content_type = "application/octet-stream"
    file_bytes = b""

    # Case A: multipart/form-data upload
    if 'file' in request.files:
        uploaded_file = request.files['file']
        filename = request.form.get('name', '').strip() or uploaded_file.filename or "upload"
        content_type = uploaded_file.content_type or "application/octet-stream"
        file_bytes = uploaded_file.read()
    # Case B: JSON payload with base64 data
    elif request.is_json:
        data = request.get_json() or {}
        filename = data.get('name') or data.get('filename') or 'document'
        content_type = data.get('fileType', 'application/octet-stream').strip()
        data_b64 = data.get('dataBase64') or data.get('fileData', '')
        if data_b64:
            try:
                # Strip data URL prefix if present (e.g. data:image/png;base64,...)
                if ',' in data_b64:
                    data_b64 = data_b64.split(',', 1)[1]
                file_bytes = base64.b64decode(data_b64)
            except Exception as e:
                return jsonify({"error": f"Invalid base64 encoding: {str(e)}"}), 400

    if not file_bytes:
        return jsonify({"error": "No file content provided for upload."}), 400

    # Store file in MongoDB GridFS
    mongo_file_id = store_file(
        filename=filename,
        content_type=content_type,
        file_bytes=file_bytes,
        metadata={
            "uploaded_by": user.name,
            "uploader_id": user.id,
            "uploader_role": user.role,
            "case_id": case.id,
            "case_code": case.case_code
        }
    )

    attachment_id = str(uuid.uuid4())
    download_url = f"/api/cases/{case.case_code}/attachments/{attachment_id}/download?mongo_id={mongo_file_id}"

    # Create Attachment record referencing stored document
    attachment_record = Attachment(
        id=attachment_id,
        name=filename,
        file_type=(content_type or 'application/octet-stream')[:120],
        size_bytes=len(file_bytes),
        url=download_url,
        uploaded_by=user.name,
        uploaded_at=utcnow()
    )
    db.session.add(attachment_record)

    # Log file upload in AuditLog
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="ATTACHMENT_UPLOADED",
        resource_type="attachment",
        resource_id=attachment_id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Case: {case.case_code}, File: {filename}, Size: {len(file_bytes)} bytes",
        timestamp=utcnow()
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify({
        "success": True,
        "message": "Document uploaded successfully.",
        "attachment": {
            "id": attachment_id,
            "mongoFileId": mongo_file_id,
            "name": filename,
            "fileType": content_type,
            "sizeBytes": len(file_bytes),
            "url": download_url,
            "uploadedBy": user.name,
            "uploadedAt": utcnow().isoformat()
        }
    }), 201

@attachment_bp.route('/<attachment_id>/download', methods=['GET'])
def download_attachment(case_id, attachment_id):
    """
    Streams the real binary file from MongoDB GridFS.
    Renders inline in browser for photos/PDFs or triggers download.
    """
    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    # Optional authentication check
    try:
        verify_jwt_in_request(optional=True)
        user_id = get_jwt_identity()
        if user_id:
            user = db.session.get(User, user_id)
            session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
            if user and not check_case_access(case, user, session_token):
                return jsonify({"error": "Access denied: Patient consent verification required."}), 403
    except Exception:
        pass

    mongo_id = request.args.get('mongo_id')

    # Look up SQL Attachment record if mongo_id not in query
    if not mongo_id:
        att = db.session.get(Attachment, attachment_id)
        if att and att.url:
            if 'mongo_id=' in att.url:
                mongo_id = att.url.split('mongo_id=')[-1].split('&')[0]
            elif att.url.startswith('mongo:'):
                mongo_id = att.url.split('mongo:')[-1]

    file_result = get_file(mongo_id or attachment_id)
    if not file_result:
        return jsonify({"error": "Document not found."}), 404

    file_bytes, content_type, filename = file_result

    # Log document access
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=get_jwt_identity(),
        actor_role="viewer",
        action="DOCUMENT_VIEWED",
        resource_type="attachment",
        resource_id=attachment_id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Case: {case.case_code}, Document: {filename}",
        timestamp=utcnow()
    )
    db.session.add(audit)
    db.session.commit()

    return Response(
        file_bytes,
        mimetype=content_type,
        headers={
            "Content-Disposition": f"inline; filename=\"{filename}\"",
            "Content-Length": str(len(file_bytes)),
            "Cache-Control": "private, max-age=3600"
        }
    )

@attachment_bp.route('/<attachment_id>', methods=['GET'])
@jwt_required()
def get_attachment_info(case_id, attachment_id):
    """Retrieves attachment metadata and download reference."""
    case = db.session.get(Case, case_id) or Case.query.filter_by(case_code=case_id.upper()).first()
    if not case:
        return jsonify({"error": "Case not found."}), 404

    attachment = db.session.get(Attachment, attachment_id)
    if not attachment:
        return jsonify({"error": "Attachment not found."}), 404

    return jsonify({
        "id": attachment.id,
        "name": attachment.name,
        "fileType": attachment.file_type,
        "url": attachment.url,
        "sizeBytes": attachment.size_bytes,
        "uploadedBy": attachment.uploaded_by,
        "uploadedAt": attachment.uploaded_at.isoformat()
    }), 200
