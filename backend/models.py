import json
from datetime import datetime, timezone
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()

def utcnow():
    return datetime.now(timezone.utc)

class User(db.Model):
    __tablename__ = 'users'
    __table_args__ = (
        db.UniqueConstraint('email', 'role', name='uq_user_email_role'),
    )

    id = db.Column(db.String(36), primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    # Normalized lowercase email address indexed and uniquely constrained per (email, role/section)
    email = db.Column(db.String(120), unique=False, nullable=False, index=True)
    role = db.Column(db.String(20), nullable=False, index=True) # 'patient', 'doctor', 'hospital', 'admin'
    phone = db.Column(db.String(20), nullable=True, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    is_verified = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    # Associated Profiles
    patient_profile = db.relationship('PatientProfile', backref='user', uselist=False, cascade='all, delete-orphan')
    doctor_profile = db.relationship('DoctorProfile', backref='user', uselist=False, cascade='all, delete-orphan')
    hospital_profile = db.relationship('HospitalProfile', backref='user', uselist=False, cascade='all, delete-orphan')
    application_reviews = db.relationship('ApplicationReview', backref='applicant', lazy=True, cascade='all, delete-orphan')

    @classmethod
    def find_by_email_and_role(cls, email: str, role: str):
        if not email or not role:
            return None
        norm_email = email.strip().lower()
        norm_role = role.strip().lower()
        return cls.query.filter(
            (cls.email == norm_email) & (cls.role == norm_role)
        ).first()

    @property
    def account_key(self):
        return f"{self.email}_{self.role}"

class PatientProfile(db.Model):
    __tablename__ = 'patient_profiles'

    id = db.Column(db.String(36), primary_key=True)
    user_id = db.Column(db.String(36), db.ForeignKey('users.id'), unique=True, nullable=False)
    dob = db.Column(db.String(20), nullable=True) # ISO formatted date YYYY-MM-DD
    blood_group = db.Column(db.String(10), nullable=True)
    allergies = db.Column(db.JSON, default=list) # Native JSON field
    ongoing_conditions = db.Column(db.JSON, default=list) # Native JSON field
    vitals = db.Column(db.JSON, default=dict) # E.g. {"bloodPressure": "120/80", "height": "172", "weight": "68"}

class DoctorProfile(db.Model):
    __tablename__ = 'doctor_profiles'

    id = db.Column(db.String(36), primary_key=True)
    user_id = db.Column(db.String(36), db.ForeignKey('users.id'), unique=True, nullable=False)
    specialization = db.Column(db.String(120), nullable=False)
    license_number = db.Column(db.String(80), nullable=False, unique=True, index=True)
    hospital_name = db.Column(db.String(150), nullable=True)
    hospital_id = db.Column(db.String(36), nullable=True)
    verification_status = db.Column(db.String(20), default='pending', nullable=False) # 'pending', 'approved', 'rejected'
    experience_years = db.Column(db.Integer, default=0, nullable=False)

class HospitalProfile(db.Model):
    __tablename__ = 'hospital_profiles'

    id = db.Column(db.String(36), primary_key=True)
    user_id = db.Column(db.String(36), db.ForeignKey('users.id'), unique=True, nullable=False)
    hospital_name = db.Column(db.String(150), nullable=False)
    registration_number = db.Column(db.String(80), nullable=False, unique=True, index=True)
    address = db.Column(db.Text, nullable=False)
    org_type = db.Column(db.String(60), nullable=False)
    contact_person = db.Column(db.String(120), nullable=False)
    verification_status = db.Column(db.String(20), default='pending', nullable=False) # 'pending', 'approved', 'rejected'

class Case(db.Model):
    __tablename__ = 'cases'

    id = db.Column(db.String(36), primary_key=True)
    # Requirement C: 8-character uppercase alphanumeric case ID
    case_code = db.Column(db.String(8), unique=True, nullable=False, index=True)
    title = db.Column(db.String(200), nullable=False)
    patient_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    responsible_doctor_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=True)

    # Relationships
    patient = db.relationship('User', foreign_keys=[patient_id], backref=db.backref('patient_cases', lazy='dynamic'))
    doctor = db.relationship('User', foreign_keys=[responsible_doctor_id], backref=db.backref('doctor_cases', lazy='dynamic'))

    # Independent dual states per Requirement C:
    # 1. Verification state: VERIFIED, UNVERIFIED, TEMPORARY
    verification_status = db.Column(db.String(20), default='UNVERIFIED', nullable=False)
    # 2. Lifecycle state: OPEN, CLOSED
    lifecycle_status = db.Column(db.String(20), default='OPEN', nullable=False)

    # Requirement H: Hidden case flag
    is_hidden = db.Column(db.Boolean, default=False, nullable=False, index=True)

    chief_complaint = db.Column(db.Text, nullable=True)
    summary = db.Column(db.Text, nullable=True)
    tags = db.Column(db.JSON, default=list) # Native JSON field

    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime, default=utcnow, onupdate=utcnow, nullable=False)
    expires_at = db.Column(db.DateTime, nullable=True) # For temporary cases

    # Deliberate non-destructive retention: Entries belong to case
    entries = db.relationship('MedicalHistoryEntry', backref='case', lazy='dynamic')

