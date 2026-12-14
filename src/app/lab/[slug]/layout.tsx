import React from 'react';
import { LabOSShell } from '../../../shared/components/LabOSShell';

export default function LabTenantLayout({
  children,
  params
}: {
  children: React.ReactNode;
  params: { slug: string };
}) {
  return <LabOSShell slug={params.slug}>{children}</LabOSShell>;
}
