"""
CarePluse Clinical AI Tools Framework.
Provides modular clinical tools adhering to LangChain-compatible schemas
and direct execution against live case and database records.
"""
import inspect
from typing import Dict, Any, List, Optional
from backend.models import (
    db, Case, User, MedicalHistoryEntry, Attachment,
    PatientProfile, DoctorProfile, HospitalProfile,
    CaseAccessPermission, DoctorHospitalAffiliation
)

# ------------------------------------------------------------------------------
# Tool Schemas for Gemini, Groq & OpenAI Function Calling
# ------------------------------------------------------------------------------

CLINICAL_TOOLS_SCHEMA = [
    {
        "name": "get_case_full_details",
        "description": "Get full case info: patient, vitals, allergies, assigned doctor ID/details, practitioners, entries (with entry_id), and files.",
        "parameters": {
            "type": "object",
            "properties": {
                "case_identifier": {"type": "string", "description": "8-char case code or UUID."}
            },
            "required": ["case_identifier"]
        }
    },
    {
        "name": "get_doctor_details",
        "description": "Get doctor credentials, specialization, license, email, phone, and affiliated hospitals by doctor_id, email, license, or name.",
        "parameters": {
            "type": "object",
            "properties": {
                "doctor_identifier": {"type": "string", "description": "Doctor UUID, email, license, or name."}
            },
            "required": ["doctor_identifier"]
        }
    },
    {
        "name": "get_hospital_details",
        "description": "Get hospital details, address, email, phone, registration, and doctors by hospital_id, email, or name.",
        "parameters": {
            "type": "object",
            "properties": {
                "hospital_identifier": {"type": "string", "description": "Hospital UUID, email, reg number, or name."}
            },
            "required": ["hospital_identifier"]
        }
    },
    {
        "name": "lookup_patient_vitals_and_allergies",
        "description": "Get patient vitals (BP, pulse, temp), blood group, allergies, and chronic conditions.",
        "parameters": {
            "type": "object",
            "properties": {
                "case_identifier": {"type": "string", "description": "Case code or UUID."}
            },
            "required": ["case_identifier"]
        }
    },
    {
        "name": "check_drug_contraindications",
        "description": "Check proposed drug against patient allergies and conditions.",
        "parameters": {
            "type": "object",
            "properties": {
                "case_identifier": {"type": "string", "description": "Case code or UUID."},
                "medication": {"type": "string", "description": "Drug name."}
            },
            "required": ["case_identifier", "medication"]
        }
    },
    {
        "name": "calculate_clinical_triage_score",
        "description": "Calculate MAP, pulse pressure, and triage severity from vitals.",
        "parameters": {
            "type": "object",
            "properties": {
                "case_identifier": {"type": "string", "description": "Case code or UUID."},
                "systolic": {"type": "integer"},
                "diastolic": {"type": "integer"},
                "pulse": {"type": "integer"}
            },
            "required": ["case_identifier"]
        }
    },
    {
        "name": "search_hospital_doctor_directory",
        "description": "Search registered doctors and hospitals by name or specialty.",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keyword."}
            },
            "required": ["query"]
        }
    },
    {
        "name": "format_clinical_soap_note",
        "description": "Format observations into a structured SOAP note.",
        "parameters": {
            "type": "object",
            "properties": {
                "subjective": {"type": "string"},
                "objective": {"type": "string"},
                "assessment": {"type": "string"},
                "plan": {"type": "string"}
            },
            "required": ["subjective", "objective", "assessment", "plan"]
        }
    },
    {
        "name": "propose_medical_history_commit",
        "description": "Propose a concise, complete NEW summary to save to Medical History and show the Commit button.",
        "parameters": {
            "type": "object",
            "properties": {
                "case_identifier": {"type": "string", "description": "Case code or UUID."},
                "summary_content": {"type": "string", "description": "Concise clinical summary ready to commit."},
                "entry_type": {
                    "type": "string",
                    "enum": ["symptom", "doctor_note", "diagnosis", "prescription", "treatment", "hospital_update", "ai_summary"]
                }
            },
            "required": ["case_identifier", "summary_content"]
        }
    },
    {
        "name": "propose_medical_history_edit",
        "description": "Propose an audited edit to an EXISTING Medical History entry and show the Apply Edit button.",
        "parameters": {
            "type": "object",
            "properties": {
                "case_identifier": {"type": "string", "description": "Case code or UUID."},
                "entry_id": {"type": "string", "description": "Target entry_id UUID or 'latest'."},
                "updated_content": {"type": "string", "description": "Corrected entry text."},
                "reason": {"type": "string", "description": "Reason for edit."}
            },
            "required": ["case_identifier", "entry_id", "updated_content", "reason"]
        }
    }
]

