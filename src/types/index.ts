// Domain Types and Entities for CarePluse (SIH 2026 Problem Statement 26047)

export type Role = 'patient' | 'doctor' | 'hospital' | 'admin';

// Requirement C: Dual independent state dimensions
export type VerificationStatus = 'VERIFIED' | 'UNVERIFIED' | 'TEMPORARY';
export type LifecycleStatus = 'OPEN' | 'CLOSED';

// Doctor Dashboard Access Control Scopes
export type DoctorAccessScope = 'case' | 'patient';

export interface DoctorAccessSession {
  sessionToken: string;
  scope: DoctorAccessScope;
  patientId: string;
  patientName?: string;
  patientEmail?: string;
  patientMobile?: string;
  caseId?: string;
  caseCode?: string;
  expiresAt: string;
  patientProfile?: any;
}

export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: Role;
  isVerified: boolean;
  avatarUrl?: string;
  specialization?: string;
  licenseNumber?: string;
  hospitalAffiliation?: string;
  createdAt: string;
}

export interface Attachment {
  id: string;
  name: string;
  fileType: string;
  url: string;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
}

export interface EditAudit {
  id: string;
  editedByName: string;
  previousContent: string;
  reason?: string;
  editedAt: string;
}

// Requirement D: Central Medical History ("Medi History") Entry
export interface Message {
  id: string;
  caseId: string;
  caseCode?: string;
  authorId: string;
  authorRole: 'patient' | 'doctor' | 'hospital' | 'ai' | 'diagnostic' | 'admin';
  authorName: string;
  content: string;
  entryType: 'symptom' | 'doctor_note' | 'diagnosis' | 'prescription' | 'treatment' | 'medicine' | 'hospital_update' | 'note';
  // Requirement D: Creation time and last-update time stored separately
  createdAt: string; // Original entry timestamp
  updatedAt: string; // Last update timestamp (displayed prominently above entry)
  isEdited?: boolean;
  isAiGenerated?: boolean;
  attachments?: Attachment[];
  editAudits?: EditAudit[];
}

// Requirement C: 8-character uppercase alphanumeric Case ID
export interface Case {
  id: string;
  caseCode: string; // 8-character alphanumeric e.g. MC7X9K2P
  title: string;
  patientId: string;
  patientName: string;
  patientMobile?: string;
  patientEmail?: string;
  responsibleDoctorId?: string;
  responsibleDoctorName?: string;
  responsibleDoctorEmail?: string;
  hospitalName?: string;
  hospitalEmail?: string;
  verificationStatus: VerificationStatus; // Independent state 1
  lifecycleStatus: LifecycleStatus;       // Independent state 2
  isHidden: boolean;                     // Requirement H: Hidden cases
  chiefComplaint?: string;
  summary?: string;
  tags?: string[];
  vitals?: {
    bloodPressure?: string;
    pulseRate?: string;
    temperature?: string;
    bloodGroup?: string;
    allergies?: string[];
  };
  createdAt: string;
  updatedAt: string;
  expiresAt?: string; // For temporary cases
}

export interface AIMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  canCommit?: boolean;
  isCommitted?: boolean;
  proposedCommit?: {
    action?: 'create' | 'edit';
    entryId?: string;
    previousContent?: string;
    reason?: string;
    content: string;
    entryType?: string;
  } | null;
  toolsUsed?: string[];
  modelUsed?: string;
}

// Requirement F: Separate temporary AI conversations (max 5 retained)
export interface AIConversation {
  id: string;
  caseId: string;
  userId: string;
  title: string;
  messages: AIMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationReview {
  id: string;
  userId: string;
  applicantName: string;
  role: 'doctor' | 'hospital';
  email: string;
  phone: string;
  licenseOrRegNumber: string;
  organizationName: string;
  specializationOrType: string;
  documents: { name: string; url: string }[];
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  remarks?: string;
}

export type AffiliationStatus = 'pending' | 'active' | 'rejected' | 'removed';

export interface HospitalItem {
  id: string;
  name: string;
  hospitalName: string;
  orgType: string;
  address: string;
  registrationNumber: string;
  contactPerson?: string;
  phone?: string;
  email: string;
}

export interface DoctorAffiliationItem {
  id: string;
  hospitalId: string;
  hospitalName: string;
  orgType: string;
  address: string;
  registrationNumber: string;
  contactPerson?: string;
  phone?: string;
  email: string;
  status: AffiliationStatus;
  requestedAt: string;
  respondedAt?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string;
}

export interface HospitalAssociatedDoctor {
  id: string;
  doctorId: string;
  doctorName: string;
  email: string;
  phone: string;
  specialization: string;
  licenseNumber: string;
  experienceYears: number;
  status: AffiliationStatus;
  requestedAt: string;
  respondedAt?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string;
}

