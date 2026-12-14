import { LabSubRole } from './types';

export type LabPermission =
  | 'lab:overview.read'
  | 'lab:bookings.read'
  | 'lab:bookings.manage'
  | 'lab:samples.read'
  | 'lab:samples.collect'
  | 'lab:samples.process'
  | 'lab:samples.validate'
  | 'lab:catalog.read'
  | 'lab:catalog.manage'
  | 'lab:results.read'
  | 'lab:results.enter'
  | 'lab:results.validate'
  | 'lab:results.release'
  | 'lab:inventory.read'
  | 'lab:inventory.manage'
  | 'lab:finance.read'
  | 'lab:finance.manage'
  | 'lab:finance.refund'
  | 'lab:staff.read'
  | 'lab:staff.manage'
  | 'lab:settings.read'
  | 'lab:settings.manage'
  | 'lab:audit.read'
  | 'lab:ai.use';

export interface RoleDefinition {
  role: LabSubRole;
  label: string;
  description: string;
  permissions: LabPermission[];
}

export const LAB_ROLE_MATRIX: Record<LabSubRole, RoleDefinition> = {
  lab_owner: {
    role: 'lab_owner',
    label: 'Laboratory Owner',
    description: 'Full facility governance, staff management, billing, settings, compliance, and audit visibility.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:bookings.manage',
      'lab:samples.read',
      'lab:samples.collect',
      'lab:samples.process',
      'lab:samples.validate',
      'lab:catalog.read',
      'lab:catalog.manage',
      'lab:results.read',
      'lab:results.enter',
      'lab:results.validate',
      'lab:results.release',
      'lab:inventory.read',
      'lab:inventory.manage',
      'lab:finance.read',
      'lab:finance.manage',
      'lab:finance.refund',
      'lab:staff.read',
      'lab:staff.manage',
      'lab:settings.read',
      'lab:settings.manage',
      'lab:audit.read',
      'lab:ai.use'
    ]
  },
  lab_admin: {
    role: 'lab_admin',
    label: 'Laboratory Administrator',
    description: 'Manages facility staff, departments, catalog pricing, operational workflows, and compliance documents.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:bookings.manage',
      'lab:samples.read',
      'lab:catalog.read',
      'lab:catalog.manage',
      'lab:results.read',
      'lab:inventory.read',
      'lab:inventory.manage',
      'lab:finance.read',
      'lab:finance.manage',
      'lab:staff.read',
      'lab:staff.manage',
      'lab:settings.read',
      'lab:settings.manage',
      'lab:audit.read',
      'lab:ai.use'
    ]
  },
  lab_manager: {
    role: 'lab_manager',
    label: 'Laboratory Manager',
    description: 'Coordinates daily operations, departmental bookings, specimen turnaround, inventory, and quality sign-off.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:bookings.manage',
      'lab:samples.read',
      'lab:samples.collect',
      'lab:samples.process',
      'lab:samples.validate',
      'lab:catalog.read',
      'lab:catalog.manage',
      'lab:results.read',
      'lab:results.validate',
      'lab:results.release',
      'lab:inventory.read',
      'lab:inventory.manage',
      'lab:finance.read',
      'lab:staff.read',
      'lab:settings.read',
      'lab:audit.read',
      'lab:ai.use'
    ]
  },
  scientist: {
    role: 'scientist',
    label: 'Medical Laboratory Scientist',
    description: 'Processes samples, enters test measurements, and checks reagents; separate QA/Approver validates release.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:samples.read',
      'lab:samples.process',
      'lab:catalog.read',
      'lab:results.read',
      'lab:results.enter',
      'lab:inventory.read',
      'lab:ai.use'
    ]
  },
  phlebotomist: {
    role: 'phlebotomist',
    label: 'Phlebotomist',
    description: 'Handles home sample collection dispatch, specimen barcoding, and sample handover to lab reception.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:samples.read',
      'lab:samples.collect',
      'lab:catalog.read'
    ]
  },
  receptionist: {
    role: 'receptionist',
    label: 'Receptionist',
    description: 'Manages patient check-ins, walk-in bookings, appointment schedules, and reception payment intake.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:bookings.manage',
      'lab:samples.read',
      'lab:catalog.read',
      'lab:finance.read'
    ]
  },
  finance_officer: {
    role: 'finance_officer',
    label: 'Finance Officer',
    description: 'Tracks booking payments, reconciles Paystack & cash/POS records, and processes refunds without clinical access.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:finance.read',
      'lab:finance.manage',
      'lab:finance.refund',
      'lab:inventory.read',
      'lab:audit.read',
      'lab:ai.use'
    ]
  },
  qa_officer: {
    role: 'qa_officer',
    label: 'Quality Assurance Officer',
    description: 'Reviews critical flags, validates entered test results, audits exceptions, and authorizes report release.',
    permissions: [
      'lab:overview.read',
      'lab:bookings.read',
      'lab:samples.read',
      'lab:samples.validate',
      'lab:catalog.read',
      'lab:results.read',
      'lab:results.validate',
      'lab:results.release',
      'lab:inventory.read',
      'lab:audit.read',
      'lab:ai.use'
    ]
  },
  approver: {
    role: 'approver',
    label: 'Clinical Approver',
    description: 'Authorised signatory validating and releasing finalized diagnostic reports.',
    permissions: [
      'lab:overview.read',
      'lab:samples.read',
      'lab:samples.validate',
      'lab:catalog.read',
      'lab:results.read',
      'lab:results.validate',
      'lab:results.release',
      'lab:audit.read',
      'lab:ai.use'
    ]
  }
};

export const ASSIGNABLE_LAB_ROLES: RoleDefinition[] = [
  LAB_ROLE_MATRIX.lab_owner,
  LAB_ROLE_MATRIX.lab_admin,
  LAB_ROLE_MATRIX.lab_manager,
  LAB_ROLE_MATRIX.scientist,
  LAB_ROLE_MATRIX.phlebotomist,
  LAB_ROLE_MATRIX.receptionist,
  LAB_ROLE_MATRIX.finance_officer,
  LAB_ROLE_MATRIX.qa_officer
];

export interface RolePermissionOverrides {
  canValidateResults?: boolean;
  canReleaseResults?: boolean;
}

export function getPermissionsForRole(
  subRole: LabSubRole,
  overrides?: RolePermissionOverrides
): LabPermission[] {
  const base = LAB_ROLE_MATRIX[subRole]?.permissions || [];
  const set = new Set<LabPermission>(base);
  if (overrides?.canValidateResults) {
    set.add('lab:results.validate');
    set.add('lab:samples.validate');
  }
  if (overrides?.canReleaseResults) {
    set.add('lab:results.release');
  }
  return Array.from(set);
}

export function hasLabPermission(
  subRole: LabSubRole,
  permission: LabPermission,
  overrides?: RolePermissionOverrides
): boolean {
  return getPermissionsForRole(subRole, overrides).includes(permission);
}