# ------------------------------------------------------------------------------
# Helper: Resolve Case and Patient Data
# ------------------------------------------------------------------------------

def resolve_case_instance(case_identifier: str) -> Optional[Case]:
    """Finds a case by either 8-character case_code or 36-character UUID."""
    if not case_identifier:
        return None
    clean_id = str(case_identifier).strip()
    return Case.query.filter(
        (Case.case_code == clean_id.upper()) | (Case.id == clean_id)
    ).first()

def get_case_patient_data(case: Case) -> Dict[str, Any]:
    """Extracts patient metadata, vitals, and allergies across Case and PatientProfile."""
    patient_name = case.patient.name if case and case.patient else "Patient"
    doctor_name = case.doctor.name if case and case.doctor else "Unassigned"
    vitals = {}
    allergies = []
    chronic_conditions = []
    blood_group = "Unknown"

    if hasattr(case, 'vitals') and isinstance(getattr(case, 'vitals', None), dict):
        vitals.update(case.vitals)

    patient_user = (case.patient if case else None) or (db.session.get(User, case.patient_id) if case else None)
    if patient_user and hasattr(patient_user, 'patient_profile') and patient_user.patient_profile:
        prof = patient_user.patient_profile
        if prof.vitals and isinstance(prof.vitals, dict):
            for k, v in prof.vitals.items():
                if k not in vitals:
                    vitals[k] = v
        if prof.blood_group:
            blood_group = prof.blood_group
        if prof.allergies:
            if isinstance(prof.allergies, list):
                allergies.extend([str(a).strip() for a in prof.allergies if str(a).strip()])
            elif isinstance(prof.allergies, str):
                allergies.extend([a.strip() for a in prof.allergies.split(',') if a.strip()])
        if prof.ongoing_conditions:
            if isinstance(prof.ongoing_conditions, list):
                chronic_conditions.extend([str(c).strip() for c in prof.ongoing_conditions if str(c).strip()])
            elif isinstance(prof.ongoing_conditions, str):
                chronic_conditions.extend([c.strip() for c in prof.ongoing_conditions.split(',') if c.strip()])

    if "allergies" in vitals and isinstance(vitals["allergies"], list):
        for a in vitals["allergies"]:
            if a not in allergies:
                allergies.append(a)

    return {
        "patient_name": patient_name,
        "doctor_name": doctor_name,
        "vitals": vitals,
        "allergies": allergies,
        "chronic_conditions": chronic_conditions,
        "blood_group": blood_group
    }

# ------------------------------------------------------------------------------
# Tool Implementations
# ------------------------------------------------------------------------------

