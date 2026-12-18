from flask import Blueprint, request, jsonify
from flask_jwt_extended import jwt_required, get_jwt_identity
from backend.models import db, Case, User, AIConversation, AIMessage
from backend.routes.history_routes import check_case_access
from backend.services.ai_tools import resolve_case_instance
from backend.services.ai_service import (
    process_ai_query,
    commit_ai_proposal_to_history,
    get_or_create_conversation,
    get_active_model,
    get_active_model_provider,
    parse_ai_message_content,
    MAX_RETAINED_CONVERSATIONS
)

ai_bp = Blueprint('ai', __name__, url_prefix='/api/cases/<case_id>/ai')

def _authorize_ai_case_access(case_id):
    """Enforce mandatory case access / patient OTP consent on all AI endpoints."""
    case = resolve_case_instance(case_id)
    if not case:
        return None, None, (jsonify({"error": f"Case '{case_id}' not found."}), 404)
    user_id = get_jwt_identity()
    user = db.session.get(User, user_id)
    if not user:
        return None, None, (jsonify({"error": "User not found."}), 404)
    session_token = request.headers.get('X-Doctor-Access-Session') or request.args.get('session_token')
    if not check_case_access(case, user, session_token):
        return None, None, (jsonify({
            "error": "Access denied: Fresh patient OTP consent verification is required to use AI on this case."
        }), 403)
    return case, user, None

@ai_bp.route('/config', methods=['GET'])
@jwt_required()
def get_ai_model_config(case_id):
    """Returns the active AI model name and provider configured in the system."""
    return jsonify({
        "activeModel": get_active_model(),
        "provider": get_active_model_provider()
    }), 200

@ai_bp.route('/conversations', methods=['GET'])
@jwt_required()
def list_ai_conversations(case_id):
    """
    Requirement F:
    Store AI conversation history separately from Medical History.
    Retain and display only latest 5 AI chats in AI chat-history interface.
    Filters by resolved case (using case_code or case UUID as primary filter key).
    """
    case, user, err = _authorize_ai_case_access(case_id)
    if err:
        return err

    convs = AIConversation.query.filter_by(case_id=case.id, user_id=user.id)\
        .order_by(AIConversation.updated_at.desc(), AIConversation.created_at.desc())\
        .limit(MAX_RETAINED_CONVERSATIONS).all()

    return jsonify({
        "caseCode": case.case_code,
        "conversations": [{
            "id": c.id,
            "caseId": c.case_id,
            "userId": c.user_id,
            "title": c.title,
            "messageCount": c.messages.count(),
            "updatedAt": c.updated_at.isoformat() if c.updated_at else c.created_at.isoformat(),
            "createdAt": c.created_at.isoformat()
        } for c in convs]
    }), 200

@ai_bp.route('/conversations', methods=['POST'])
@jwt_required()
def create_new_conversation(case_id):
    """Requirement F: Start a separate conversation for the specific case."""
    case, user, err = _authorize_ai_case_access(case_id)
    if err:
        return err

    data = request.get_json() or {}
    title = data.get('title', 'Clinical Consultation').strip()
    conv = get_or_create_conversation(case.id, user.id, title=title)
    return jsonify({
        "success": True,
        "conversation": {
            "id": conv.id,
            "caseId": conv.case_id,
            "caseCode": case.case_code,
            "title": conv.title,
            "createdAt": conv.created_at.isoformat(),
            "updatedAt": conv.updated_at.isoformat()
        }
    }), 201

