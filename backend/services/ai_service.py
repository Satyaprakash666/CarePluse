"""
CarePluse AI Agent Service.
Integrates LangChain tool calling architecture with Gemini & OpenAI models,
clinical decision support tools, and case-scoped conversational isolation.
"""
import os
import re
import uuid
import json
import difflib
import logging
import requests
from typing import Dict, Any, List, Optional, Tuple
from datetime import datetime, timezone

from backend.config import Config
from backend.models import db, Case, User, AIConversation, AIMessage, MedicalHistoryEntry, utcnow
from backend.services.ai_tools import (
    CLINICAL_TOOLS_SCHEMA,
    AVAILABLE_TOOLS,
    execute_tool_call,
    resolve_case_instance,
    get_case_patient_data
)

logger = logging.getLogger(__name__)

# Max conversations retained per user and case (Requirement F)
MAX_RETAINED_CONVERSATIONS = getattr(Config, 'AI_RETENTION_CHAT_LIMIT', 5)

# ------------------------------------------------------------------------------
# Central Model Selection (Configured in 1 place via backend/config.py or .env)
# ------------------------------------------------------------------------------
def get_active_model() -> str:
    """Returns the configured model string (e.g. 'qwen/qwen3.8-27b', 'gemini-1.5-flash', 'gpt-4o')."""
    return getattr(Config, 'CAREPLUSE_AI_MODEL', os.getenv('CAREPLUSE_AI_MODEL', 'qwen/qwen3.8-27b')).strip()

def get_active_model_provider() -> str:
    """Detects provider: 'groq', 'gemini', or 'openai'."""
    groq_key = getattr(Config, 'GROQ_API_KEY', '') or os.getenv('GROQ_API_KEY', '')
    gemini_key = getattr(Config, 'GEMINI_API_KEY', '') or os.getenv('GEMINI_API_KEY', '')
    openai_key = getattr(Config, 'OPENAI_API_KEY', '') or os.getenv('OPENAI_API_KEY', '')

    # If any key starts with 'gsk_', it is a Groq API key
    if (gemini_key and gemini_key.startswith('gsk_')) or (groq_key and groq_key.startswith('gsk_')):
        return 'groq'

    model = get_active_model().lower()
    if 'qwen' in model or 'llama' in model or 'gpt-oss' in model or groq_key:
        return 'groq'
    elif 'gemini' in model or (gemini_key and gemini_key.startswith('AIza')):
        return 'gemini'
    elif 'gpt' in model or 'o1' in model or 'o3' in model or openai_key:
        return 'openai'
    return 'groq'

# ------------------------------------------------------------------------------
# Commit Proposal Serialization Helpers
# ------------------------------------------------------------------------------
COMMIT_MARKER_PREFIX = "\n<!--CAREPLUSE_COMMIT:"
COMMIT_MARKER_SUFFIX = "-->"

def serialize_ai_message_content(text: str, proposed_commit: Optional[Dict[str, Any]]) -> str:
    """Appends structured commit proposal marker safely into AIMessage text."""
    if not proposed_commit:
        return text
    return f"{text}{COMMIT_MARKER_PREFIX}{json.dumps(proposed_commit)}{COMMIT_MARKER_SUFFIX}"

def parse_ai_message_content(raw_content: str) -> Dict[str, Any]:
    """Extracts clean text and optional proposed_commit dict from stored AIMessage content."""
    if not raw_content or COMMIT_MARKER_PREFIX not in raw_content:
        return {"content": raw_content or "", "proposed_commit": None}
    try:
        idx = raw_content.rfind(COMMIT_MARKER_PREFIX)
        clean_text = raw_content[:idx].rstrip()
        tail = raw_content[idx + len(COMMIT_MARKER_PREFIX):]
        end_idx = tail.rfind(COMMIT_MARKER_SUFFIX)
        json_str = tail[:end_idx] if end_idx != -1 else tail
        proposed = json.loads(json_str)
        return {"content": clean_text, "proposed_commit": proposed}
    except Exception:
        return {"content": raw_content, "proposed_commit": None}

# ------------------------------------------------------------------------------
# Conversation Management (Isolated per Case and User, max 5 retained)
# ------------------------------------------------------------------------------