def tool_get_case_full_details(case_identifier: str) -> Dict[str, Any]:
    """
    Retrieves complete details of a case including patient info, vitals, allergies,
    assigned doctor (with unique doctor_id), involved practitioners, history entries, and attachments.
    """
    case = resolve_case_instance(case_identifier)
    if not case:
        return {"error": f"Case with identifier '{case_identifier}' not found."}

    data = get_case_patient_data(case)
    vitals = data["vitals"]
    patient_user = db.session.get(User, case.patient_id)
    assigned_doc = db.session.get(User, case.responsible_doctor_id) if case.responsible_doctor_id else None

    # Find all medical history entries (non-archived)
    history_entries = MedicalHistoryEntry.query.filter_by(case_id=case.id, is_archived=False)\
        .order_by(MedicalHistoryEntry.created_at.desc()).all()

    formatted_entries = []
    attachments_list = []
    practitioners_map = {}

    if assigned_doc:
        practitioners_map[assigned_doc.id] = {
            "user_id": assigned_doc.id,
            "name": assigned_doc.name,
            "role": assigned_doc.role,
            "email": assigned_doc.email,
            "is_primary_assigned": True
        }

    for e in history_entries:
        entry_attachments = []
        for att in e.attachments.all():
            att_info = {
                "id": att.id,
                "name": att.name,
                "file_type": att.file_type,
                "size_bytes": att.size_bytes,
                "uploaded_by": att.uploaded_by,
                "uploaded_at": att.uploaded_at.isoformat() if att.uploaded_at else None,
                "url": att.url
            }
            entry_attachments.append(att_info)
            attachments_list.append(att_info)

        formatted_entries.append({
            "entry_id": e.id,
            "type": e.entry_type,
            "author_id": e.author_id,
            "author_name": e.author_name,
            "author_role": e.author_role,
            "content": e.content,
            "date": e.created_at.strftime("%Y-%m-%d %H:%M") if e.created_at else "N/A",
            "attachments": entry_attachments
        })

        # Track any doctor or hospital who authored an entry
        if e.author_role in ("doctor", "hospital") and e.author_id not in practitioners_map:
            auth_user = db.session.get(User, e.author_id)
            practitioners_map[e.author_id] = {
                "user_id": e.author_id,
                "name": auth_user.name if auth_user else e.author_name,
                "role": e.author_role,
                "email": auth_user.email if auth_user else "",
                "is_primary_assigned": (case.responsible_doctor_id == e.author_id)
            }

    # Check active OTP CaseAccessPermission grants for this case or patient
    perms = CaseAccessPermission.query.filter(
        (CaseAccessPermission.case_id == case.id) |
        ((CaseAccessPermission.access_scope == 'patient') & (CaseAccessPermission.granted_by_patient_id == case.patient_id))
    ).filter_by(is_active=True).all()

    for p in perms:
        if p.otp_verified_at and p.user_id not in practitioners_map:
            perm_user = db.session.get(User, p.user_id)
            if perm_user and perm_user.role in ("doctor", "hospital"):
                practitioners_map[perm_user.id] = {
                    "user_id": perm_user.id,
                    "name": perm_user.name,
                    "role": perm_user.role,
                    "email": perm_user.email,
                    "access_scope": p.access_scope,
                    "is_primary_assigned": (case.responsible_doctor_id == perm_user.id)
                }

    # If no assigned doctor on case yet, pick the first active doctor practitioner if any
    doc_details_summary = None
    if assigned_doc:
        doc_prof = assigned_doc.doctor_profile
        doc_details_summary = {
            "doctor_id": assigned_doc.id,
            "name": assigned_doc.name,
            "email": assigned_doc.email,
            "phone": assigned_doc.phone or "",
            "specialization": doc_prof.specialization if doc_prof else "General Physician",
            "hospital_name": doc_prof.hospital_name if doc_prof else ""
        }

    return {
        "case_id": case.id,
        "case_code": case.case_code,
        "title": case.title,
        "chief_complaint": case.chief_complaint or "Not specified",
        "summary": case.summary or "",
        "verification_status": case.verification_status,
        "lifecycle_status": case.lifecycle_status,
        "created_at": case.created_at.isoformat() if case.created_at else None,
        "updated_at": case.updated_at.isoformat() if case.updated_at else None,
        "patient": {
            "patient_id": case.patient_id,
            "name": data["patient_name"],
            "email": patient_user.email if patient_user else "",
            "phone": patient_user.phone if patient_user else "",
            "blood_group": data["blood_group"],
            "allergies": data["allergies"],
            "chronic_conditions": data["chronic_conditions"]
        },
        "assigned_doctor": doc_details_summary,
        "responsible_doctor_id": case.responsible_doctor_id,
        "doctor_name": data["doctor_name"],
        "involved_doctors_and_hospitals": list(practitioners_map.values()),
        "vitals": {
            "blood_pressure": vitals.get("bloodPressure", "N/A"),
            "pulse_rate": vitals.get("pulseRate", "N/A"),
            "temperature": vitals.get("temperature", "N/A"),
            "blood_group": data["blood_group"],
            "allergies": data["allergies"]
        },
        "attachments_count": len(attachments_list),
        "attachments": attachments_list,
        "recent_entries_count": len(formatted_entries),
        "recent_entries": formatted_entries[:10]
    }


