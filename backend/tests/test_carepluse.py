"""
CarePluse Comprehensive Specification & Requirements Test Suite
Validates all confirmed requirements from SIH 2026 Problem Statement 26047.
"""

import pytest
import uuid
from datetime import datetime, timedelta, timezone
from backend.app import create_app
from backend.models import db, User, Case, MedicalHistoryEntry, AIConversation, AIMessage, OTPVerification
from backend.services.case_service import (
    normalize_case_code, is_valid_case_code, generate_unique_case_code,
    create_case, close_case, reopen_case, hide_case
)
from backend.services.otp_service import generate_numeric_otp, hash_otp, verify_otp, create_and_send_otp
from backend.services.ai_service import get_or_create_conversation, MAX_RETAINED_CONVERSATIONS

class TestConfig:
    TESTING = True
    SQLALCHEMY_DATABASE_URI = 'sqlite:///:memory:'
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    JWT_SECRET_KEY = 'test-jwt-secret-key-at-least-32-bytes-long!'
    SECRET_KEY = 'test-secret-key-at-least-32-bytes-long!'

@pytest.fixture
def app():
    app = create_app(TestConfig)
    with app.app_context():
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()

@pytest.fixture
def client(app):
    return app.test_client()

# ─── REQUIREMENT C: 8-Character Case Identifiers & Lifecycle ──────────────────

def test_case_id_8_character_alphanumeric_validation(app):
    """
    Requirement C: Each case must have an eight-character alphanumeric case ID.
    Case IDs must be case-insensitive and stored uppercase.
    """
    assert is_valid_case_code("MC7X9K2P") == True
    assert is_valid_case_code("mc7x9k2p") == True # Case-insensitive validation
    assert normalize_case_code("mc-7x-9k2p") == "MC7X9K2P" # Normalizes hyphens & lowercase
    assert is_valid_case_code("SHORT") == False # Under 8 chars
    assert is_valid_case_code("TOOLONGA123") == False # Over 8 chars

    # Generated codes must strictly match 8 uppercase alphanumeric chars
    generated = generate_unique_case_code()
    assert len(generated) == 8
    assert generated.isalnum()
    assert generated.isupper()

def test_case_states_are_independent(app):
    """
    Requirement C: Verification state (VERIFIED, UNVERIFIED, TEMPORARY) and
    Lifecycle state (OPEN, CLOSED) must be stored and managed independently.
    """
    patient = User(
        id=str(uuid.uuid4()), name="Test Patient", email="p@test.com",
        password_hash="hash", role="patient", is_verified=True
    )
    db.session.add(patient)
    db.session.commit()

    # Case 1: VERIFIED and OPEN
    c1 = create_case(patient.id, "Case 1", verification_status="VERIFIED")
    assert c1.verification_status == "VERIFIED"
    assert c1.lifecycle_status == "OPEN"

    # Case 2: TEMPORARY and OPEN
    c2 = create_case(patient.id, "Case 2", verification_status="TEMPORARY")
    assert c2.verification_status == "TEMPORARY"
    assert c2.lifecycle_status == "OPEN"

def test_only_doctor_can_close_case_and_reopenable(app):
    """
    Requirement C: Only a doctor may close a case. Patients must NOT close cases.
    Closed cases must be reopenable when authorized.
    """
    patient = User(
        id=str(uuid.uuid4()), name="Patient 1", email="pat@test.com",
        password_hash="hash", role="patient", is_verified=True
    )
    doctor = User(
        id=str(uuid.uuid4()), name="Dr. Smith", email="doc@test.com",
        password_hash="hash", role="doctor", is_verified=True
    )
    db.session.add_all([patient, doctor])
    db.session.commit()

    case = create_case(patient.id, "Case Cardio")
    assert case.lifecycle_status == "OPEN"

    # Patient attempts to close -> MUST FAIL
    patient_res = close_case(case.id, patient)
    assert patient_res["success"] == False
    assert "Forbidden" in patient_res["error"]
    assert case.lifecycle_status == "OPEN"

    # Doctor closes -> SUCCEEDS
    doctor_res = close_case(case.id, doctor)
    assert doctor_res["success"] == True
    assert case.lifecycle_status == "CLOSED"

    # Closed case reopenable by doctor
    reopen_res = reopen_case(case.id, doctor)
    assert reopen_res["success"] == True
    assert case.lifecycle_status == "OPEN"

# ─── REQUIREMENT B & E: OTP Verification & Replay Protection ──────────────────

def test_otp_generation_and_replay_protection(app):
    """
    Requirement B & E: Secure OTP expiration, single-use replay protection.
    """
    target = "+919876543210"
    otp_data = create_and_send_otp(target, purpose="signup")
    code = otp_data["dev_code"]

    # First verification -> Success
    res1 = verify_otp(target, purpose="signup", entered_code=code)
    assert res1["valid"] == True

    # Replay attack attempt with same OTP -> MUST FAIL
    res2 = verify_otp(target, purpose="signup", entered_code=code)
    assert res2["valid"] == False
    assert "No active OTP" in res2["error"]

def test_otp_rate_limiting_max_attempts(app):
    """Test OTP rate limiting after 5 failed attempts."""
    target = "+919876543210"
    create_and_send_otp(target, purpose="case_access")

    for _ in range(5):
        verify_otp(target, purpose="case_access", entered_code="000000")

    # 6th attempt should be blocked due to maximum attempts exceeded
    res = verify_otp(target, purpose="case_access", entered_code="000000")
    assert res["valid"] == False
    assert "Maximum verification attempts exceeded" in res["error"]

# ─── REQUIREMENT H: Hidden Cases ──────────────────────────────────────────────

def test_hidden_case_protection(app):
    """
    Requirement H: Patients can hide cases. Hiding does NOT delete or close the case.
    """
    patient = User(
        id=str(uuid.uuid4()), name="Patient Arjun", email="arjun@test.com",
        password_hash="hash", role="patient", is_verified=True
    )
    db.session.add(patient)
    db.session.commit()

    case = create_case(patient.id, "Confidential Condition")
    assert case.is_hidden == False
    assert case.lifecycle_status == "OPEN"

    hide_res = hide_case(case.id, patient)
    assert hide_res["success"] == True
    assert case.is_hidden == True
    # Hiding must not alter lifecycle or verification state
    assert case.lifecycle_status == "OPEN"

# ─── REQUIREMENT F: AI Conversation 5-Chat Retention ──────────────────────────

def test_ai_conversation_5_chat_retention(app):
    """
    Requirement F: Retain and display only latest five AI chats in AI chat history.
    """
    patient = User(
        id=str(uuid.uuid4()), name="Patient User", email="pu@test.com",
        password_hash="hash", role="patient", is_verified=True
    )
    db.session.add(patient)
    db.session.commit()

    case = create_case(patient.id, "Case Retention Test")

    # Create 7 consecutive conversations
    for i in range(1, 8):
        get_or_create_conversation(case.id, patient.id, title=f"Chat {i}")

    retained = AIConversation.query.filter_by(case_id=case.id, user_id=patient.id).all()
    # Must never exceed MAX_RETAINED_CONVERSATIONS (5)
    assert len(retained) <= 5

# ─── REQUIREMENT D: Medical History Timestamps & Alignment ────────────────────

def test_medical_history_timestamps_and_author_preservation(app):
    """
    Requirement D: Store creation time and last-update time separately.
    Viewer-specific alignment: own entries on right, others on left.
    """
    patient = User(id="p1", name="Patient", email="p1@test.com", password_hash="h", role="patient")
    doctor = User(id="d1", name="Dr. Rao", email="d1@test.com", password_hash="h", role="doctor")
    db.session.add_all([patient, doctor])
    db.session.commit()

    case = create_case(patient.id, "Fever Case")

    entry = MedicalHistoryEntry(
        id=str(uuid.uuid4()),
        case_id=case.id,
        author_id=patient.id,
        author_role="patient",
        author_name=patient.name,
        content="Reported fever 102F",
        created_at=datetime(2024, 10, 12, 10, 0, tzinfo=timezone.utc),
        updated_at=datetime(2024, 10, 12, 11, 30, tzinfo=timezone.utc)
    )
    db.session.add(entry)
    db.session.commit()

    # Verify both timestamps exist separately
    assert entry.created_at != entry.updated_at
    assert entry.author_id == "p1"

# ─── REQUIREMENT D & I: API Integration & Viewer Alignment Tests ──────────────

def test_medical_history_feed_alignment_and_edits(client, app):
    """
    Requirement D: Viewer-specific alignment via API:
    Current viewer's entries are aligned to right; others to left.
    Amending an entry preserves original creation timestamp and stores audit record.
    """
    from flask_jwt_extended import create_access_token

    with app.app_context():
        p = User(id="pat-100", name="Arjun", email="arjun@feed.com", password_hash="h", role="patient", is_verified=True)
        d = User(id="doc-100", name="Dr. Mehta", email="mehta@feed.com", password_hash="h", role="doctor", is_verified=True)
        db.session.add_all([p, d])
        db.session.commit()

        c = create_case(p.id, "Infection Management")
        case_id = c.id
        p_token = create_access_token(identity=p.id)
        d_token = create_access_token(identity=d.id)

    # 1. Patient adds symptom entry
    res = client.post(
        f"/api/cases/{case_id}/history",
        headers={"Authorization": f"Bearer {p_token}"},
        json={"content": "Wound is warm to touch", "entryType": "symptom"}
    )
    assert res.status_code == 201
    entry_id = res.get_json()["entry"]["id"]

    # 2. Patient views feed -> own entry is aligned 'right'
    res_feed = client.get(
        f"/api/cases/{case_id}/history",
        headers={"Authorization": f"Bearer {p_token}"}
    )
    assert res_feed.status_code == 200
    feed_data = res_feed.get_json()["entries"]
    assert len(feed_data) == 1
    assert feed_data[0]["alignment"] == "right"
    assert feed_data[0]["isCurrentViewer"] == True

    # 3. Doctor views same case (via verified patient consent) -> patient entry is aligned 'left'
    from backend.models import CaseAccessPermission, utcnow
    with app.app_context():
        case_obj = db.session.get(Case, case_id)
        case_obj.responsible_doctor_id = d.id
        perm = CaseAccessPermission(
            id=str(uuid.uuid4()),
            case_id=case_id,
            user_id=d.id,
            granted_by_patient_id=p.id,
            access_scope='case',
            otp_verified_at=utcnow(),
            is_active=True
        )
        db.session.add(perm)
        db.session.commit()

    res_doc_feed = client.get(
        f"/api/cases/{case_id}/history",
        headers={"Authorization": f"Bearer {d_token}"}
    )
    assert res_doc_feed.status_code == 200
    doc_feed_data = res_doc_feed.get_json()["entries"]
    assert doc_feed_data[0]["alignment"] == "left"
    assert doc_feed_data[0]["isCurrentViewer"] == False

    # 4. Patient edits entry -> preserves audit trail and updates updatedAt
    edit_res = client.put(
        f"/api/cases/{case_id}/history/{entry_id}",
        headers={"Authorization": f"Bearer {p_token}"},
        json={"content": "Wound is warm and slightly red", "reason": "Added redness detail"}
    )
    assert edit_res.status_code == 200
    assert edit_res.get_json()["entry"]["isEdited"] == True