def get_or_create_conversation(case_identifier: str, user_id: str, title="Clinical Consultation") -> AIConversation:
    """
    Finds or creates a temporary AI conversation for a specific case and user.
    Maintains strict 5-chat retention limit per Requirement F.
    """
    case = resolve_case_instance(case_identifier)
    actual_case_id = case.id if case else case_identifier

    try:
        new_conv = AIConversation(
            id=str(uuid.uuid4()),
            case_id=actual_case_id,
            user_id=user_id,
            title=title[:180],
            created_at=utcnow(),
            updated_at=utcnow()
        )
        db.session.add(new_conv)
        db.session.flush()

        # Enforce max 5 conversations per user and case
        all_convs = AIConversation.query.filter_by(case_id=actual_case_id, user_id=user_id)\
            .order_by(AIConversation.updated_at.desc(), AIConversation.created_at.desc()).all()

        if len(all_convs) > MAX_RETAINED_CONVERSATIONS:
            for old_c in all_convs[MAX_RETAINED_CONVERSATIONS:]:
                db.session.delete(old_c)

        db.session.commit()
        return new_conv
    except Exception as e:
        db.session.rollback()
        logger.error(f"Error creating conversation: {e}")
        raise e

# ------------------------------------------------------------------------------
# External LLM Callers (Gemini & OpenAI with Function Calling)
# ------------------------------------------------------------------------------

def call_gemini_with_tools(
    model_name: str,
    api_key: str,
    system_instruction: str,
    messages_history: List[Dict[str, str]],
    query: str,
    case_identifier: str
) -> Optional[Dict[str, Any]]:
    """
    Calls Google Gemini REST API with tool calling (function declarations).
    Executes returned function calls and performs multi-turn synthesis.
    """
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent?key={api_key}"
    
    # Format tools for Gemini functionDeclarations
    tools_payload = [{
        "function_declarations": CLINICAL_TOOLS_SCHEMA
    }]

    contents = []
    # Add historical messages (stripping stored commit markers)
    for msg in messages_history[-6:]:
        role = "user" if msg.get("role") == "user" else "model"
        clean_hist = parse_ai_message_content(msg.get("content", ""))["content"]
        contents.append({
            "role": role,
            "parts": [{"text": clean_hist}]
        })

    # Add current user query
    contents.append({
        "role": "user",
        "parts": [{"text": f"[Case Identifier: {case_identifier}]\n{query}"}]
    })

    payload = {
        "system_instruction": {
            "parts": [{"text": system_instruction}]
        },
        "contents": contents,
        "tools": tools_payload
    }

    tools_used = []
    proposed_commit = None
    try:
        # Iterative multi-turn tool calling loop (supports chaining multiple tools)
        for _ in range(5):
            resp = requests.post(url, json=payload, timeout=20)
            if resp.status_code != 200:
                logger.warning(f"Gemini API returned status {resp.status_code}: {resp.text}")
                return None

            result = resp.json()
            candidates = result.get("candidates", [])
            if not candidates:
                return None

            first_candidate = candidates[0]
            content_parts = first_candidate.get("content", {}).get("parts", [])

            function_calls = [p["functionCall"] for p in content_parts if "functionCall" in p]
            if function_calls:
                contents.append({
                    "role": "model",
                    "parts": [{"functionCall": fc} for fc in function_calls]
                })
                func_responses = []
                for fc in function_calls:
                    fn_name = fc.get("name")
                    fn_args = fc.get("args", {}) or {}
                    if "case_identifier" not in fn_args:
                        fn_args["case_identifier"] = case_identifier

                    tool_output = execute_tool_call(fn_name, fn_args)
                    tools_used.append(fn_name)
                    if fn_name in ("propose_medical_history_commit", "propose_medical_history_edit") and isinstance(tool_output, dict) and tool_output.get("proposal_ready"):
                        proposed_commit = tool_output.get("proposed_commit")

                    func_responses.append({
                        "functionResponse": {
                            "name": fn_name,
                            "response": {"result": tool_output}
                        }
                    })

                contents.append({
                    "role": "function",
                    "parts": func_responses
                })
                payload["contents"] = contents
                continue

            # Direct text answer without further tool calls
            text_parts = [p.get("text", "") for p in content_parts if "text" in p]
            final_text = "".join(text_parts).strip()
            if final_text:
                return {
                    "response": final_text,
                    "tools_used": list(dict.fromkeys(tools_used)),
                    "model_used": model_name,
                    "proposed_commit": proposed_commit
                }
            break

    except Exception as e:
        logger.warning(f"Error during Gemini call: {e}")
        return None

    return None