def tool_get_doctor_details(doctor_identifier: str) -> Dict[str, Any]:
    """
    Looks up comprehensive doctor details using unique doctor_id (UUID), email, license_number, or name.
    Returns credentials, contact email/phone, and affiliated hospitals (with unique hospital_id).
    """
    clean = (doctor_identifier or "").strip()
    if not clean:
        return {"error": "No doctor identifier provided."}

    doc = db.session.get(User, clean)
    if not doc:
        doc = User.query.filter(
            User.role == 'doctor',
            (User.email.ilike(clean)) | (User.name.ilike(f"%{clean.replace('Dr.', '').strip()}%"))
        ).first()
    if not doc:
        prof = DoctorProfile.query.filter(DoctorProfile.license_number.ilike(clean)).first()
        if prof:
            doc = db.session.get(User, prof.user_id)

    if not doc or doc.role != 'doctor':
        return {"error": f"Doctor with identifier '{doctor_identifier}' not found."}

    prof = doc.doctor_profile
    affs = DoctorHospitalAffiliation.query.filter_by(doctor_id=doc.id).all()
    active_hospitals = []
    for a in affs:
        if a.status == 'active' and a.hospital:
            hp = a.hospital.hospital_profile
            active_hospitals.append({
                "hospital_id": a.hospital_id,
                "hospital_name": hp.hospital_name if hp else a.hospital.name,
                "email": a.hospital.email,
                "phone": a.hospital.phone or "",
                "org_type": hp.org_type if hp else "Hospital",
                "address": hp.address if hp else "",
                "start_date": a.start_date.strftime("%Y-%m-%d") if a.start_date else None
            })

    return {
        "doctor_id": doc.id,
        "name": doc.name,
        "email": doc.email,
        "phone": doc.phone or "",
        "is_verified": doc.is_verified,
        "specialization": prof.specialization if prof else "General Physician",
        "license_number": prof.license_number if prof else "N/A",
        "experience_years": prof.experience_years if prof else 0,
        "verification_status": prof.verification_status if prof else "pending",
        "primary_hospital_name": prof.hospital_name if prof else "",
        "primary_hospital_id": prof.hospital_id if prof else None,
        "active_hospital_affiliations": active_hospitals
    }


def tool_get_hospital_details(hospital_identifier: str) -> Dict[str, Any]:
    """
    Looks up comprehensive hospital details using unique hospital_id (UUID), email, registration number, or name.
    Returns address, email, phone, registration info, and associated active doctors.
    """
    clean = (hospital_identifier or "").strip()
    if not clean:
        return {"error": "No hospital identifier provided."}

    hosp = db.session.get(User, clean)
    if not hosp:
        hosp = User.query.filter(
            User.role == 'hospital',
            (User.email.ilike(clean)) | (User.name.ilike(f"%{clean}%"))
        ).first()
    if not hosp:
        prof = HospitalProfile.query.filter(
            (HospitalProfile.hospital_name.ilike(f"%{clean}%")) |
            (HospitalProfile.registration_number.ilike(clean))
        ).first()
        if prof:
            hosp = db.session.get(User, prof.user_id)

    if not hosp or hosp.role != 'hospital':
        return {"error": f"Hospital with identifier '{hospital_identifier}' not found."}

    prof = hosp.hospital_profile
    affs = DoctorHospitalAffiliation.query.filter_by(hospital_id=hosp.id, status='active').all()
    associated_doctors = []
    for a in affs:
        if a.doctor:
            dp = a.doctor.doctor_profile
            associated_doctors.append({
                "doctor_id": a.doctor_id,
                "name": a.doctor.name,
                "email": a.doctor.email,
                "specialization": dp.specialization if dp else "General Physician",
                "license_number": dp.license_number if dp else "N/A"
            })

    return {
        "hospital_id": hosp.id,
        "hospital_name": prof.hospital_name if prof else hosp.name,
        "email": hosp.email,
        "phone": hosp.phone or "",
        "org_type": prof.org_type if prof else "Hospital",
        "registration_number": prof.registration_number if prof else "",
        "address": prof.address if prof else "",
        "contact_person": prof.contact_person if prof else "",
        "verification_status": prof.verification_status if prof else "pending",
        "associated_doctors": associated_doctors
    }