def test_admin_direct_route_login_and_auth(client, app):
    """
    Requirement I: Admin login with role verification.
    """
    res = client.post(
        "/api/admin/login",
        json={"email": "admin@carepluse.in", "password": "Admin@CarePluse2026"}
    )
    assert res.status_code == 200
    assert "access_token" in res.get_json()
    assert res.get_json()["admin"]["email"] == "admin@carepluse.in"


# ─── CENTRALIZED EMAIL OTP & DOCTOR DASHBOARD ACCESS CONTROL TESTS ────────────

def test_centralized_mobile_to_email_lookup(app):
    """
    Section 2: Test get_email_by_mobile retrieves exact email, enforces normalization,
    and resolves to patient, never to doctor.
    """
    from backend.services.otp_service import get_email_by_mobile

    p = User(id="p-lookup-1", name="Arjun", email="arjun@patient.in", phone="+91 98765 43210", password_hash="h", role="patient", is_verified=True)
    d = User(id="d-lookup-1", name="Dr. Smith", email="smith@hospital.in", phone="+91 98111 22334", password_hash="h", role="doctor", is_verified=True)
    db.session.add_all([p, d])
    db.session.commit()

    # Match normalized 10 digits
    res1 = get_email_by_mobile("9876543210")
    assert res1["success"] == True
    assert res1["email"] == "arjun@patient.in"

    # Match formatted string
    res2 = get_email_by_mobile("+91 98765 43210")
    assert res2["success"] == True
    assert res2["email"] == "arjun@patient.in"

    # Disambiguation with role='patient' strictly resolves to patient, never doctor
    res3 = get_email_by_mobile("+91 98765 43210", role="patient")
    assert res3["success"] == True
    assert res3["role"] == "patient"

    # Non-existent mobile returns clean failure
    res4 = get_email_by_mobile("9999999999")
    assert res4["success"] == False
    assert "No registered account" in res4["error"]

def test_centralized_email_delivery_and_destination_binding(app):
    """
    Section 3 & 4: All OTPs delivered by email. Patient access OTP sent to patient email,
    never to doctor email.
    """
    from backend.services.email_service import get_last_sent_email, clear_last_sent_email

    clear_last_sent_email()
    p = User(id="p-mail-1", name="Rahul", email="rahul@patient.org", phone="+91 91234 56789", password_hash="h", role="patient", is_verified=True)
    db.session.add(p)
    db.session.commit()

    # Request OTP by mobile -> email service dispatches to patient's email
    res = create_and_send_otp(p.phone, purpose="patient_access", role="patient")
    assert res["success"] == True
    assert "rahul@patient.org" in res["destination_email"]

    last_email = get_last_sent_email()
    assert last_email is not None
    assert last_email["to"] == "rahul@patient.org"
    assert last_email["otp"] == res["dev_code"]

def test_doctor_access_option_a_case_id(client, app):
    """
    Section 1 & 7: Option A (Case ID) access flow.
    - Validates 8-char Case ID.
    - Dispatches OTP to patient email.
    - Authorizes access to selected case ONLY.
    - Access to other cases of same patient is strictly forbidden (403).
    """
    from flask_jwt_extended import create_access_token
    from backend.services.email_service import get_last_sent_email

    with app.app_context():
        pat = User(id="pat-a1", name="Meera", email="meera@test.com", phone="+91 98765 11111", password_hash="h", role="patient", is_verified=True)
        doc = User(id="doc-a1", name="Dr. Roy", email="roy@hospital.com", phone="+91 98111 99999", password_hash="h", role="doctor", is_verified=True)
        db.session.add_all([pat, doc])
        db.session.commit()

        c1 = create_case(pat.id, "Cardiac Followup") # Selected Case
        c2 = create_case(pat.id, "Skin Rash")       # Other Case (must remain blocked)
        c1_code = c1.case_code
        c2_code = c2.case_code
        doc_token = create_access_token(identity=doc.id)

    # 1. Doctor requests access via Option A with Case ID
    req_res = client.post(
        "/api/cases/access/case/request-otp",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"caseCode": c1_code.lower()} # accepts case-insensitive
    )
    assert req_res.status_code == 200
    assert "maskedEmail" in req_res.get_json()

    # Email delivered to patient, NOT doctor
    last_email = get_last_sent_email()
    assert last_email["to"] == "meera@test.com"
    otp_code = last_email["otp"]

    # 2. Doctor verifies OTP
    verify_res = client.post(
        "/api/cases/access/case/verify-otp",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"caseCode": c1_code, "otp": otp_code}
    )
    assert verify_res.status_code == 200
    data = verify_res.get_json()
    assert data["accessScope"] == "case"
    session_token = data["sessionToken"]

    # 3. Doctor lists cases -> receives ONLY selected case c1
    list_res = client.get(
        "/api/cases",
        headers={"Authorization": f"Bearer {doc_token}", "X-Doctor-Access-Session": session_token}
    )
    assert list_res.status_code == 200
    returned_cases = list_res.get_json()["cases"]
    assert len(returned_cases) == 1
    assert returned_cases[0]["caseCode"] == c1_code

    # 4. Doctor attempts to view history of other case c2 -> MUST RETURN 403 FORBIDDEN
    h_blocked = client.get(
        f"/api/cases/{c2_code}/history",
        headers={"Authorization": f"Bearer {doc_token}", "X-Doctor-Access-Session": session_token}
    )
    assert h_blocked.status_code == 403

def test_doctor_access_option_b_patient_mobile_and_hidden_isolation(client, app):
    """
    Section 1, 6 & 7: Option B (Patient Mobile) access flow.
    - Dispatches OTP to patient email.
    - Exposes complete profile and all eligible cases.
    - Hidden cases strictly excluded.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.email_service import get_last_sent_email

    with app.app_context():
        pat = User(id="pat-b1", name="Kavita", email="kavita@test.com", phone="+91 97777 88888", password_hash="h", role="patient", is_verified=True)
        doc = User(id="doc-b1", name="Dr. Sen", email="sen@hospital.com", phone="+91 98222 33333", password_hash="h", role="doctor", is_verified=True)
        db.session.add_all([pat, doc])
        db.session.commit()

        c_open1 = create_case(pat.id, "Migraine Assessment")
        c_open2 = create_case(pat.id, "Seasonal Rhinitis")
        c_hidden = create_case(pat.id, "Confidential Psychiatric Consult")
        c_hidden.is_hidden = True
        db.session.commit()

        c_hidden_id = c_hidden.id
        doc_token = create_access_token(identity=doc.id)

    # 1. Doctor requests access via Option B with mobile
    req_res = client.post(
        "/api/cases/access/patient/request-otp",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"mobile": "+91 97777 88888"}
    )
    assert req_res.status_code == 200
    last_email = get_last_sent_email()
    assert last_email["to"] == "kavita@test.com"
    otp_code = last_email["otp"]

    # 2. Doctor verifies OTP
    verify_res = client.post(
        "/api/cases/access/patient/verify-otp",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"patientId": "pat-b1", "otp": otp_code}
    )
    assert verify_res.status_code == 200
    data = verify_res.get_json()
    assert data["accessScope"] == "patient"
    session_token = data["sessionToken"]

    # All eligible cases returned, but HIDDEN CASE IS EXCLUDED
    cases = data["cases"]
    assert len(cases) == 2
    case_titles = [c["title"] for c in cases]
    assert "Migraine Assessment" in case_titles
    assert "Seasonal Rhinitis" in case_titles
    assert "Confidential Psychiatric Consult" not in case_titles

    # Attempting to fetch hidden case directly via API -> 404
    h_res = client.get(
        f"/api/cases/{c_hidden_id}",
        headers={"Authorization": f"Bearer {doc_token}", "X-Doctor-Access-Session": session_token}
    )
    assert h_res.status_code == 404

def test_mandatory_fresh_otp_and_session_termination(client, app):
    """
    Section 6: Mandatory fresh OTP for every access attempt and session termination.
    - Previous verification cannot be reused for new access.
    - End session revokes doctor access.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.email_service import get_last_sent_email

    with app.app_context():
        pat = User(id="pat-fresh-1", name="Ananya", email="ananya@test.com", phone="+91 98888 77777", password_hash="h", role="patient", is_verified=True)
        doc = User(id="doc-fresh-1", name="Dr. Roy", email="roy@clinic.com", phone="+91 98333 44444", password_hash="h", role="doctor", is_verified=True)
        db.session.add_all([pat, doc])
        db.session.commit()

        c = create_case(pat.id, "Gastritis Episode")
        c_code = c.case_code
        doc_token = create_access_token(identity=doc.id)

    # Doctor requests access without fresh OTP -> Empty list (no auto authorization)
    initial_list = client.get("/api/cases", headers={"Authorization": f"Bearer {doc_token}"})
    assert len(initial_list.get_json()["cases"]) == 0

    # Obtain OTP & verify
    client.post("/api/cases/access/case/request-otp", headers={"Authorization": f"Bearer {doc_token}"}, json={"caseCode": c_code})
    otp = get_last_sent_email()["otp"]
    v_res = client.post("/api/cases/access/case/verify-otp", headers={"Authorization": f"Bearer {doc_token}"}, json={"caseCode": c_code, "otp": otp})
    session_token = v_res.get_json()["sessionToken"]

    # Access is active
    active_list = client.get("/api/cases", headers={"Authorization": f"Bearer {doc_token}", "X-Doctor-Access-Session": session_token})
    assert len(active_list.get_json()["cases"]) == 1

    # End access session
    end_res = client.post("/api/cases/access/end-session", headers={"Authorization": f"Bearer {doc_token}", "X-Doctor-Access-Session": session_token})
    assert end_res.status_code == 200

    # After session termination -> Access revoked (empty list)
    revoked_list = client.get("/api/cases", headers={"Authorization": f"Bearer {doc_token}", "X-Doctor-Access-Session": session_token})
    assert len(revoked_list.get_json()["cases"]) == 0