# ------------------------------------------------------------------------------
# LLM Response Sanitization & Groq Tool-Call Recovery Helpers
# ------------------------------------------------------------------------------

_SCHEMA_PARAM_TYPES: Dict[str, Dict[str, str]] = {
    tool["name"]: {
        pname: pdef.get("type", "string")
        for pname, pdef in (tool.get("parameters", {}).get("properties", {}) or {}).items()
    }
    for tool in CLINICAL_TOOLS_SCHEMA
}

def _clean_llm_response_text(text: str) -> str:
    """Removes leaked reasoning (<think>) or raw XML/tool_call markup from model text."""
    if not text:
        return ""
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"<tool_call>[\s\S]*?</tool_call>", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"<function=[^>]+>[\s\S]*?</function>", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()

def _resolve_tool_name(raw_name: str) -> Optional[str]:
    """Resolves exact or near-miss hallucinated tool names (e.g. minor typos) to AVAILABLE_TOOLS."""
    clean = (raw_name or "").strip()
    if not clean:
        return None
    if clean in AVAILABLE_TOOLS:
        return clean
    matches = difflib.get_close_matches(clean, list(AVAILABLE_TOOLS.keys()), n=1, cutoff=0.75)
    return matches[0] if matches else None

def _coerce_tool_args(fn_name: str, raw_args: Dict[str, Any]) -> Dict[str, Any]:
    """Coerces stringified XML parameter values to schema-expected types where applicable."""
    param_types = _SCHEMA_PARAM_TYPES.get(fn_name, {})
    coerced: Dict[str, Any] = {}
    for k, v in (raw_args or {}).items():
        expected = param_types.get(k)
        if isinstance(v, str):
            val_str = v.strip()
            if expected == "integer":
                try:
                    coerced[k] = int(val_str)
                    continue
                except ValueError:
                    pass
            elif expected == "boolean":
                if val_str.lower() in ("true", "false"):
                    coerced[k] = (val_str.lower() == "true")
                    continue
            coerced[k] = val_str
        else:
            coerced[k] = v
    return coerced

def _parse_failed_generation_tool_calls(failed_generation: str) -> Tuple[str, List[Tuple[str, Dict[str, Any]]]]:
    """
    Extracts clean prose and recoverable (tool_name, args) pairs from Groq's
    `tool_use_failed` `failed_generation` payload (XML <function=...> or JSON <tool_call>).
    """
    if not failed_generation:
        return "", []

    clean_prose = _clean_llm_response_text(failed_generation)
    parsed_calls: List[Tuple[str, Dict[str, Any]]] = []

    blocks = re.findall(r"<tool_call>\s*([\s\S]*?)\s*</tool_call>", failed_generation, flags=re.IGNORECASE)
    if not blocks:
        # Some models emit <function=...>...</function> without <tool_call> wrapper
        bare_funcs = re.findall(r"(<function=[^>]+>[\s\S]*?</function>)", failed_generation, flags=re.IGNORECASE)
        blocks = bare_funcs

    for block in blocks:
        block_str = block.strip()
        # 1. XML format: <function=name><parameter=k>v</parameter>...</function>
        fn_match = re.search(r"<function=([^>\s]+)\s*>([\s\S]*?)</function>", block_str, flags=re.IGNORECASE)
        if fn_match:
            resolved_name = _resolve_tool_name(fn_match.group(1))
            if not resolved_name:
                continue
            params_body = fn_match.group(2)
            raw_args: Dict[str, Any] = {}
            for p_name, p_val in re.findall(r"<parameter=([^>\s]+)\s*>([\s\S]*?)</parameter>", params_body, flags=re.IGNORECASE):
                raw_args[p_name.strip()] = p_val.strip()
            parsed_calls.append((resolved_name, _coerce_tool_args(resolved_name, raw_args)))
            continue

        # 2. JSON format inside <tool_call>...</tool_call>
        try:
            obj = json.loads(block_str)
            if isinstance(obj, dict):
                resolved_name = _resolve_tool_name(obj.get("name", ""))
                args_val = obj.get("arguments") if "arguments" in obj else obj.get("parameters", {})
                if isinstance(args_val, str):
                    args_val = json.loads(args_val)
                if resolved_name and isinstance(args_val, dict):
                    parsed_calls.append((resolved_name, _coerce_tool_args(resolved_name, args_val)))
        except Exception:
            continue

    return clean_prose, parsed_calls