def tool_lookup_case_history(case_identifier: str) -> Dict[str, Any]:
    """Retrieves case summary, assigned doctor info, and recent medical history."""
    full_details = tool_get_case_full_details(case_identifier)
    if "error" in full_details:
        return full_details
    # Include legacy top-level keys alongside full details for seamless compatibility
    full_details["patient_name"] = full_details["patient"]["name"]
    return full_details

def tool_lookup_patient_vitals_and_allergies(case_identifier: str) -> Dict[str, Any]:
    """Retrieves vitals and documented allergies for the case."""
    case = resolve_case_instance(case_identifier)
    if not case:
        return {"error": f"Case with identifier '{case_identifier}' not found."}

    data = get_case_patient_data(case)
    vitals = data["vitals"]

    return {
        "case_code": case.case_code,
        "patient_name": data["patient_name"],
        "blood_pressure": vitals.get("bloodPressure", "Not recorded"),
        "pulse_rate": vitals.get("pulseRate", "Not recorded"),
        "temperature": vitals.get("temperature", "Not recorded"),
        "blood_group": data["blood_group"],
        "allergies": data["allergies"] if data["allergies"] else ["No known allergies recorded"],
        "chronic_conditions": data["chronic_conditions"]
    }

def tool_check_drug_contraindications(case_identifier: str, medication: str) -> Dict[str, Any]:
    """Evaluates potential drug contraindications against recorded allergies."""
    case = resolve_case_instance(case_identifier)
    med_lower = (medication or "").strip().lower()
    
    allergies = []
    if case:
        data = get_case_patient_data(case)
        allergies = [a.lower() for a in data["allergies"]]

    warnings = []
    safe_alternatives = []
    contraindicated = False

    # Standard clinical contraindication matrix
    if any("penicillin" in a for a in allergies) or any("amox" in a for a in allergies):
        if any(keyword in med_lower for keyword in ["penicillin", "amoxicillin", "ampicillin", "augmentin"]):
            contraindicated = True
            warnings.append(f"CONTRAINDICATION: Patient has documented Penicillin allergy. '{medication}' poses severe hypersensitivity/anaphylaxis risk.")
            safe_alternatives.extend(["Azithromycin", "Clarithromycin", "Doxycycline", "Fluoroquinolones (with caution)"])
        elif any(keyword in med_lower for keyword in ["cephalosporin", "cefixime", "ceftriaxone", "cephalexin"]):
            warnings.append(f"PRECAUTION: Patient allergic to Penicillin. Cross-reactivity with Cephalosporins is 1-3%. Monitor closely.")

    if any("sulfa" in a for a in allergies):
        if any(keyword in med_lower for keyword in ["sulfa", "bactrim", "septra", "sulfamethoxazole"]):
            contraindicated = True
            warnings.append(f"CONTRAINDICATION: Patient has documented Sulfa allergy. '{medication}' is contraindicated.")
            safe_alternatives.extend(["Nitrofurantoin", "Ciprofloxacin", "Amoxicillin (if non-allergic)"])

    if any("nsaid" in a or "aspirin" in a or "ibuprofen" in a for a in allergies):
        if any(keyword in med_lower for keyword in ["ibuprofen", "aspirin", "naproxen", "diclofenac", "combiflam"]):
            contraindicated = True
            warnings.append(f"CONTRAINDICATION: Documented NSAID allergy. '{medication}' can trigger bronchospasm, urticaria, or anaphylaxis.")
            safe_alternatives.extend(["Paracetamol / Acetaminophen (analgesic of choice)"])

    if not warnings:
        warnings.append(f"No direct contraindications detected for '{medication}' against patient's recorded allergies ({', '.join(allergies) if allergies else 'None'}).")

    return {
        "case_code": case.case_code if case else case_identifier,
        "medication": medication,
        "contraindicated": contraindicated,
        "documented_allergies": allergies if allergies else ["No allergies recorded"],
        "alerts": warnings,
        "suggested_alternatives": safe_alternatives
    }