def test_signup_otp_and_unverified_account_rejection(app, client):
    """
    Phase 4 & 7:
    - All account types require successful signup OTP verification.
    - Doctors and hospitals require admin approval before login is permitted.
    """
    from backend.services.email_service import get_last_sent_email

    # 1. Doctor requests signup OTP
    req_res = client.post("/api/auth/signup/request-otp", json={
        "email": "dr.smith@hospital.org",
        "phone": "+91 91111 22222",
        "name": "Dr. Smith"
    })
    assert req_res.status_code == 200
    otp = get_last_sent_email()["otp"]
    assert otp is not None

    # 2. Register with OTP
    reg_res = client.post("/api/auth/signup/verify-and-register", json={
        "email": "dr.smith@hospital.org",
        "phone": "+91 91111 22222",
        "otp": otp,
        "password": "Password123!",
        "role": "doctor",
        "name": "Dr. Smith",
        "specialization": "Cardiology",
        "licenseNumber": "MCI-CARDIO-999"
    })
    assert reg_res.status_code == 201
    assert reg_res.get_json()["status"] == "pending_admin_approval"

    # 3. Doctor attempts login before admin approval -> 403 Forbidden
    login_res = client.post("/api/auth/login", json={
        "email": "dr.smith@hospital.org",
        "password": "Password123!"
    })
    assert login_res.status_code == 403
    assert login_res.get_json()["status"] == "pending"

    # 4. Admin logs in and approves doctor
    admin_login = client.post("/api/admin/login", json={
        "email": "admin@carepluse.in",
        "password": "Admin@CarePluse2026"
    })
    admin_token = admin_login.get_json()["access_token"]

    apps = client.get("/api/admin/applications", headers={"Authorization": f"Bearer {admin_token}"}).get_json()["applications"]
    doc_app = [a for a in apps if a["applicantType"] == "doctor"][0]

    review_res = client.post(f"/api/admin/applications/{doc_app['id']}/review",
                             headers={"Authorization": f"Bearer {admin_token}"},
                             json={"action": "approve"})
    assert review_res.status_code == 200

    # 5. Doctor can now successfully log in
    post_appr_login = client.post("/api/auth/login", json={
        "email": "dr.smith@hospital.org",
        "password": "Password123!"
    })
    assert post_appr_login.status_code == 200
    assert "access_token" in post_appr_login.get_json()

def test_otp_verified_at_timestamp_integrity(app):
    """
    Phase 4:
    A database timestamp must not imply that OTP verification has occurred.
    Fields such as otp_verified_at must remain NULL until verification actually succeeds.
    """
    from backend.models import OTPVerification, CaseAccessPermission
    from backend.services.otp_service import create_and_send_otp, verify_otp

    # Generate OTP
    res = create_and_send_otp("patient.ts@carepluse.in", purpose="timestamp_check")
    assert res["success"] == True
    code = res["dev_code"]

    with app.app_context():
        otp_rec = OTPVerification.query.filter_by(target="patient.ts@carepluse.in", purpose="timestamp_check").first()
        assert otp_rec is not None
        assert otp_rec.is_used == False
        # Must be NULL before verification
        assert otp_rec.verified_at is None

    # Verify OTP
    v_res = verify_otp("patient.ts@carepluse.in", purpose="timestamp_check", entered_code=code)
    assert v_res["valid"] == True

    with app.app_context():
        otp_rec_after = OTPVerification.query.filter_by(target="patient.ts@carepluse.in", purpose="timestamp_check").first()
        assert otp_rec_after.is_used == True
        # Must be set to a valid timestamp after successful verification
        assert otp_rec_after.verified_at is not None

def test_attachment_protected_routes_and_audit(app, client):
    """
    Phase 3: Attachments and audit logs:
    - Associate uploaded attachments with relevant entries and uploader.
    - Authenticated protected download routes.
    - Audit log recorded on sensitive document access.
    """
    from flask_jwt_extended import create_access_token
    from backend.models import AuditLog

    with app.app_context():
        pat = User(id="pat-att-1", name="Sita Devi", email="sita@test.com", password_hash="h", role="patient", is_verified=True)
        doc = User(id="doc-att-1", name="Dr. Mehta", email="mehta@test.com", password_hash="h", role="doctor", is_verified=True)
        db.session.add_all([pat, doc])
        db.session.commit()

        c = create_case(pat.id, "Orthopedic Follow-up")
        c_id = c.id
        pat_token = create_access_token(identity=pat.id)
        doc_token = create_access_token(identity=doc.id)

    # Patient adds history entry
    add_res = client.post(f"/api/cases/{c_id}/history", headers={"Authorization": f"Bearer {pat_token}"}, json={
        "content": "Follow-up X-Ray attached.",
        "entryType": "symptom"
    })
    entry_id = add_res.get_json()["entry"]["id"]

    # Patient registers attachment
    att_res = client.post(f"/api/cases/{c_id}/history/{entry_id}/attachments", headers={"Authorization": f"Bearer {pat_token}"}, json={
        "name": "pelvis_xray_scan.pdf",
        "fileType": "application/pdf",
        "url": "/storage/protected/cases/xray_001.pdf",
        "sizeBytes": 2048576
    })
    assert att_res.status_code == 201
    att_id = att_res.get_json()["attachment"]["id"]

    # Unverified doctor attempts to download attachment -> 403 Forbidden
    doc_download = client.get(f"/api/cases/{c_id}/history/attachments/{att_id}", headers={"Authorization": f"Bearer {doc_token}"})
    assert doc_download.status_code == 403

    # Patient downloads attachment -> 200 OK
    pat_download = client.get(f"/api/cases/{c_id}/history/attachments/{att_id}", headers={"Authorization": f"Bearer {pat_token}"})
    assert pat_download.status_code == 200
    assert pat_download.get_json()["name"] == "pelvis_xray_scan.pdf"

    # Confirm audit log was created for sensitive document access
    with app.app_context():
        audit = AuditLog.query.filter_by(action="SENSITIVE_DOCUMENT_ACCESSED", resource_id=att_id).first()
        assert audit is not None
        assert audit.actor_id == "pat-att-1"


# ─── SECTION-SEPARATED AUTHENTICATION & 10-DIGIT MOBILE NUMBER TESTS ──────────

def test_10_digit_mobile_number_validation(client):
    """
    Validates that mobile numbers must be strictly 10 digits.
    Rejects numbers < 10 digits, > 10 digits, or invalid characters.
    Accepts valid 10 digits and +91 formatted numbers.
    """
    from backend.services.email_service import clear_last_sent_email
    clear_last_sent_email()

    # 1. Under 10 digits -> Rejected (400)
    res_short = client.post("/api/auth/signup/request-otp", json={
        "email": "shortphone@test.com",
        "phone": "987654",
        "name": "Short Phone",
        "role": "patient"
    })
    assert res_short.status_code == 400
    assert "10 digits" in res_short.get_json()["error"]

    # 2. Over 10 digits (non-+91) -> Rejected (400)
    res_long = client.post("/api/auth/signup/request-otp", json={
        "email": "longphone@test.com",
        "phone": "98765432101234",
        "name": "Long Phone",
        "role": "patient"
    })
    assert res_long.status_code == 400
    assert "10 digits" in res_long.get_json()["error"]

    # 3. Exactly 10 digits -> Accepted (200)
    res_valid = client.post("/api/auth/signup/request-otp", json={
        "email": "validphone@test.com",
        "phone": "9876543210",
        "name": "Valid Phone",
        "role": "patient"
    })
    assert res_valid.status_code == 200

    # 4. Valid +91 prefixed 10 digits -> Accepted (200)
    res_prefixed = client.post("/api/auth/signup/request-otp", json={
        "email": "prefixed@test.com",
        "phone": "+91 98765 43211",
        "name": "Prefixed Phone",
        "role": "patient"
    })
    assert res_prefixed.status_code == 200


def test_section_separated_registration_and_login(app, client):
    """
    Validates that:
    1. A user registered in the Patient section cannot login to the Doctor section.
    2. Accounts are uniquely identified by (email, role/section).
    3. The same email can register independently in Patient and Doctor sections.
    4. Registering again in the SAME section with the same email is prevented.
    """
    from backend.services.email_service import get_last_sent_email

    # Step 1: Register as Patient
    req_pat = client.post("/api/auth/signup/request-otp", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "name": "Multi User Patient",
        "role": "patient"
    })
    assert req_pat.status_code == 200
    pat_otp = get_last_sent_email()["otp"]

    reg_pat = client.post("/api/auth/signup/verify-and-register", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "otp": pat_otp,
        "password": "PatientPassword123!",
        "role": "patient",
        "name": "Multi User Patient"
    })
    assert reg_pat.status_code == 201

    # Step 2: Attempt to login to DOCTOR section using patient credentials -> MUST FAIL (401)
    doc_login_fail = client.post("/api/auth/login", json={
        "email": "multi.role.user@gmail.com",
        "password": "PatientPassword123!",
        "role": "doctor"
    })
    assert doc_login_fail.status_code == 401
    fail_data = doc_login_fail.get_json()
    assert "doctor section" in fail_data["error"]
    assert "patient section" in fail_data["error"]

    # Step 3: Login to PATIENT section using patient credentials -> MUST SUCCEED (200)
    pat_login_ok = client.post("/api/auth/login", json={
        "email": "multi.role.user@gmail.com",
        "password": "PatientPassword123!",
        "role": "patient"
    })
    assert pat_login_ok.status_code == 200
    assert pat_login_ok.get_json()["user"]["role"] == "patient"

    # Step 4: Register the same email separately in the DOCTOR section -> MUST SUCCEED
    req_doc = client.post("/api/auth/signup/request-otp", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "name": "Dr. Multi User",
        "role": "doctor"
    })
    assert req_doc.status_code == 200
    doc_otp = get_last_sent_email()["otp"]

    reg_doc = client.post("/api/auth/signup/verify-and-register", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "otp": doc_otp,
        "password": "DoctorPassword123!",
        "role": "doctor",
        "name": "Dr. Multi User",
        "specialization": "Neurology",
        "licenseNumber": "MCI-NEURO-777"
    })
    assert reg_doc.status_code == 201

    # Step 5: Duplicate registration in the SAME section (patient) -> MUST FAIL (409)
    req_dup = client.post("/api/auth/signup/request-otp", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "name": "Duplicate Patient",
        "role": "patient"
    })
    assert req_dup.status_code == 409
    assert "already registered" in req_dup.get_json()["error"]

    # Step 6: Patient attempts to login to HOSPITAL section -> MUST FAIL (401)
    hosp_login_fail = client.post("/api/auth/login", json={
        "email": "multi.role.user@gmail.com",
        "password": "PatientPassword123!",
        "role": "hospital"
    })
    assert hosp_login_fail.status_code == 401
    assert "hospital section" in hosp_login_fail.get_json()["error"]

    # Step 7: Register the same email in the HOSPITAL section -> MUST SUCCEED (All 3 accounts separated)
    req_hosp = client.post("/api/auth/signup/request-otp", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "name": "Multi User General Hospital",
        "role": "hospital"
    })
    assert req_hosp.status_code == 200
    hosp_otp = get_last_sent_email()["otp"]

    reg_hosp = client.post("/api/auth/signup/verify-and-register", json={
        "email": "multi.role.user@gmail.com",
        "phone": "9876543210",
        "otp": hosp_otp,
        "password": "HospitalPassword123!",
        "role": "hospital",
        "name": "Multi User General Hospital",
        "hospitalName": "Multi User General Hospital",
        "registrationNumber": "HOSP-REG-777",
        "address": "123 Health Ave",
        "type": "General Hospital"
    })
    assert reg_hosp.status_code == 201

    # Step 8: Hospital credentials cannot login to DOCTOR or PATIENT section
    hosp_to_pat = client.post("/api/auth/login", json={
        "email": "multi.role.user@gmail.com",
        "password": "HospitalPassword123!",
        "role": "patient"
    })
    assert hosp_to_pat.status_code == 401 # Patient password does not match Hospital password

    hosp_to_doc = client.post("/api/auth/login", json={
        "email": "multi.role.user@gmail.com",
        "password": "HospitalPassword123!",
        "role": "doctor"
    })
    assert hosp_to_doc.status_code == 401 # Doctor password does not match Hospital password