def call_openai_with_tools(
    model_name: str,
    api_key: str,
    system_instruction: str,
    messages_history: List[Dict[str, str]],
    query: str,
    case_identifier: str,
    base_url: str = "https://api.openai.com/v1"
) -> Optional[Dict[str, Any]]:
    """
    Calls OpenAI-compatible (Groq / OpenAI) chat completions API with multi-turn tool calling.
    Supports chaining multiple tools and recovering from Groq tool_use_failed XML/typo errors.
    """
    url = f"{base_url.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json"
    }

    tools = [{"type": "function", "function": t} for t in CLINICAL_TOOLS_SCHEMA]

    messages = [{"role": "system", "content": system_instruction}]
    for m in messages_history[-6:]:
        role = "assistant" if m.get("role") == "ai" else "user"
        clean_hist = parse_ai_message_content(m.get("content", ""))["content"]
        messages.append({"role": role, "content": clean_hist})
    messages.append({"role": "user", "content": f"[Case Identifier: {case_identifier}] {query}"})

    tools_used = []
    proposed_commit = None
    active_model = model_name
    fallback_models = [m for m in ["openai/gpt-oss-120b", "openai/gpt-oss-20b"] if m != model_name] if "groq.com" in base_url else []

    try:
        # Multi-turn loop up to 5 tool-chaining iterations
        for _ in range(5):
            payload = {
                "model": active_model,
                "messages": messages,
                "tools": tools,
                "temperature": 0.2
            }
            resp = requests.post(url, headers=headers, json=payload, timeout=25)

            # Handle Groq 400 tool_use_failed (e.g. minor tool name typo or XML tool syntax)
            recovered_from_400 = False
            if resp.status_code == 400:
                try:
                    err_body = resp.json().get("error", {})
                except Exception:
                    err_body = {}
                if err_body.get("code") == "tool_use_failed" and err_body.get("failed_generation"):
                    clean_prose, parsed_calls = _parse_failed_generation_tool_calls(err_body["failed_generation"])
                    if parsed_calls:
                        logger.warning(f"Recovered {len(parsed_calls)} tool call(s) from Groq tool_use_failed on {active_model}")
                        synthetic_tool_calls = []
                        tool_result_messages = []
                        for idx, (fn_name, fn_args) in enumerate(parsed_calls):
                            if "case_identifier" not in fn_args:
                                fn_args["case_identifier"] = case_identifier
                            tool_out = execute_tool_call(fn_name, fn_args)
                            tools_used.append(fn_name)
                            if fn_name in ("propose_medical_history_commit", "propose_medical_history_edit") and isinstance(tool_out, dict) and tool_out.get("proposal_ready"):
                                proposed_commit = tool_out.get("proposed_commit")
                            call_id = f"recovered_{uuid.uuid4().hex[:12]}_{idx}"
                            synthetic_tool_calls.append({
                                "id": call_id,
                                "type": "function",
                                "function": {"name": fn_name, "arguments": json.dumps(fn_args)}
                            })
                            tool_result_messages.append({
                                "role": "tool",
                                "tool_call_id": call_id,
                                "content": json.dumps(tool_out)
                            })

                        # If a commit/edit proposal was prepared and prose is already present, return cleanly
                        if proposed_commit and clean_prose:
                            return {
                                "response": clean_prose,
                                "tools_used": list(dict.fromkeys(tools_used)),
                                "model_used": active_model,
                                "proposed_commit": proposed_commit
                            }

                        messages.append({"role": "assistant", "tool_calls": synthetic_tool_calls})
                        messages.extend(tool_result_messages)
                        recovered_from_400 = True

            if recovered_from_400:
                continue

            # If Groq hits 429, unrecoverable 400 tool_use_failed, or 5xx, rotate to next fallback model
            while resp.status_code in (400, 404, 429, 500, 502, 503) and fallback_models:
                next_model = fallback_models.pop(0)
                logger.warning(f"Status {resp.status_code} on {active_model}; rotating to {next_model}")
                active_model = next_model
                payload["model"] = active_model
                resp = requests.post(url, headers=headers, json=payload, timeout=25)

            if resp.status_code != 200:
                logger.warning(f"LLM API returned status {resp.status_code}: {resp.text}")
                return None

            data = resp.json()
            choice = data.get("choices", [{}])[0].get("message", {})
            tool_calls = choice.get("tool_calls")

            if tool_calls:
                # Append the assistant tool_calls message ONCE before appending tool results
                assistant_msg = {
                    "role": "assistant",
                    "tool_calls": tool_calls
                }
                if choice.get("content"):
                    assistant_msg["content"] = choice["content"]
                messages.append(assistant_msg)

                for tc in tool_calls:
                    fn_name = tc.get("function", {}).get("name")
                    fn_args_str = tc.get("function", {}).get("arguments", "{}")
                    try:
                        fn_args = json.loads(fn_args_str) if isinstance(fn_args_str, str) else (fn_args_str or {})
                    except Exception:
                        fn_args = {}
                    resolved_fn = _resolve_tool_name(fn_name) or fn_name
                    if "case_identifier" not in fn_args:
                        fn_args["case_identifier"] = case_identifier

                    tool_out = execute_tool_call(resolved_fn, fn_args)
                    tools_used.append(resolved_fn)
                    if resolved_fn in ("propose_medical_history_commit", "propose_medical_history_edit") and isinstance(tool_out, dict) and tool_out.get("proposal_ready"):
                        proposed_commit = tool_out.get("proposed_commit")

                    messages.append({
                        "role": "tool",
                        "tool_call_id": tc.get("id"),
                        "content": json.dumps(tool_out)
                    })
                continue

            content = _clean_llm_response_text(choice.get("content", ""))
            if content:
                return {
                    "response": content,
                    "tools_used": list(dict.fromkeys(tools_used)),
                    "model_used": active_model,
                    "proposed_commit": proposed_commit
                }
            break
    except Exception as e:
        logger.warning(f"Error calling LLM API: {e}")
        return None

    return None