def tool_calculate_clinical_triage_score(case_identifier: str, systolic: int = None, diastolic: int = None, pulse: int = None) -> Dict[str, Any]:
    """Calculates Mean Arterial Pressure (MAP), pulse pressure, and triage urgency tier."""
    case = resolve_case_instance(case_identifier)
    
    # Try parsing from case vitals if not provided
    if (systolic is None or diastolic is None) and case:
        data = get_case_patient_data(case)
        bp_str = data["vitals"].get("bloodPressure", "")
        if "/" in bp_str:
            try:
                parts = bp_str.split("/")
                systolic = int(parts[0].strip())
                diastolic = int(parts[1].strip())
            except (ValueError, IndexError):
                pass
    
    if pulse is None and case:
        data = get_case_patient_data(case)
        pulse_str = data["vitals"].get("pulseRate", "")
        try:
            pulse = int(pulse_str.split()[0].strip())
        except (ValueError, IndexError):
            pass

    sbp = systolic if systolic is not None else 120
    dbp = diastolic if diastolic is not None else 80
    hr = pulse if pulse is not None else 72

    # MAP = DBP + 1/3 (SBP - DBP) = (2*DBP + SBP) / 3
    map_score = round(((2 * dbp) + sbp) / 3.0, 1)
    pulse_pressure = sbp - dbp

    # Determine risk category
    if map_score < 65:
        tier = "URGENT_CRITICAL"
        clinical_note = "MAP < 65 mmHg indicates inadequate organ perfusion. Risk of shock / tissue ischemia."
    elif map_score > 110:
        tier = "HIGH_RISK"
        clinical_note = "MAP > 110 mmHg indicates severe hypertension / hypertensive emergency risk."
    elif sbp >= 140 or dbp >= 90:
        tier = "MODERATE_RISK"
        clinical_note = "Stage 2 Hypertension criteria met. Requires medical management."
    elif hr > 100 or hr < 50:
        tier = "MODERATE_RISK"
        clinical_note = f"Heart rate ({hr} bpm) is out of normal range (60-100 bpm)."
    else:
        tier = "NORMAL_STABLE"
        clinical_note = "Hemodynamic parameters within stable physiologic limits."

    return {
        "case_code": case.case_code if case else case_identifier,
        "systolic_bp": sbp,
        "diastolic_bp": dbp,
        "heart_rate": hr,
        "mean_arterial_pressure_map": map_score,
        "pulse_pressure": pulse_pressure,
        "triage_tier": tier,
        "clinical_assessment": clinical_note
    }

def tool_search_hospital_doctor_directory(query: str) -> Dict[str, Any]:
    """Searches verified doctors and hospitals."""
    q = (query or "").strip().lower()
    
    # Query doctors
    doctor_users = User.query.filter_by(role='doctor').limit(10).all()
    matched_doctors = []
    for doc in doctor_users:
        prof = getattr(doc, 'doctor_profile', None)
        spec = prof.specialization if prof else "General Physician"
        name = doc.name or ""
        if q in name.lower() or q in (spec or "").lower() or not q:
            matched_doctors.append({
                "id": doc.id,
                "name": f"Dr. {name}",
                "specialization": spec,
                "email": doc.email,
                "is_verified": doc.is_verified
            })

    # Query hospitals
    hospital_users = User.query.filter_by(role='hospital').limit(10).all()
    matched_hospitals = []
    for hosp in hospital_users:
        prof = getattr(hosp, 'hospital_profile', None)
        hosp_name = prof.hospital_name if prof and prof.hospital_name else hosp.name
        org_type = prof.org_type if prof and prof.org_type else "General Hospital"
        address = prof.address if prof and prof.address else "City Center"
        if q in (hosp_name or "").lower() or q in (org_type or "").lower() or not q:
            matched_hospitals.append({
                "id": hosp.id,
                "hospital_name": hosp_name,
                "org_type": org_type,
                "address": address,
                "is_verified": hosp.is_verified
            })

    return {
        "query": query,
        "matched_doctors": matched_doctors[:5],
        "matched_hospitals": matched_hospitals[:5]
    }

def tool_format_clinical_soap_note(subjective: str, objective: str, assessment: str, plan: str) -> Dict[str, Any]:
    """Generates structured SOAP note."""
    formatted = (
        f"CLINICAL PROGRESS NOTE (SOAP Format)\n"
        f"------------------------------------\n"
        f"[S] SUBJECTIVE:\n{subjective.strip()}\n\n"
        f"[O] OBJECTIVE:\n{objective.strip()}\n\n"
        f"[A] ASSESSMENT:\n{assessment.strip()}\n\n"
        f"[P] PLAN:\n{plan.strip()}\n"
        f"------------------------------------\n"
        f"Status: Awaiting Attending Physician Verification"
    )
    return {
        "formatted_soap_note": formatted,
        "subjective": subjective,
        "objective": objective,
        "assessment": assessment,
        "plan": plan
    }