class MedicalHistoryEntry(db.Model):
    __tablename__ = 'medical_history'

    id = db.Column(db.String(36), primary_key=True)
    case_id = db.Column(db.String(36), db.ForeignKey('cases.id'), nullable=False, index=True)
    author_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    author_role = db.Column(db.String(20), nullable=False) # 'patient', 'doctor', 'ai', 'diagnostic', 'hospital'
    author_name = db.Column(db.String(120), nullable=False)
    content = db.Column(db.Text, nullable=False)
    entry_type = db.Column(db.String(40), default='note', nullable=False) # 'symptom', 'doctor_note', 'diagnosis', 'prescription', etc.

    # Requirement D: Separate creation timestamp and last-update timestamp
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    is_edited = db.Column(db.Boolean, default=False, nullable=False)
    is_ai_generated = db.Column(db.Boolean, default=False, nullable=False)
    is_archived = db.Column(db.Boolean, default=False, nullable=False) # Non-destructive archival policy

    # Relationships
    attachments = db.relationship('Attachment', backref='entry', lazy='dynamic', cascade='all, delete-orphan')
    edit_history = db.relationship('EditAudit', backref='entry', lazy='dynamic', cascade='all, delete-orphan')

class Attachment(db.Model):
    __tablename__ = 'attachments'

    id = db.Column(db.String(36), primary_key=True)
    entry_id = db.Column(db.String(36), db.ForeignKey('medical_history.id'), nullable=True, index=True)
    name = db.Column(db.String(255), nullable=False)
    file_type = db.Column(db.String(120), nullable=False)
    url = db.Column(db.String(500), nullable=False)
    size_bytes = db.Column(db.Integer, default=0, nullable=False)
    uploaded_by = db.Column(db.String(120), nullable=False)
    uploaded_at = db.Column(db.DateTime, default=utcnow, nullable=False)

class EditAudit(db.Model):
    __tablename__ = 'edit_audits'

    id = db.Column(db.String(36), primary_key=True)
    entry_id = db.Column(db.String(36), db.ForeignKey('medical_history.id'), nullable=False, index=True)
    edited_by_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False)
    edited_by_name = db.Column(db.String(120), nullable=False)
    previous_content = db.Column(db.Text, nullable=False)
    reason = db.Column(db.String(255), nullable=True)
    edited_at = db.Column(db.DateTime, default=utcnow, nullable=False)

class CaseAccessPermission(db.Model):
    __tablename__ = 'case_access_permissions'

    id = db.Column(db.String(36), primary_key=True)
    # case_id is nullable when access_scope is 'patient' (Option B: full eligible cases access)
    case_id = db.Column(db.String(36), db.ForeignKey('cases.id'), nullable=True, index=True)
    user_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True) # Doctor or Hospital
    granted_by_patient_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    
    # Scope: 'case' (Option A: single case only) or 'patient' (Option B: all eligible cases)
    access_scope = db.Column(db.String(20), default='case', nullable=False)
    session_token = db.Column(db.String(64), unique=True, nullable=True, index=True)
    
    # Must remain NULL until OTP verification actually succeeds
    otp_verified_at = db.Column(db.DateTime, nullable=True, default=None)
    expires_at = db.Column(db.DateTime, nullable=True)
    is_active = db.Column(db.Boolean, default=True, nullable=False)