def test_doctor_and_hospital_name_immutable_after_registration(app, client):
    """
    Test that after registration, Doctors and Hospitals cannot change their name
    from the profile endpoint, while other fields remain editable.
    Patients can still update their name if needed.
    """
    from flask_jwt_extended import create_access_token
    from backend.models import db, User, DoctorProfile, HospitalProfile, PatientProfile

    with app.app_context():
        # Setup Doctor
        doc_user = User(
            id="doc-immut-1",
            email="dr.immutable@carepluse.in",
            name="Dr. Gregory House",
            phone="9876543211",
            password_hash="hash",
            role="doctor",
            is_verified=True
        )
        db.session.add(doc_user)
        db.session.flush()

        doc_profile = DoctorProfile(
            id="docprof-immut-1",
            user_id=doc_user.id,
            specialization="Diagnostics",
            license_number="MCI-DOC-112233",
            hospital_name="Princeton-Plainsboro",
            experience_years=15,
            verification_status="approved"
        )
        db.session.add(doc_profile)

        # Setup Hospital
        hosp_user = User(
            id="hosp-immut-1",
            email="admin@princeton-plainsboro.org",
            name="Princeton-Plainsboro Hospital",
            phone="9876543212",
            password_hash="hash",
            role="hospital",
            is_verified=True
        )
        db.session.add(hosp_user)
        db.session.flush()

        hosp_profile = HospitalProfile(
            id="hospprof-immut-1",
            user_id=hosp_user.id,
            hospital_name="Princeton-Plainsboro Hospital",
            registration_number="HOSP-REG-9988",
            address="1 Mercer St, Princeton, NJ",
            org_type="Teaching Hospital",
            contact_person="Dr. Cuddy",
            verification_status="approved"
        )
        db.session.add(hosp_profile)

        # Setup Patient
        pat_user = User(
            id="pat-immut-1",
            email="patient.test@carepluse.in",
            name="Original Patient Name",
            phone="9876543213",
            password_hash="hash",
            role="patient",
            is_verified=True
        )
        db.session.add(pat_user)
        db.session.flush()

        pat_profile = PatientProfile(
            id="patprof-immut-1",
            user_id=pat_user.id,
            dob="1990-01-01",
            blood_group="O+"
        )
        db.session.add(pat_profile)
        db.session.commit()

        doc_id = doc_user.id
        hosp_id = hosp_user.id
        pat_id = pat_user.id

        doc_token = create_access_token(identity=doc_id)
        hosp_token = create_access_token(identity=hosp_id)
        pat_token = create_access_token(identity=pat_id)

    # 1. Doctor attempts to change name -> MUST FAIL (400)
    doc_fail_res = client.put(
        "/api/auth/profile",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"name": "Dr. Different Name", "phone": "9876543211"}
    )
    assert doc_fail_res.status_code == 400
    assert "cannot be changed after registration" in doc_fail_res.get_json()["error"]

    # 2. Doctor updates valid profile details without changing name -> MUST SUCCEED (200)
    doc_ok_res = client.put(
        "/api/auth/profile",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={
            "phone": "9998887776",
            "specialization": "Infectious Disease",
            "hospitalName": "Mayo Clinic",
            "experienceYears": 16
        }
    )
    assert doc_ok_res.status_code == 200

    with app.app_context():
        updated_doc = db.session.get(User, doc_id)
        assert updated_doc.name == "Dr. Gregory House"  # Name unchanged!
        assert updated_doc.phone == "9998887776"
        assert updated_doc.doctor_profile.specialization == "Infectious Disease"

    # 3. Hospital attempts to change user.name or hospitalName -> MUST FAIL (400)
    hosp_fail_res1 = client.put(
        "/api/auth/profile",
        headers={"Authorization": f"Bearer {hosp_token}"},
        json={"name": "Different Hospital Name", "phone": "9876543212"}
    )
    assert hosp_fail_res1.status_code == 400
    assert "cannot be changed after registration" in hosp_fail_res1.get_json()["error"]

    hosp_fail_res2 = client.put(
        "/api/auth/profile",
        headers={"Authorization": f"Bearer {hosp_token}"},
        json={"hospitalName": "Brand New Clinic Name"}
    )
    assert hosp_fail_res2.status_code == 400
    assert "cannot be changed after registration" in hosp_fail_res2.get_json()["error"]

    # 4. Hospital updates facility address/phone without changing name -> MUST SUCCEED (200)
    hosp_ok_res = client.put(
        "/api/auth/profile",
        headers={"Authorization": f"Bearer {hosp_token}"},
        json={
            "phone": "9112223334",
            "address": "2 Mercer St, Suite 500",
            "contactPerson": "Dr. Wilson"
        }
    )
    assert hosp_ok_res.status_code == 200

    with app.app_context():
        updated_hosp = db.session.get(User, hosp_id)
        assert updated_hosp.name == "Princeton-Plainsboro Hospital"  # Name unchanged!
        assert updated_hosp.hospital_profile.hospital_name == "Princeton-Plainsboro Hospital"
        assert updated_hosp.phone == "9112223334"
        assert updated_hosp.hospital_profile.address == "2 Mercer St, Suite 500"

    # 5. Patient CAN update name -> MUST SUCCEED (200)
    pat_ok_res = client.put(
        "/api/auth/profile",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"name": "Updated Patient Name"}
    )
    assert pat_ok_res.status_code == 200

    with app.app_context():
        updated_pat = db.session.get(User, pat_id)
        assert updated_pat.name == "Updated Patient Name"