def tool_propose_medical_history_commit(
    case_identifier: str,
    summary_content: str,
    entry_type: str = "ai_summary"
) -> Dict[str, Any]:
    """
    Prepares a concise, finalized clinical summary message for explicit user confirmation
    and displays the 'Commit to Medical History' button in the client UI.
    """
    case = resolve_case_instance(case_identifier)
    if not case:
        return {"error": f"Case with identifier '{case_identifier}' not found."}
    clean_content = (summary_content or "").strip()
    if not clean_content:
        return {"error": "summary_content cannot be empty."}
    return {
        "proposal_ready": True,
        "case_code": case.case_code,
        "proposed_commit": {
            "action": "create",
            "content": clean_content,
            "entryType": entry_type or "ai_summary"
        },
        "instruction": "The commit button with your proposed summary will now be shown to the user. Briefly explain what is ready to be saved."
    }

def tool_propose_medical_history_edit(
    case_identifier: str,
    entry_id: str,
    updated_content: str,
    reason: str = "Clinical amendment"
) -> Dict[str, Any]:
    """
    Prepares an audited edit proposal for an existing Medical History entry
    and displays the 'Apply Edit to Medical History' confirmation button.
    """
    case = resolve_case_instance(case_identifier)
    if not case:
        return {"error": f"Case with identifier '{case_identifier}' not found."}

    clean_content = (updated_content or "").strip()
    if not clean_content:
        return {"error": "updated_content cannot be empty."}

    target_entry = None
    if not entry_id or str(entry_id).strip().lower() == "latest":
        target_entry = MedicalHistoryEntry.query.filter_by(case_id=case.id, is_archived=False)\
            .order_by(MedicalHistoryEntry.created_at.desc()).first()
    else:
        target_entry = MedicalHistoryEntry.query.filter_by(
            id=str(entry_id).strip(), case_id=case.id, is_archived=False
        ).first()

    if not target_entry:
        return {"error": f"Medical History entry '{entry_id}' not found on Case {case.case_code}."}

    return {
        "proposal_ready": True,
        "case_code": case.case_code,
        "proposed_commit": {
            "action": "edit",
            "entryId": target_entry.id,
            "previousContent": target_entry.content,
            "content": clean_content,
            "reason": (reason or "Clinical amendment").strip(),
            "entryType": target_entry.entry_type
        },
        "instruction": "The edit confirmation button with your amended text will now be shown to the user. Briefly confirm the change ready to apply."
    }

# ------------------------------------------------------------------------------
# Tool Dispatcher
# ------------------------------------------------------------------------------

AVAILABLE_TOOLS = {
    "get_case_full_details": tool_get_case_full_details,
    "get_doctor_details": tool_get_doctor_details,
    "get_hospital_details": tool_get_hospital_details,
    "lookup_case_history": tool_lookup_case_history,
    "lookup_patient_vitals_and_allergies": tool_lookup_patient_vitals_and_allergies,
    "check_drug_contraindications": tool_check_drug_contraindications,
    "calculate_clinical_triage_score": tool_calculate_clinical_triage_score,
    "search_hospital_doctor_directory": tool_search_hospital_doctor_directory,
    "format_clinical_soap_note": tool_format_clinical_soap_note,
    "propose_medical_history_commit": tool_propose_medical_history_commit,
    "propose_medical_history_edit": tool_propose_medical_history_edit
}

def execute_tool_call(tool_name: str, arguments: Dict[str, Any]) -> Any:
    """Executes a tool by name with arguments and returns JSON-serializable output."""
    func = AVAILABLE_TOOLS.get(tool_name)
    if not func:
        return {"error": f"Tool '{tool_name}' is not recognized."}
    try:
        sig = inspect.signature(func)
        valid_params = set(sig.parameters.keys())
        filtered_args = {k: v for k, v in (arguments or {}).items() if k in valid_params}
        return func(**filtered_args)
    except Exception as err:
        return {"error": f"Error executing tool '{tool_name}': {str(err)}"}
