export type UserRole = 'patient' | 'lab_admin' | 'lab_staff' | 'platform_admin';

export type LabSubRole =
  | 'lab_owner'
  | 'lab_admin'
  | 'lab_manager'
  | 'scientist'
  | 'phlebotomist'
  | 'receptionist'
  | 'finance_officer'
  | 'qa_officer'
  | 'approver';

export interface LabMembershipSummary {
  labId: string;
  labSlug: string;
  labName: string;
  subRole: LabSubRole;
  licenseNumber?: string | null;
  verificationStatus: string;
}

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: UserRole;
  labId?: string | null;
  subRole?: LabSubRole | null;
  licenseNumber?: string | null;
  patientId?: string | null;
  memberships?: LabMembershipSummary[];
}

export interface SessionTokenPayload {
  sessionId?: string;
  userId: string;
  role: UserRole;
  labId?: string | null;
  subRole?: LabSubRole | null;
  iat: number;
  exp: number;
}