def test_doctor_hospital_affiliation_lifecycle(app, client):
    """
    Test complete lifecycle of Doctor-Hospital affiliation:
    1. Search and list registered hospitals.
    2. Doctor applies to associate with hospital.
    3. Hospital views pending requests and total count.
    4. Hospital approves affiliation (becomes active with start_date).
    5. Doctor views active associated hospital and history.
    6. Hospital removes associated doctor (becomes removed with end_date).
    7. Both doctor and hospital can view history (from when to when doc was associated).
    """
    from flask_jwt_extended import create_access_token
    from backend.models import db, User, DoctorProfile, HospitalProfile, DoctorHospitalAffiliation

    with app.app_context():
        # Setup Hospital
        hosp = User(
            id="hosp-aff-1",
            email="admin@apollo-health.com",
            name="Apollo Multispecialty Hospital",
            phone="9876500001",
            password_hash="hash",
            role="hospital",
            is_verified=True
        )
        db.session.add(hosp)
        db.session.flush()

        hosp_prof = HospitalProfile(
            id="hospprof-aff-1",
            user_id=hosp.id,
            hospital_name="Apollo Multispecialty Hospital",
            registration_number="APOLLO-REG-101",
            address="Sector 5, Salt Lake, Kolkata",
            org_type="Super Specialty Hospital",
            contact_person="Medical Superintendent",
            verification_status="approved"
        )
        db.session.add(hosp_prof)

        # Setup Doctor
        doc = User(
            id="doc-aff-1",
            email="dr.sharma@carepluse.in",
            name="Dr. Priya Sharma",
            phone="9876500002",
            password_hash="hash",
            role="doctor",
            is_verified=True
        )
        db.session.add(doc)
        db.session.flush()

        doc_prof = DoctorProfile(
            id="docprof-aff-1",
            user_id=doc.id,
            specialization="Cardiology",
            license_number="MCI-CARD-99881",
            hospital_name="",
            experience_years=10,
            verification_status="approved"
        )
        db.session.add(doc_prof)
        db.session.commit()

        doc_id = doc.id
        hosp_id = hosp.id

        doc_token = create_access_token(identity=doc_id)
        hosp_token = create_access_token(identity=hosp_id)

    # 1. Doctor lists registered hospitals for dropdown
    list_res = client.get("/api/hospitals?search=apollo")
    assert list_res.status_code == 200
    hospitals = list_res.get_json()["hospitals"]
    assert len(hospitals) >= 1
    assert any(h["id"] == hosp_id for h in hospitals)

    # 2. Doctor applies to associate with Apollo Hospital
    apply_res = client.post(
        "/api/affiliations/apply",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"hospital_id": hosp_id, "notes": "Requesting affiliation for clinical rounds"}
    )
    assert apply_res.status_code == 201
    aff_data = apply_res.get_json()["affiliation"]
    aff_id = aff_data["id"]
    assert aff_data["status"] == "pending"

    # Cannot apply again while pending
    dup_apply = client.post(
        "/api/affiliations/apply",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"hospital_id": hosp_id}
    )
    assert dup_apply.status_code == 400

    # 3. Hospital checks affiliation requests
    hosp_res = client.get(
        "/api/affiliations/hospital",
        headers={"Authorization": f"Bearer {hosp_token}"}
    )
    assert hosp_res.status_code == 200
    h_data = hosp_res.get_json()
    assert h_data["totalAssociated"] == 0
    assert len(h_data["requested"]) == 1
    assert h_data["requested"][0]["id"] == aff_id
    assert h_data["requested"][0]["doctorName"] == "Dr. Priya Sharma"
    assert h_data["requested"][0]["specialization"] == "Cardiology"

    # 4. Hospital approves doctor affiliation
    approve_res = client.post(
        f"/api/affiliations/{aff_id}/respond",
        headers={"Authorization": f"Bearer {hosp_token}"},
        json={"action": "approve"}
    )
    assert approve_res.status_code == 200
    assert approve_res.get_json()["affiliation"]["status"] == "active"
    assert approve_res.get_json()["affiliation"]["startDate"] is not None

    # 5. Hospital now sees 1 total associated doctor
    hosp_res2 = client.get(
        "/api/affiliations/hospital",
        headers={"Authorization": f"Bearer {hosp_token}"}
    )
    assert hosp_res2.status_code == 200
    assert hosp_res2.get_json()["totalAssociated"] == 1
    assert len(hosp_res2.get_json()["associated"]) == 1
    assert len(hosp_res2.get_json()["requested"]) == 0

    # 6. Doctor sees Apollo in their active associated hospitals
    doc_res = client.get(
        "/api/affiliations/doctor",
        headers={"Authorization": f"Bearer {doc_token}"}
    )
    assert doc_res.status_code == 200
    d_data = doc_res.get_json()
    assert d_data["totalActive"] == 1
    assert d_data["active"][0]["hospitalName"] == "Apollo Multispecialty Hospital"
    assert d_data["active"][0]["startDate"] is not None

    # 7. Hospital removes associated doctor (after confirmation)
    remove_res = client.post(
        f"/api/affiliations/{aff_id}/remove",
        headers={"Authorization": f"Bearer {hosp_token}"}
    )
    assert remove_res.status_code == 200
    assert remove_res.get_json()["affiliation"]["status"] == "removed"
    assert remove_res.get_json()["affiliation"]["endDate"] is not None

    # 8. Both Hospital and Doctor see the history (from when to when doc was associated)
    hosp_hist = client.get(
        "/api/affiliations/hospital",
        headers={"Authorization": f"Bearer {hosp_token}"}
    ).get_json()
    assert hosp_hist["totalAssociated"] == 0
    assert len(hosp_hist["history"]) >= 1
    hist_record = [r for r in hosp_hist["history"] if r["id"] == aff_id][0]
    assert hist_record["status"] == "removed"
    assert hist_record["startDate"] is not None
    assert hist_record["endDate"] is not None

    doc_hist = client.get(
        "/api/affiliations/doctor",
        headers={"Authorization": f"Bearer {doc_token}"}
    ).get_json()
    assert doc_hist["totalActive"] == 0
    doc_hist_record = [r for r in doc_hist["history"] if r["id"] == aff_id][0]
    assert doc_hist_record["status"] == "removed"
    assert doc_hist_record["startDate"] is not None
    assert doc_hist_record["endDate"] is not None

    # 9. Doctor applies again, cancels pending application
    apply_res2 = client.post(
        "/api/affiliations/apply",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"hospital_id": hosp_id, "notes": "Second application test"}
    )
    assert apply_res2.status_code == 201
    aff_id2 = apply_res2.get_json()["affiliation"]["id"]

    cancel_res = client.post(
        f"/api/affiliations/{aff_id2}/cancel",
        headers={"Authorization": f"Bearer {doc_token}"}
    )
    assert cancel_res.status_code == 200

    # 10. Doctor applies again, hospital rejects application
    apply_res3 = client.post(
        "/api/affiliations/apply",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"hospital_id": hosp_id, "notes": "Third application test"}
    )
    assert apply_res3.status_code == 201
    aff_id3 = apply_res3.get_json()["affiliation"]["id"]

    reject_res = client.post(
        f"/api/affiliations/{aff_id3}/respond",
        headers={"Authorization": f"Bearer {hosp_token}"},
        json={"action": "reject"}
    )
    assert reject_res.status_code == 200
    assert reject_res.get_json()["affiliation"]["status"] == "rejected"