class AIConversation(db.Model):
    __tablename__ = 'ai_conversations'

    id = db.Column(db.String(36), primary_key=True)
    case_id = db.Column(db.String(36), db.ForeignKey('cases.id'), nullable=False, index=True)
    user_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    title = db.Column(db.String(200), nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    updated_at = db.Column(db.DateTime, default=utcnow, onupdate=utcnow, nullable=False)

    messages = db.relationship('AIMessage', backref='conversation', lazy='dynamic', cascade='all, delete-orphan')

class AIMessage(db.Model):
    __tablename__ = 'ai_messages'

    id = db.Column(db.String(36), primary_key=True)
    conversation_id = db.Column(db.String(36), db.ForeignKey('ai_conversations.id'), nullable=False, index=True)
    role = db.Column(db.String(20), nullable=False) # 'user' or 'ai'
    content = db.Column(db.Text, nullable=False)
    is_committed = db.Column(db.Boolean, default=False, nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)

class OTPVerification(db.Model):
    __tablename__ = 'otp_verifications'

    id = db.Column(db.String(36), primary_key=True)
    target = db.Column(db.String(120), nullable=False, index=True) # phone or email
    purpose = db.Column(db.String(100), nullable=False) # 'signup', 'case_access', 'password_reset', scoped access tokens
    otp_hash = db.Column(db.String(255), nullable=False)
    expires_at = db.Column(db.DateTime, nullable=False)
    is_used = db.Column(db.Boolean, default=False, nullable=False)
    attempts = db.Column(db.Integer, default=0, nullable=False)
    created_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    # Must remain NULL until OTP verification actually succeeds
    verified_at = db.Column(db.DateTime, nullable=True, default=None)

class ApplicationReview(db.Model):
    __tablename__ = 'application_reviews'

    id = db.Column(db.String(36), primary_key=True)
    application_number = db.Column(db.String(50), unique=True, nullable=False, index=True)
    applicant_type = db.Column(db.String(20), nullable=False) # 'doctor', 'hospital'
    applicant_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    status = db.Column(db.String(20), default='pending', nullable=False) # 'pending', 'approved', 'rejected'
    notes = db.Column(db.Text, nullable=True)
    reviewed_by = db.Column(db.String(120), nullable=True)
    submitted_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    reviewed_at = db.Column(db.DateTime, nullable=True)

class AuditLog(db.Model):
    __tablename__ = 'audit_logs'

    id = db.Column(db.String(36), primary_key=True)
    actor_id = db.Column(db.String(36), nullable=True, index=True)
    actor_role = db.Column(db.String(20), nullable=True)
    action = db.Column(db.String(100), nullable=False, index=True)
    resource_type = db.Column(db.String(50), nullable=False)
    resource_id = db.Column(db.String(100), nullable=True, index=True)
    ip_address = db.Column(db.String(45), nullable=True)
    status = db.Column(db.String(20), default='SUCCESS', nullable=False)
    details = db.Column(db.Text, nullable=True) # JSON or descriptive metadata (never raw secrets)
    timestamp = db.Column(db.DateTime, default=utcnow, nullable=False)

class DoctorHospitalAffiliation(db.Model):
    __tablename__ = 'doctor_hospital_affiliations'

    id = db.Column(db.String(36), primary_key=True)
    doctor_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    hospital_id = db.Column(db.String(36), db.ForeignKey('users.id'), nullable=False, index=True)
    # Status: 'pending', 'active', 'rejected', 'removed'
    status = db.Column(db.String(20), default='pending', nullable=False, index=True)
    requested_at = db.Column(db.DateTime, default=utcnow, nullable=False)
    responded_at = db.Column(db.DateTime, nullable=True)
    start_date = db.Column(db.DateTime, nullable=True)
    end_date = db.Column(db.DateTime, nullable=True)
    notes = db.Column(db.Text, nullable=True)

    # Relationships
    doctor = db.relationship('User', foreign_keys=[doctor_id], backref=db.backref('affiliations_as_doctor', lazy='dynamic'))
    hospital = db.relationship('User', foreign_keys=[hospital_id], backref=db.backref('affiliations_as_hospital', lazy='dynamic'))