# ------------------------------------------------------------------------------
# Direct Clinical Tool Execution (Concise / Offline Fallback)
# ------------------------------------------------------------------------------

def generate_offline_clinical_response(
    case: Case,
    user: User,
    query: str
) -> Dict[str, Any]:
    """
    Concise real-data tool execution fallback when external LLM is offline or in test environments.
    Executes actual tools without bulky hardcoded static templates.
    """
    q_lower = query.lower()
    tools_used = []
    case_ident = case.case_code or case.id
    response_lines = []

    is_edit_req = any(k in q_lower for k in ["edit", "amend", "last entry", "wrong", "remove"])

    # Check for vitals or triage calculation (skip if this is an edit/removal instruction)
    if not is_edit_req and any(k in q_lower for k in ["vital", "triage", "bp", "pressure", "pulse", "map"]):
        v_data = execute_tool_call("lookup_patient_vitals_and_allergies", {"case_identifier": case_ident})
        t_data = execute_tool_call("calculate_clinical_triage_score", {"case_identifier": case_ident})
        tools_used.extend(["lookup_patient_vitals_and_allergies", "calculate_clinical_triage_score"])
        response_lines.append(
            f"Vitals on file for Case {case.case_code}: BP {v_data.get('blood_pressure')}, Pulse {v_data.get('pulse_rate')}. "
            f"Mean Arterial Pressure: {t_data.get('mean_arterial_pressure_map')} mmHg (Triage Tier: {t_data.get('triage_tier')})."
        )

    # Check for drug contraindication
    if any(k in q_lower for k in ["prescribe", "drug", "medication", "amox", "penicillin", "allergy", "contraindicat"]):
        detected_med = "Amoxicillin" if "amox" in q_lower else "Penicillin" if "penicillin" in q_lower else "Medication"
        d_data = execute_tool_call("check_drug_contraindications", {"case_identifier": case_ident, "medication": detected_med})
        tools_used.append("check_drug_contraindications")
        status = "CONTRAINDICATION DETECTED" if d_data.get("contraindicated") else "No direct contraindication"
        response_lines.append(f"Pharmacology check for {detected_med}: {status}. Alerts: {', '.join(d_data.get('alerts', []))}")

    # Check for assigned doctor or full case details
    if any(k in q_lower for k in ["doctor", "assign", "physician", "specialist", "hospital", "detail", "case"]):
        c_data = execute_tool_call("get_case_full_details", {"case_identifier": case_ident})
        tools_used.append("get_case_full_details")
        doc_id = c_data.get("responsible_doctor_id")
        if doc_id:
            doc_data = execute_tool_call("get_doctor_details", {"doctor_identifier": doc_id})
            tools_used.append("get_doctor_details")
            response_lines.append(
                f"Assigned Doctor for Case {case.case_code}: Dr. {doc_data.get('name')} "
                f"({doc_data.get('specialization')}, License: {doc_data.get('license_number')}, "
                f"Email: {doc_data.get('email')}, Hospital: {doc_data.get('primary_hospital_name') or 'Independent'})."
            )
        else:
            involved = c_data.get("involved_doctors_and_hospitals", [])
            if involved:
                doc_names = ", ".join([f"{p['name']} ({p['role']}, {p.get('email', '')})" for p in involved])
                response_lines.append(f"Case {case.case_code} currently has no primary assigned doctor, though the following practitioners are involved: {doc_names}.")
            else:
                response_lines.append(f"Case {case.case_code} currently does not have a doctor assigned yet.")

    # General query response
    if not response_lines:
        role_label = "Clinical Co-Pilot" if user.role == 'doctor' else "AI Health Assistant"
        response_lines.append(
            f"Hello {user.name}, I am your CarePluse {role_label} for Case #{case.case_code}. "
            f"How can I assist you with your health query today?"
        )

    return {
        "response": "\n\n".join(response_lines),
        "tools_used": list(dict.fromkeys(tools_used)),
        "model_used": "carepluse-agent"
    }