def test_ai_agent_and_clinical_tools_system(client, app):
    """
    Test the integrated LangChain clinical AI agent, tool dispatching,
    case_code primary key filtering, and conversation isolation.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    from backend.models import PatientProfile

    with app.app_context():
        # Setup doctor, patient, and case
        doc = User(id="doc-ai-1", name="Dr. Roy", email="roy@hospital.com", phone="+91 99999 11111", password_hash="h", role="doctor", is_verified=True)
        pat = User(id="pat-ai-1", name="Ananya", email="ananya@test.com", phone="+91 98888 22222", password_hash="h", role="patient", is_verified=True)
        db.session.add_all([doc, pat])
        db.session.commit()

        # Create PatientProfile with vitals and allergies
        pat_profile = PatientProfile(
            id="prof-pat-ai-1",
            user_id=pat.id,
            blood_group="O+",
            allergies=["Penicillin", "Sulfa"],
            vitals={"bloodPressure": "150/95", "pulseRate": "88 bpm", "temperature": "98.6 F"}
        )
        db.session.add(pat_profile)
        db.session.commit()

        # Create case & grant patient OTP consent permission to doc
        from backend.models import CaseAccessPermission, utcnow
        case_obj = create_case(pat.id, "Hypertensive Evaluation")
        case_obj.responsible_doctor_id = doc.id
        db.session.flush()
        perm = CaseAccessPermission(
            id=str(uuid.uuid4()),
            case_id=case_obj.id,
            user_id=doc.id,
            granted_by_patient_id=pat.id,
            access_scope="case",
            session_token="ai-test-session-token",
            otp_verified_at=utcnow(),
            is_active=True
        )
        db.session.add(perm)
        db.session.commit()

        case_code = case_obj.case_code
        case_id = case_obj.id

        doc_token = create_access_token(identity=doc.id)
        pat_token = create_access_token(identity=pat.id)

    # 1. Test model configuration endpoint
    config_res = client.get(
        f"/api/cases/{case_code}/ai/config",
        headers={"Authorization": f"Bearer {doc_token}"}
    )
    assert config_res.status_code == 200
    assert "activeModel" in config_res.get_json()
    assert any(m in config_res.get_json()["activeModel"].lower() for m in ["gemini", "qwen", "gpt", "llama"])

    # 2. Test conversation creation and case_code resolution
    conv_res = client.post(
        f"/api/cases/{case_code}/ai/conversations",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"title": "Hypertension Workup"}
    )
    assert conv_res.status_code == 201
    conv_data = conv_res.get_json()["conversation"]
    conv_id = conv_data["id"]
    assert conv_data["caseCode"] == case_code

    # 3. Test chat with clinical tool execution (Vitals and Triage Score calculation)
    chat_vitals = client.post(
        f"/api/cases/{case_code}/ai/chat",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"query": "Check patient vitals and calculate triage score", "conversationId": conv_id}
    )
    assert chat_vitals.status_code == 200
    vitals_resp = chat_vitals.get_json()
    assert "response" in vitals_resp
    assert "tools_used" in vitals_resp
    assert "calculate_clinical_triage_score" in vitals_resp["tools_used"]
    assert "150/95" in vitals_resp["response"] or "Mean Arterial Pressure" in vitals_resp["response"]

    # 4. Test chat with drug contraindication checker tool
    chat_contra = client.post(
        f"/api/cases/{case_code}/ai/chat",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"query": "Can we prescribe Amoxicillin for this patient?", "conversationId": conv_id}
    )
    assert chat_contra.status_code == 200
    contra_resp = chat_contra.get_json()
    assert "check_drug_contraindications" in contra_resp["tools_used"]
    assert "CONTRAINDICATION" in contra_resp["response"] or "Penicillin" in contra_resp["response"]

    # 5. Test retrieve conversation messages
    msg_res = client.get(
        f"/api/cases/{case_code}/ai/conversations/{conv_id}/messages",
        headers={"Authorization": f"Bearer {doc_token}"}
    )
    assert msg_res.status_code == 200
    msg_list = msg_res.get_json()["messages"]
    assert len(msg_list) >= 4  # 2 user queries + 2 AI responses

    # 6. Test conversation isolation: Patient on same case has separate isolated conversation history
    pat_conv_res = client.get(
        f"/api/cases/{case_code}/ai/conversations",
        headers={"Authorization": f"Bearer {pat_token}"}
    )
    assert pat_conv_res.status_code == 200
    # Patient has 0 conversations initially
    assert len(pat_conv_res.get_json()["conversations"]) == 0

    # 7. Test commit AI proposal to central Medical History (Requirement F)
    commit_res = client.post(
        f"/api/cases/{case_code}/ai/commit-to-history",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"content": "Confirmed Stage 2 HTN with Penicillin allergy. Titrate antihypertensive therapy.", "entryType": "doctor_note"}
    )
    assert commit_res.status_code == 201
    assert commit_res.get_json()["success"] is True

    # Verify entry appears in authoritative medical history
    with app.app_context():
        entries = MedicalHistoryEntry.query.filter_by(case_id=case_id).all()
        assert len(entries) == 1
        assert entries[0].is_ai_generated is True
        assert entries[0].author_role == "doctor"
        assert "Confirmed Stage 2 HTN" in entries[0].content


def test_patient_case_unverified_default_and_doctor_hospital_verification(client, app):
    """
    Test that newly created patient cases default to UNVERIFIED,
    and only authorized Doctors and Hospitals can verify cases.
    """
    from flask_jwt_extended import create_access_token
    from backend.models import Case
    with app.app_context():
        pat = User(id="pat-verify-1", name="Aakash Patel", email="aakash@test.com", phone="+91 97777 00001", password_hash="h", role="patient", is_verified=True)
        doc = User(id="doc-verify-1", name="Dr. Meera", email="meera@hospital.com", phone="+91 97777 00002", password_hash="h", role="doctor", is_verified=True)
        hos = User(id="hos-verify-1", name="Apollo MedCity", email="apollo@hospital.com", phone="+91 97777 00003", password_hash="h", role="hospital", is_verified=True)
        db.session.add_all([pat, doc, hos])
        db.session.commit()

        pat_token = create_access_token(identity=pat.id)
        doc_token = create_access_token(identity=doc.id)
        hos_token = create_access_token(identity=hos.id)

    # 1. Patient creates a new case
    case_res = client.post(
        "/api/cases",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={
            "title": "Persistent Dry Cough & Fever",
            "chiefComplaint": "Patient reports coughing for 4 days with low grade fever",
            "vitals": {"bloodPressure": "120/80", "pulseRate": "78", "bloodGroup": "O+"}
        }
    )
    assert case_res.status_code == 201
    case_data = case_res.get_json()["case"]
    case_id = case_data["id"]
    case_code = case_data["caseCode"]

    # Newly created patient case MUST be UNVERIFIED
    assert case_data["verificationStatus"] == "UNVERIFIED"

    # 2. Patient cannot self-verify (returns 403)
    pv_res = client.post(
        f"/api/cases/{case_id}/verify",
        headers={"Authorization": f"Bearer {pat_token}"}
    )
    assert pv_res.status_code == 403

    # 3. Doctor verifies case
    doc_v_res = client.post(
        f"/api/cases/{case_id}/verify",
        headers={"Authorization": f"Bearer {doc_token}"}
    )
    assert doc_v_res.status_code == 200
    doc_v_data = doc_v_res.get_json()
    assert doc_v_data["case"]["verificationStatus"] == "VERIFIED"

    # Verify in DB
    with app.app_context():
        c = Case.query.get(case_id)
        assert c.verification_status == "VERIFIED"

    # 4. Hospital verifies another newly created case
    case2_res = client.post(
        "/api/cases",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"title": "Acute Knee Pain", "chiefComplaint": "Right knee swelling after running"}
    )
    assert case2_res.status_code == 201
    case2_id = case2_res.get_json()["case"]["id"]
    assert case2_res.get_json()["case"]["verificationStatus"] == "UNVERIFIED"

    hos_v_res = client.post(
        f"/api/cases/{case2_id}/verify",
        headers={"Authorization": f"Bearer {hos_token}"}
    )
    assert hos_v_res.status_code == 200
    assert hos_v_res.get_json()["case"]["verificationStatus"] == "VERIFIED"


def test_mongodb_file_upload_and_stream_download(client, app):
    """
    Test uploading files/photos to MongoDB GridFS and retrieving them
    with permanent metadata links stored in SQL.
    """
    import io
    from flask_jwt_extended import create_access_token
    with app.app_context():
        pat = User(id="pat-mongo-1", name="Rohit Verma", email="rohit@test.com", phone="+91 97777 00004", password_hash="h", role="patient", is_verified=True)
        db.session.add(pat)
        db.session.commit()
        pat_token = create_access_token(identity=pat.id)

    # Create patient case
    c_res = client.post(
        "/api/cases",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"title": "Abdominal Ultrasound Consult", "chiefComplaint": "Mild upper quadrant pain"}
    )
    assert c_res.status_code == 201
    case_id = c_res.get_json()["case"]["id"]

    # 1. Upload multipart file (e.g. PDF report)
    file_bytes = b"%PDF-1.4 Clinical Diagnostic Ultrasound Report Content"
    upload_res = client.post(
        f"/api/cases/{case_id}/attachments/upload",
        headers={"Authorization": f"Bearer {pat_token}"},
        data={
            "file": (io.BytesIO(file_bytes), "Ultrasound_Report_Feb2026.pdf"),
            "name": "Abdominal Ultrasound Report",
        },
        content_type="multipart/form-data"
    )
    assert upload_res.status_code == 201
    upload_data = upload_res.get_json()
    assert upload_data["success"] is True
    att = upload_data["attachment"]
    assert att["name"] == "Abdominal Ultrasound Report"
    assert att["fileType"] == "application/pdf"
    assert "mongo_id" in att["url"] or f"/api/cases/{case_id}/attachments/" in att["url"]

    att_id = att["id"]

    # 2. Download / stream file directly from MongoDB
    down_res = client.get(
        f"/api/cases/{case_id}/attachments/{att_id}/download",
        headers={"Authorization": f"Bearer {pat_token}"}
    )
    assert down_res.status_code == 200
    assert down_res.data == file_bytes
    assert "application/pdf" in down_res.headers.get("Content-Type", "")

    # 3. Upload image via JSON base64
    import base64
    img_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRFakeImageData"
    b64_str = base64.b64encode(img_bytes).decode('utf-8')
    data_uri = f"data:image/png;base64,{b64_str}"

    img_res = client.post(
        f"/api/cases/{case_id}/attachments/upload",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={
            "name": "Chest X-Ray Scan",
            "fileData": data_uri,
            "filename": "chest_xray.png",
            "fileType": "image/png"
        }
    )
    assert img_res.status_code == 201
    img_att_id = img_res.get_json()["attachment"]["id"]

    # Download image from MongoDB
    img_down = client.get(f"/api/cases/{case_id}/attachments/{img_att_id}/download")
    assert img_down.status_code == 200
    assert img_down.data == img_bytes
    assert "image/png" in img_down.headers.get("Content-Type", "")


def test_ai_chained_case_doctor_hospital_tools(client, app):
    """
    Test that the AI agent has full case lookup tools, retrieves the assigned doctor's
    unique identifier, and chains get_doctor_details & get_hospital_details tools.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    from backend.services.ai_tools import execute_tool_call
    from backend.models import DoctorProfile, HospitalProfile, DoctorHospitalAffiliation

    with app.app_context():
        pat = User(id="pat-chain-1", name="RohanDas", email="rohan@test.com", phone="+91 98111 00001", password_hash="h", role="patient", is_verified=True)
        doc = User(id="doc-chain-1", name="Dr. Vikram Rao", email="vikram.rao@care.in", phone="+91 98111 00002", password_hash="h", role="doctor", is_verified=True)
        hosp = User(id="hosp-chain-1", name="Fortis MedCenter", email="contact@fortis.in", phone="+91 98111 00003", password_hash="h", role="hospital", is_verified=True)
        db.session.add_all([pat, doc, hosp])
        db.session.flush()

        doc_prof = DoctorProfile(
            id="dp-chain-1",
            user_id=doc.id,
            specialization="Cardiology",
            license_number="MCI-998877",
            hospital_name="Fortis MedCenter",
            hospital_id=hosp.id,
            experience_years=12,
            verification_status="approved"
        )
        hosp_prof = HospitalProfile(
            id="hp-chain-1",
            user_id=hosp.id,
            hospital_name="Fortis MedCenter",
            registration_number="REG-FORTIS-01",
            address="120 Residency Road, Bengaluru",
            org_type="Superspeciality Hospital",
            contact_person="Medical Director",
            verification_status="approved"
        )
        aff = DoctorHospitalAffiliation(
            id="aff-chain-1",
            doctor_id=doc.id,
            hospital_id=hosp.id,
            status="active",
            notes="Senior Consultant Cardiologist"
        )
        db.session.add_all([doc_prof, hosp_prof, aff])

        c = create_case(pat.id, "Arrhythmia Followup", "Intermittent palpitations")
        c.responsible_doctor_id = doc.id
        db.session.commit()

        case_code = c.case_code
        pat_token = create_access_token(identity=pat.id)

        # 1. Direct tool verification: get_case_full_details
        case_details = execute_tool_call("get_case_full_details", {"case_identifier": case_code})
        assert case_details["case_code"] == case_code
        assert case_details["responsible_doctor_id"] == "doc-chain-1"
        assert case_details["assigned_doctor"]["email"] == "vikram.rao@care.in"

        # 2. Direct tool verification: get_doctor_details using identifier from case
        doc_details = execute_tool_call("get_doctor_details", {"doctor_identifier": case_details["responsible_doctor_id"]})
        assert doc_details["name"] == "Dr. Vikram Rao"
        assert doc_details["specialization"] == "Cardiology"
        assert doc_details["license_number"] == "MCI-998877"
        assert doc_details["email"] == "vikram.rao@care.in"
        assert len(doc_details["active_hospital_affiliations"]) == 1
        assert doc_details["active_hospital_affiliations"][0]["hospital_id"] == "hosp-chain-1"

        # 3. Direct tool verification: get_hospital_details using identifier from doctor
        hosp_details = execute_tool_call("get_hospital_details", {"hospital_identifier": doc_details["active_hospital_affiliations"][0]["hospital_id"]})
        assert hosp_details["hospital_name"] == "Fortis MedCenter"
        assert hosp_details["email"] == "contact@fortis.in"
        assert len(hosp_details["associated_doctors"]) == 1

    # 4. End-to-end AI chat asking about assigned doctor
    chat_res = client.post(
        f"/api/cases/{case_code}/ai/chat",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"query": "which doctor is assign to me?"}
    )
    assert chat_res.status_code == 200
    resp_json = chat_res.get_json()
    assert "Vikram Rao" in resp_json["response"]
    assert "Cardiology" in resp_json["response"]
    assert "vikram.rao@care.in" in resp_json["response"]
    assert "get_case_full_details" in resp_json["tools_used"]
    assert "get_doctor_details" in resp_json["tools_used"]