@ai_bp.route('/conversations/<conv_id>/messages', methods=['GET'])
@jwt_required()
def get_conversation_messages(case_id, conv_id):
    """Retrieves all persisted messages for a given AI conversation."""
    case, user, err = _authorize_ai_case_access(case_id)
    if err:
        return err

    conv = AIConversation.query.filter_by(id=conv_id, case_id=case.id, user_id=user.id).first()
    if not conv:
        return jsonify({"error": "Conversation not found."}), 404

    messages = AIMessage.query.filter_by(conversation_id=conv.id)\
        .order_by(AIMessage.created_at.asc()).all()

    formatted_messages = []
    for m in messages:
        if m.role == "ai":
            parsed = parse_ai_message_content(m.content)
            formatted_messages.append({
                "id": m.id,
                "conversationId": m.conversation_id,
                "role": "assistant",
                "content": parsed["content"],
                "createdAt": m.created_at.isoformat(),
                "canCommit": bool(parsed["proposed_commit"]),
                "proposedCommit": parsed["proposed_commit"],
                "isCommitted": bool(getattr(m, "is_committed", False))
            })
        else:
            formatted_messages.append({
                "id": m.id,
                "conversationId": m.conversation_id,
                "role": "user",
                "content": m.content,
                "createdAt": m.created_at.isoformat(),
                "canCommit": False,
                "proposedCommit": None,
                "isCommitted": False
            })

    return jsonify({
        "conversationId": conv.id,
        "caseCode": case.case_code,
        "title": conv.title,
        "messages": formatted_messages
    }), 200

@ai_bp.route('/conversations/<conv_id>', methods=['DELETE'])
@jwt_required()
def delete_conversation(case_id, conv_id):
    """Deletes an AI conversation."""
    case, user, err = _authorize_ai_case_access(case_id)
    if err:
        return err

    conv = AIConversation.query.filter_by(id=conv_id, case_id=case.id, user_id=user.id).first()
    if not conv:
        return jsonify({"error": "Conversation not found."}), 404

    db.session.delete(conv)
    db.session.commit()
    return jsonify({"success": True, "message": "Conversation deleted."}), 200

@ai_bp.route('/chat', methods=['POST'])
@jwt_required()
def chat_with_ai(case_id):
    """
    Requirement F:
    Separate temporary AI conversation.
    The AI must assist in preparing or refining finalized entries;
    it must NOT automatically copy the entire AI chat transcript into central Medical History.
    """
    case, user, err = _authorize_ai_case_access(case_id)
    if err:
        return err

    data = request.get_json() or {}
    query = data.get('query', '').strip()
    conv_id = data.get('conversationId')

    if not query:
        return jsonify({"error": "Query cannot be empty."}), 400

    result = process_ai_query(case.id, user, query, conversation_id=conv_id)
    result["case_code"] = case.case_code
    return jsonify(result), 200

@ai_bp.route('/commit-to-history', methods=['POST'])
@jwt_required()
def commit_to_history(case_id):
    """
    Requirement F:
    Only explicitly finalized, appropriately authorized medical updates should be committed
    to the authoritative history.
    """
    case, user, err = _authorize_ai_case_access(case_id)
    if err:
        return err

    data = request.get_json() or {}
    content = data.get('content', '').strip()
    entry_type = data.get('entryType', 'ai_summary')
    ai_message_id = data.get('aiMessageId')

    if not content:
        return jsonify({"error": "Finalized content cannot be empty."}), 400

    ai_msg = None
    if ai_message_id:
        ai_msg = db.session.get(AIMessage, ai_message_id)
        if ai_msg:
            conv = db.session.get(AIConversation, ai_msg.conversation_id)
            if not conv or conv.case_id != case.id or conv.user_id != user.id:
                return jsonify({"error": "Unauthorized AI message reference."}), 403
            if ai_msg.is_committed:
                return jsonify({"error": "This entry has already been committed to Medical History.", "alreadyCommitted": True}), 409

    result = commit_ai_proposal_to_history(case.id, user, content, entry_type=entry_type)
    if ai_msg:
        ai_msg.is_committed = True

    import uuid
    from backend.models import AuditLog, utcnow
    from backend.services.network_service import get_client_ip
    audit = AuditLog(
        id=str(uuid.uuid4()),
        actor_id=user.id,
        actor_role=user.role,
        action="AI_SUMMARY_COMMITTED",
        resource_type="medical_history",
        resource_id=case.id,
        ip_address=get_client_ip(),
        status="SUCCESS",
        details=f"Case: {case.case_code}, Type: {entry_type}",
        timestamp=utcnow()
    )
    db.session.add(audit)
    db.session.commit()

    return jsonify(result), 201