# ------------------------------------------------------------------------------
# Primary Agent Interface
# ------------------------------------------------------------------------------

def process_ai_query(case_identifier: str, user: User, query: str, conversation_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Primary LangChain Agent entry point.
    Resolves case by case_code (or UUID), manages isolated conversation history,
    dispatches tools via Gemini / OpenAI / Clinical Tool Orchestrator,
    and returns a structured clinical response.
    """
    case = resolve_case_instance(case_identifier)
    if not case:
        raise ValueError(f"Case with identifier '{case_identifier}' not found.")

    # Retrieve or create conversation scoped to this case and user
    if not conversation_id:
        conv = get_or_create_conversation(case.id, user.id, title=query[:50])
    else:
        conv = db.session.get(AIConversation, conversation_id)
        if not conv or conv.case_id != case.id or conv.user_id != user.id:
            conv = get_or_create_conversation(case.id, user.id, title=query[:50])

    # Fetch prior conversation messages BEFORE adding the current user message
    # (prevents SQLAlchemy autoflush from duplicating the current query in history)
    past_messages = AIMessage.query.filter_by(conversation_id=conv.id)\
        .order_by(AIMessage.created_at.asc()).all()
    history = [{"role": m.role, "content": m.content} for m in past_messages]

    # Record user message in AI conversation
    user_msg = AIMessage(
        id=str(uuid.uuid4()),
        conversation_id=conv.id,
        role='user',
        content=query,
        created_at=utcnow()
    )
    db.session.add(user_msg)

    # Setup System Prompts
    active_model = get_active_model()
    provider = get_active_model_provider()
    groq_key = getattr(Config, 'GROQ_API_KEY', '') or os.getenv('GROQ_API_KEY', '')
    gemini_key = getattr(Config, 'GEMINI_API_KEY', '') or os.getenv('GEMINI_API_KEY', '')
    openai_key = getattr(Config, 'OPENAI_API_KEY', '') or os.getenv('OPENAI_API_KEY', '')

    # If gemini_key starts with 'gsk_', it is a Groq key
    if gemini_key and gemini_key.startswith('gsk_') and not groq_key:
        groq_key = gemini_key

    patient_data = get_case_patient_data(case)
    vitals_map = patient_data.get('vitals', {})
    allergies_list = patient_data.get('allergies', [])
    vitals_text = f"BP: {vitals_map.get('bloodPressure', 'N/A')}, Pulse: {vitals_map.get('pulseRate', 'N/A')}" if vitals_map else "No vitals on file"
    allergies_text = ", ".join(allergies_list) if allergies_list else "None documented"

    tools_guide = (
        "Available clinical tools: "
        "get_case_full_details (fetches complete case details, medical history with each entry's entry_id, attachments, patient vitals, responsible_doctor_id, and involved practitioners), "
        "get_doctor_details (fetches full credentials, specialization, license, email, phone, and hospital affiliations using a doctor_id/name/email), "
        "get_hospital_details (fetches hospital address, email, phone, and affiliated doctors using hospital_id/name), "
        "lookup_patient_vitals_and_allergies, check_drug_contraindications, calculate_clinical_triage_score, "
        "search_hospital_doctor_directory, format_clinical_soap_note, "
        "propose_medical_history_commit (call ONLY when you have collected all necessary clinical data and reached a conclusion ready to save a NEW entry permanently to Medical History), and "
        "propose_medical_history_edit (call when the user wants to edit, correct, amend, or remove text from an ALREADY-COMMITTED Medical History entry). "
        "IMPORTANT TOOL RULES: "
        "1) When asked about the assigned doctor, hospital, attachments, or full case history, call get_case_full_details first to get responsible_doctor_id / involved_doctors_and_hospitals, then call get_doctor_details (and get_hospital_details if needed) using that identifier. "
        "2) Do NOT call propose_medical_history_commit or propose_medical_history_edit for general conversation, greetings, or simple lookups. "
        "3) When you conclude that you have collected all relevant clinical data (or when the user asks to record/save/revise a summary before committing), "
        "prepare the concise message with all key details in a short manner and ALWAYS call propose_medical_history_commit so the client shows the Commit button. "
        "4) You CAN edit already-committed Medical History entries! When the user asks to edit, update, or fix an existing or last Medical History entry: "
        "first call get_case_full_details to inspect recent_entries and get the target entry_id and current content. "
        "If the user already gave the change (or based on prior messages in this chat, e.g. removing vitals or fixing a detail), immediately call propose_medical_history_edit(case_identifier, entry_id, updated_content, reason) so the client shows the Apply Edit confirmation button! "
        "If it is unclear what the corrected text should say, ask briefly what needs changing while letting them know you can apply the edit once confirmed."
    )

    if user.role == 'doctor':
        system_instruction = (
            f"You are CarePluse Clinical Co-Pilot, an AI clinical decision support assistant for physician Dr. {user.name} on Case {case.case_code}. "
            f"Case Context: Patient: {patient_data.get('patient_name')}, Chief Complaint: '{case.chief_complaint or 'None'}', Vitals: {vitals_text}, Allergies: {allergies_text}. "
            f"{tools_guide} "
            f"Answer questions directly, accurately, and conversationally. When evaluating medications, cross-reference allergies."
        )
    else:
        system_instruction = (
            f"You are CarePluse Health Assistant, supporting patient {user.name} on Case {case.case_code}. "
            f"Case Context: Chief Complaint: '{case.chief_complaint or 'None'}', Vitals: {vitals_text}, Allergies: {allergies_text}. "
            f"{tools_guide} "
            f"Explain observations empathetically in clear language. Answer questions directly and conversationally. "
            f"Always remind the patient to seek urgent care if they develop severe symptoms."
        )

    # Attempt execution with configured external LLM (with cross-provider fallback)
    agent_result = None
    if provider == 'groq' and groq_key:
        model = active_model if ('qwen' in active_model or 'llama' in active_model or 'gpt-oss' in active_model) else 'qwen/qwen3.8-27b'
        agent_result = call_openai_with_tools(
            model_name=model,
            api_key=groq_key,
            system_instruction=system_instruction,
            messages_history=history,
            query=query,
            case_identifier=case.case_code,
            base_url="https://api.groq.com/openai/v1"
        )
    elif provider == 'gemini' and gemini_key and not gemini_key.startswith('gsk_'):
        agent_result = call_gemini_with_tools(
            model_name=active_model if 'gemini' in active_model else 'gemini-1.5-flash',
            api_key=gemini_key,
            system_instruction=system_instruction,
            messages_history=history,
            query=query,
            case_identifier=case.case_code
        )
    elif provider == 'openai' and openai_key:
        agent_result = call_openai_with_tools(
            model_name=active_model if 'gpt' in active_model else 'gpt-4o-mini',
            api_key=openai_key,
            system_instruction=system_instruction,
            messages_history=history,
            query=query,
            case_identifier=case.case_code,
            base_url="https://api.openai.com/v1"
        )

    # Cross-provider fallback if primary external provider failed
    if not agent_result and provider != 'gemini' and gemini_key and not gemini_key.startswith('gsk_'):
        agent_result = call_gemini_with_tools(
            model_name=active_model if 'gemini' in active_model else 'gemini-1.5-flash',
            api_key=gemini_key,
            system_instruction=system_instruction,
            messages_history=history,
            query=query,
            case_identifier=case.case_code
        )
    if not agent_result and provider != 'openai' and openai_key:
        agent_result = call_openai_with_tools(
            model_name='gpt-4o-mini',
            api_key=openai_key,
            system_instruction=system_instruction,
            messages_history=history,
            query=query,
            case_identifier=case.case_code,
            base_url="https://api.openai.com/v1"
        )

    # Fallback to concise local tool response if external LLM was offline or not reachable
    if not agent_result:
        agent_result = generate_offline_clinical_response(case, user, query)

    ai_response_text = agent_result.get("response", "")
    tools_used = agent_result.get("tools_used", [])
    model_used = agent_result.get("model_used", active_model)
    proposed_commit = agent_result.get("proposed_commit")

    # Record AI message in AI conversation (preserving commit proposal metadata cleanly)
    stored_content = serialize_ai_message_content(ai_response_text, proposed_commit)
    ai_msg = AIMessage(
        id=str(uuid.uuid4()),
        conversation_id=conv.id,
        role='ai',
        content=stored_content,
        created_at=utcnow()
    )
    db.session.add(ai_msg)
    now = utcnow()
    conv.updated_at = now
    case.updated_at = now
    db.session.commit()

    return {
        "ai_message_id": ai_msg.id,
        "conversation_id": conv.id,
        "query": query,
        "response": ai_response_text,
        "tools_used": tools_used,
        "model_used": model_used,
        "is_ai_generated": True,
        "is_committed": False,
        "can_commit": bool(proposed_commit),
        "proposed_commit": proposed_commit,
        "can_commit_to_medical_history": bool(proposed_commit)
    }

# ------------------------------------------------------------------------------
# Commit AI Proposal to Medical History (Requirement F)
# ------------------------------------------------------------------------------

def commit_ai_proposal_to_history(case_identifier: str, user: User, finalized_content: str, entry_type="ai_summary") -> Dict[str, Any]:
    """
    Requirement F & D:
    Explicitly authorized commit to the authoritative Medical History.
    Preserves author attribution, role, and AI audit flag.
    """
    case = resolve_case_instance(case_identifier)
    if not case:
        raise ValueError(f"Case with identifier '{case_identifier}' not found.")

    now = utcnow()
    entry = MedicalHistoryEntry(
        id=str(uuid.uuid4()),
        case_id=case.id,
        author_id=user.id,
        author_role=user.role,
        author_name=user.name,
        content=finalized_content,
        entry_type=entry_type,
        is_ai_generated=True,
        created_at=now,
        updated_at=now
    )
    db.session.add(entry)
    case.updated_at = now
    db.session.commit()

    return {
        "success": True,
        "message": "AI update explicitly finalized and committed to authoritative Medical History.",
        "entry_id": entry.id,
        "case_code": case.case_code,
        "entry": {
            "id": entry.id,
            "caseId": case.id,
            "caseCode": case.case_code,
            "authorId": user.id,
            "authorRole": user.role,
            "authorName": user.name,
            "content": entry.content,
            "entryType": entry.entry_type,
            "isAiGenerated": True,
            "createdAt": entry.created_at.isoformat() + 'Z',
            "updatedAt": entry.updated_at.isoformat() + 'Z',
        }
    }