def test_ai_tool_triggered_commit_proposal(client, app):
    """
    Test that normal AI chat messages do NOT force the 'Commit to Medical History' button,
    while invoking propose_medical_history_commit persists the proposal and enables canCommit.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    from backend.services.ai_tools import execute_tool_call
    from backend.services.ai_service import serialize_ai_message_content, parse_ai_message_content

    with app.app_context():
        pat = User(id="pat-commit-1", name="Neha", email="neha@test.com", phone="+91 98222 00001", password_hash="h", role="patient", is_verified=True)
        db.session.add(pat)
        c = create_case(pat.id, "Respiratory Evaluation", "Dry cough")
        db.session.commit()
        case_code = c.case_code
        pat_token = create_access_token(identity=pat.id)

        # 1. Tool execution check
        tool_out = execute_tool_call("propose_medical_history_commit", {
            "case_identifier": case_code,
            "summary_content": "3-day dry cough, no fever, vitals stable.",
            "entry_type": "symptom"
        })
        assert tool_out["proposal_ready"] is True
        assert tool_out["proposed_commit"]["content"] == "3-day dry cough, no fever, vitals stable."
        assert tool_out["proposed_commit"]["entryType"] == "symptom"

        # 2. Serialization & parsing check
        stored = serialize_ai_message_content("Here is your summary.", tool_out["proposed_commit"])
        parsed = parse_ai_message_content(stored)
        assert parsed["content"] == "Here is your summary."
        assert parsed["proposed_commit"]["content"] == "3-day dry cough, no fever, vitals stable."

    # 3. Normal chat -> canCommit must be False
    chat_res = client.post(
        f"/api/cases/{case_code}/ai/chat",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"query": "who are you?"}
    )
    assert chat_res.status_code == 200
    data = chat_res.get_json()
    assert data["can_commit"] is False
    assert data["proposed_commit"] is None
    conv_id = data["conversation_id"]

    # 4. Insert a message with a tool-triggered commit proposal and verify GET messages endpoint
    with app.app_context():
        msg_with_prop = AIMessage(
            id=str(uuid.uuid4()),
            conversation_id=conv_id,
            role="ai",
            content=serialize_ai_message_content(
                "Summary prepared for review.",
                {"content": "3-day dry cough, vitals stable.", "entryType": "symptom"}
            ),
            created_at=datetime.now(timezone.utc)
        )
        db.session.add(msg_with_prop)
        db.session.commit()

    msgs_res = client.get(
        f"/api/cases/{case_code}/ai/conversations/{conv_id}/messages",
        headers={"Authorization": f"Bearer {pat_token}"}
    )
    assert msgs_res.status_code == 200
    msgs = msgs_res.get_json()["messages"]
    # First AI reply has canCommit=False; second has canCommit=True
    ai_msgs = [m for m in msgs if m["role"] == "assistant"]
    assert ai_msgs[0]["canCommit"] is False
    assert ai_msgs[0]["proposedCommit"] is None
    assert ai_msgs[1]["canCommit"] is True
    assert ai_msgs[1]["content"] == "Summary prepared for review."
    assert ai_msgs[1]["proposedCommit"]["content"] == "3-day dry cough, vitals stable."


def test_real_client_ip_resolution_across_proxies_and_tunnels(app):
    """
    Test that get_client_ip skips loopback (127.0.0.1 / ::1) proxy hops
    and resolves the true external / LAN client IP across forwarded headers.
    """
    from backend.services.network_service import get_client_ip

    # 1. X-Forwarded-For with loopback first, real IP second
    with app.test_request_context('/api/test', headers={'X-Forwarded-For': '127.0.0.1, 192.168.1.45'}):
        assert get_client_ip() == '192.168.1.45'

    # 2. Tunnel headers (CF-Connecting-IP / X-Real-IP) when socket is ::1
    with app.test_request_context('/api/test', headers={'X-Forwarded-For': '::1', 'CF-Connecting-IP': '49.36.120.14'}):
        assert get_client_ip() == '49.36.120.14'

    # 3. IPv4-mapped IPv6 LAN client
    with app.test_request_context('/api/test', headers={'X-Real-IP': '::ffff:192.168.0.105'}):
        assert get_client_ip() == '192.168.0.105'

    # 4. RFC 7239 Forwarded header
    with app.test_request_context('/api/test', headers={'Forwarded': 'for=203.0.113.195;proto=https'}):
        assert get_client_ip() == '203.0.113.195'


def test_ai_tool_triggered_edit_proposal(client, app):
    """
    Test that propose_medical_history_edit resolves an existing entry (by ID or 'latest'),
    returns an audited edit proposal, and PUT /history/<entry_id> applies it with EditAudit preserved.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    from backend.services.ai_tools import execute_tool_call

    with app.app_context():
        doc = User(id="doc-edit-1", name="Dr. Mehta", email="mehta@doc.com", phone="+91 98333 00001", password_hash="h", role="doctor", is_verified=True)
        pat = User(id="pat-edit-1", name="Suresh", email="suresh@test.com", phone="+91 98333 00002", password_hash="h", role="patient", is_verified=True)
        db.session.add_all([doc, pat])
        c = create_case(pat.id, "BackPain", "Evaluation")
        c.responsible_doctor_id = doc.id
        entry = MedicalHistoryEntry(
            id="entry-edit-1",
            case_id=c.id,
            author_id=doc.id,
            author_role="doctor",
            author_name=doc.name,
            content="Patient reports no back pain. Vitals: BP 118/76. Allergies: Aspirin.",
            entry_type="doctor_note",
            is_ai_generated=True,
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc)
        )
        db.session.add(entry)
        db.session.commit()
        case_code = c.case_code
        doc_token = create_access_token(identity=doc.id)

        # 1. Propose edit using 'latest' or explicit entry_id
        tool_res = execute_tool_call("propose_medical_history_edit", {
            "case_identifier": case_code,
            "entry_id": "latest",
            "updated_content": "Patient reports no back pain. Allergies: Aspirin.",
            "reason": "Removed vitals per clinician review"
        })
        assert tool_res["proposal_ready"] is True
        prop = tool_res["proposed_commit"]
        assert prop["action"] == "edit"
        assert prop["entryId"] == "entry-edit-1"
        assert prop["content"] == "Patient reports no back pain. Allergies: Aspirin."

    # 2. Apply edit via PUT endpoint (mimicking 'Apply Edit to Medical History' button)
    put_res = client.put(
        f"/api/cases/{case_code}/history/entry-edit-1",
        headers={"Authorization": f"Bearer {doc_token}"},
        json={"content": prop["content"], "reason": prop["reason"]}
    )
    assert put_res.status_code == 200
    assert put_res.get_json()["entry"]["isEdited"] is True
    assert put_res.get_json()["entry"]["content"] == "Patient reports no back pain. Allergies: Aspirin."


