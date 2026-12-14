'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function LegacyLabDashboardRedirect({ params }: { params: { slug: string } }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/lab/${params.slug}/overview`);
  }, [params.slug, router]);

  return (
    <div className="p-8 text-xs font-mono text-[var(--text-muted)]">
      Opening LabOS Overview...
    </div>
  );
}