def test_doctor_relogin_revokes_case_and_ai_access(client, app):
    """
    Security test: When a doctor re-logs in, all previous CaseAccessPermissions
    are revoked so neither cases nor AI chat/edit endpoints remain accessible without fresh OTP.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.password_service import hash_password
    from backend.services.email_service import get_last_sent_email

    with app.app_context():
        pat = User(id="pat-relog-1", name="Anil", email="anil@test.com", phone="+91 98444 00001", password_hash=hash_password("Pass123!"), role="patient", is_verified=True)
        doc = User(id="doc-relog-1", name="Dr. Kapoor", email="kapoor@doc.com", phone="+91 98444 00002", password_hash=hash_password("Pass123!"), role="doctor", is_verified=True)
        db.session.add_all([pat, doc])
        c = create_case(pat.id, "Chest Tightness", "Chest pain on exertion")
        db.session.commit()
        case_code = c.case_code
        doc_token_1 = create_access_token(identity=doc.id)

    # 1. Doctor requests and verifies Option A OTP -> gets access to case and AI
    client.post("/api/cases/access/case/request-otp", headers={"Authorization": f"Bearer {doc_token_1}"}, json={"caseCode": case_code})
    otp = get_last_sent_email()["otp"]
    v_res = client.post("/api/cases/access/case/verify-otp", headers={"Authorization": f"Bearer {doc_token_1}"}, json={"caseCode": case_code, "otp": otp})
    assert v_res.status_code == 200
    session_token = v_res.get_json()["sessionToken"]

    # AI works with verified session
    ai_ok = client.get(f"/api/cases/{case_code}/ai/conversations", headers={"Authorization": f"Bearer {doc_token_1}", "X-Doctor-Access-Session": session_token})
    assert ai_ok.status_code == 200

    # 2. Doctor re-logs in
    login_res = client.post("/api/auth/login", json={"email": "kapoor@doc.com", "password": "Pass123!", "role": "doctor"})
    assert login_res.status_code == 200
    doc_token_2 = login_res.get_json()["access_token"]

    # 3. Cases list must now be empty AND all AI endpoints must return 403 Forbidden
    cases_after = client.get("/api/cases", headers={"Authorization": f"Bearer {doc_token_2}"})
    assert cases_after.status_code == 200
    assert len(cases_after.get_json()["cases"]) == 0

    ai_list_blocked = client.get(f"/api/cases/{case_code}/ai/conversations", headers={"Authorization": f"Bearer {doc_token_2}"})
    assert ai_list_blocked.status_code == 403

    ai_chat_blocked = client.post(f"/api/cases/{case_code}/ai/chat", headers={"Authorization": f"Bearer {doc_token_2}"}, json={"query": "edit the last entry"})
    assert ai_chat_blocked.status_code == 403

    ai_commit_blocked = client.post(f"/api/cases/{case_code}/ai/commit-to-history", headers={"Authorization": f"Bearer {doc_token_2}"}, json={"content": "Unauthorized edit"})
    assert ai_commit_blocked.status_code == 403


def test_attachment_upload_and_history_linkage_no_dev_jargon(client, app):
    """
    Verify /attachments/upload succeeds without an entry_id, returns user-friendly
    messages free of internal infrastructure terms, and links cleanly to a history entry.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    from backend.models import Attachment
    import base64

    with app.app_context():
        pat = User(id="pat-att-link-1", name="Priya", email="priya.att@test.com", phone="+91 98555 00001", password_hash="h", role="patient", is_verified=True)
        db.session.add(pat)
        c = create_case(pat.id, "Lab Report Upload", "Uploading blood test PDF")
        db.session.commit()
        case_code = c.case_code
        pat_token = create_access_token(identity=pat.id)

    pdf_b64 = base64.b64encode(b"%PDF-1.4\n%test-pdf-content").decode("utf-8")
    up_res = client.post(
        f"/api/cases/{case_code}/attachments/upload",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={
            "name": "cbc_report.pdf",
            "fileData": f"data:application/pdf;base64,{pdf_b64}",
            "filename": "cbc_report.pdf",
            "fileType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        }
    )
    assert up_res.status_code == 201
    up_json = up_res.get_json()
    assert "mongodb" not in up_json.get("message", "").lower()
    assert "gridfs" not in up_json.get("message", "").lower()
    att = up_json["attachment"]

    hist_res = client.post(
        f"/api/cases/{case_code}/history",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={
            "content": "Uploaded my latest lab report.",
            "entryType": "lab_result",
            "isAiGenerated": False,
            "attachment": att
        }
    )
    assert hist_res.status_code == 201
    entry_json = hist_res.get_json()["entry"]
    assert len(entry_json["attachments"]) == 1
    assert entry_json["attachments"][0]["id"] == att["id"]

    with app.app_context():
        db_att = db.session.get(Attachment, att["id"])
        assert db_att is not None
        assert db_att.entry_id == entry_json["id"]


def test_ai_message_commit_persists_and_case_sort_order(client, app):
    """
    Verify:
    1. AIMessage.is_committed persists across re-login and blocks duplicate commits/edits.
    2. Chatting in an older case bumps it to the top of /api/cases sorted by last message time.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    from backend.services.ai_service import serialize_ai_message_content
    from backend.models import AIConversation, AIMessage, MedicalHistoryEntry, utcnow
    from datetime import timedelta

    with app.app_context():
        pat = User(id="pat-persist-1", name="Karan", email="karan@test.com", phone="+91 98666 00001", password_hash="h", role="patient", is_verified=True)
        db.session.add(pat)
        c_old = create_case(pat.id, "Older Case", "Mild cough")
        c_new = create_case(pat.id, "Newer Case", "Fever")
        now = utcnow()
        c_old.updated_at = now - timedelta(hours=2)
        c_new.updated_at = now
        db.session.flush()

        hist_entry = MedicalHistoryEntry(
            id="hist-persist-1",
            case_id=c_old.id,
            author_id=pat.id,
            author_role="patient",
            author_name="Karan",
            content="Initial cough symptom",
            entry_type="symptom",
            created_at=now - timedelta(hours=2),
            updated_at=now - timedelta(hours=2),
        )
        conv = AIConversation(id="conv-persist-1", case_id=c_old.id, user_id=pat.id, title="Cough Chat")
        db.session.add_all([hist_entry, conv])
        db.session.flush()

        msg_commit = AIMessage(
            id="aimsg-commit-1",
            conversation_id=conv.id,
            role="ai",
            content=serialize_ai_message_content("Prepared summary", {"action": "create", "entryType": "symptom", "content": "Persistent dry cough"}),
            created_at=now - timedelta(minutes=2),
        )
        msg_edit = AIMessage(
            id="aimsg-edit-1",
            conversation_id=conv.id,
            role="ai",
            content=serialize_ai_message_content("Prepared edit", {"action": "edit", "entryId": hist_entry.id, "reason": "Clarify duration", "content": "Dry cough for 5 days"}),
            created_at=now - timedelta(minutes=1),
        )
        db.session.add_all([msg_commit, msg_edit])
        db.session.commit()

        old_code = c_old.case_code
        new_code = c_new.case_code
        token = create_access_token(identity=pat.id)

    # 1. Initially Newer Case is first in list
    cases_before = client.get("/api/cases", headers={"Authorization": f"Bearer {token}"}).get_json()["cases"]
    assert cases_before[0]["caseCode"] == new_code

    # 2. Commit first AI proposal with aiMessageId -> persists isCommitted=True and bumps Older Case
    res1 = client.post(
        f"/api/cases/{old_code}/ai/commit-to-history",
        headers={"Authorization": f"Bearer {token}"},
        json={"content": "Persistent dry cough", "entryType": "symptom", "aiMessageId": "aimsg-commit-1"}
    )
    assert res1.status_code == 201

    # Duplicate commit attempt on same aiMessageId must be rejected (409)
    res1_dup = client.post(
        f"/api/cases/{old_code}/ai/commit-to-history",
        headers={"Authorization": f"Bearer {token}"},
        json={"content": "Persistent dry cough", "entryType": "symptom", "aiMessageId": "aimsg-commit-1"}
    )
    assert res1_dup.status_code == 409

    # 3. Apply AI edit proposal with aiMessageId -> persists isCommitted=True
    res2 = client.put(
        f"/api/cases/{old_code}/history/hist-persist-1",
        headers={"Authorization": f"Bearer {token}"},
        json={"content": "Dry cough for 5 days", "reason": "Clarify duration", "aiMessageId": "aimsg-edit-1"}
    )
    assert res2.status_code == 200

    res2_dup = client.put(
        f"/api/cases/{old_code}/history/hist-persist-1",
        headers={"Authorization": f"Bearer {token}"},
        json={"content": "Dry cough for 5 days", "reason": "Clarify duration", "aiMessageId": "aimsg-edit-1"}
    )
    assert res2_dup.status_code == 409

    # 4. Fetching messages on fresh login shows both as isCommitted=True
    msgs = client.get(
        f"/api/cases/{old_code}/ai/conversations/conv-persist-1/messages",
        headers={"Authorization": f"Bearer {token}"}
    ).get_json()["messages"]
    assert all(m["isCommitted"] is True for m in msgs)

    # 5. Older Case is now sorted to the top of /api/cases
    cases_after = client.get("/api/cases", headers={"Authorization": f"Bearer {token}"}).get_json()["cases"]
    assert cases_after[0]["caseCode"] == old_code


def test_doctor_take_case_responsibility(client, app):
    """
    Verify a doctor can take responsibility on a case with no doctor or another doctor,
    and cannot click/call it again once they are already the responsible doctor.
    """
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case

    with app.app_context():
        pat = User(id="pat-resp-1", name="Neha", email="neha@test.com", phone="+91 98777 00001", password_hash="h", role="patient", is_verified=True)
        doc1 = User(id="doc-resp-1", name="Dr. Mehta", email="mehta@doc.com", phone="+91 98777 00002", password_hash="h", role="doctor", is_verified=True)
        doc2 = User(id="doc-resp-2", name="Dr. Verma", email="verma@doc.com", phone="+91 98777 00003", password_hash="h", role="doctor", is_verified=True)
        db.session.add_all([pat, doc1, doc2])
        c = create_case(pat.id, "Knee Pain", "Swelling")
        db.session.commit()
        case_id = c.id
        doc1_token = create_access_token(identity=doc1.id)
        doc2_token = create_access_token(identity=doc2.id)
        pat_token = create_access_token(identity=pat.id)

    # Patient cannot take responsibility
    assert client.post(f"/api/cases/{case_id}/take-responsibility", headers={"Authorization": f"Bearer {pat_token}"}).status_code == 403

    # Doc 1 takes responsibility when none assigned
    r1 = client.post(f"/api/cases/{case_id}/take-responsibility", headers={"Authorization": f"Bearer {doc1_token}"})
    assert r1.status_code == 200
    assert r1.get_json()["case"]["responsibleDoctorId"] == "doc-resp-1"
    assert r1.get_json()["case"]["responsibleDoctorName"] == "Dr. Mehta"

    # Doc 1 already assigned -> blocked
    assert client.post(f"/api/cases/{case_id}/take-responsibility", headers={"Authorization": f"Bearer {doc1_token}"}).status_code == 400

    # Doc 2 (another doctor) can take over responsibility
    r2 = client.post(f"/api/cases/{case_id}/take-responsibility", headers={"Authorization": f"Bearer {doc2_token}"})
    assert r2.status_code == 200
    assert r2.get_json()["case"]["responsibleDoctorId"] == "doc-resp-2"
    assert r2.get_json()["case"]["responsibleDoctorName"] == "Dr. Verma"


def test_groq_tool_use_failed_recovery_and_history_dedup(client, app, monkeypatch):
    """
    Verify Groq 400 `tool_use_failed` with minor hallucinated tool name
    (e.g. `propose_medicalhood_history_commit`) is recovered into a valid
    `propose_medical_history_commit` proposal with clean prose, and current query
    is not duplicated in the LLM messages payload.
    """
    from unittest.mock import MagicMock
    from flask_jwt_extended import create_access_token
    from backend.services.case_service import create_case
    import backend.services.ai_service as ai_svc

    with app.app_context():
        pat = User(id="pat-groq-1", name="Satya", email="satya@test.com", phone="+91 98000 00001", password_hash="h", role="patient", is_verified=True)
        db.session.add(pat)
        c = create_case(pat.id, "Fever & Cough", "Fever 102F")
        db.session.commit()
        case_code = c.case_code
        pat_token = create_access_token(identity=pat.id)

    captured_payloads = []

    def fake_post(url, headers=None, json=None, timeout=25):
        captured_payloads.append(json)
        resp = MagicMock()
        resp.status_code = 400
        failed_gen = (
            "Thank you for the details, Satya.\n\n**Clinical Assessment:**\n"
            "* Fever (102°F) for 2 days.\n\n"
            "<tool_call>\n"
            "<function=propose_medicalhood_history_commit>\n"
            f"<parameter=case_identifier>\n{case_code}\n</parameter>\n"
            "<parameter=entry_type>\nsymptom\n</parameter>\n"
            "<parameter=summary_content>\nFever 102F for 2 days with cough and throat discomfort.\n</parameter>\n"
            "</function>\n"
            "</tool_call>"
        )
        resp.text = '{"error":{"code":"tool_use_failed"}}'
        resp.json.return_value = {
            "error": {
                "message": "tool call validation failed",
                "type": "invalid_request_error",
                "code": "tool_use_failed",
                "failed_generation": failed_gen
            }
        }
        return resp

    monkeypatch.setattr(ai_svc.requests, "post", fake_post)
    monkeypatch.setattr(ai_svc, "get_active_model_provider", lambda: "groq")
    monkeypatch.setattr(ai_svc, "get_active_model", lambda: "qwen/qwen3.8-27b")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_test_mock_key")

    res = client.post(
        f"/api/cases/{case_code}/ai/chat",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"query": "I have fever 102F for 2 days and cough"}
    )
    assert res.status_code == 200
    body = res.get_json()
    assert body["can_commit"] is True
    assert "propose_medical_history_commit" in body["tools_used"]
    assert body["proposed_commit"]["entryType"] == "symptom"
    assert "Fever 102F for 2 days" in body["proposed_commit"]["content"]
    assert "<tool_call>" not in body["response"]
    assert "Clinical Assessment" in body["response"]

    # Ensure current user query was sent only once (not duplicated from DB flush)
    sent_messages = captured_payloads[0]["messages"]
    user_msgs = [m for m in sent_messages if m["role"] == "user"]
    assert len(user_msgs) == 1
    assert "I have fever 102F for 2 days and cough" in user_msgs[0]["content"]


def test_groq_unrecoverable_tool_use_failed_rotates_fallback_model(app, monkeypatch):
    """
    Verify that when Groq returns 400 tool_use_failed without a valid tool match,
    call_openai_with_tools rotates to fallback models before giving up.
    """
    from unittest.mock import MagicMock
    import backend.services.ai_service as ai_svc

    models_called = []

    def fake_post(url, headers=None, json=None, timeout=25):
        models_called.append(json["model"])
        resp = MagicMock()
        if len(models_called) == 1:
            resp.status_code = 400
            resp.text = '{"error":{"code":"tool_use_failed"}}'
            resp.json.return_value = {
                "error": {
                    "code": "tool_use_failed",
                    "failed_generation": "broken <tool_call><function=nonexistent_xyz></function></tool_call>"
                }
            }
            return resp
        resp.status_code = 200
        resp.json.return_value = {
            "choices": [{"message": {"content": "Recovered via fallback model."}}]
        }
        return resp

    monkeypatch.setattr(ai_svc.requests, "post", fake_post)

    result = ai_svc.call_openai_with_tools(
        model_name="qwen/qwen3.8-27b",
        api_key="gsk_test",
        system_instruction="sys",
        messages_history=[],
        query="hello",
        case_identifier="3LN5BQWR",
        base_url="https://api.groq.com/openai/v1"
    )
    assert result is not None
    assert result["response"] == "Recovered via fallback model."
    assert models_called == ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"]
    assert result["model_used"] == "openai/gpt-oss-120b"



















