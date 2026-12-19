'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';

export interface LogoProps {
  className?: string;
  size?: 'nav' | 'footer';
}

export function Logo({ className = '', size = 'nav' }: LogoProps) {
  const heightClass =
    size === 'footer'
      ? 'h-8 sm:h-11 w-auto max-w-[168px] sm:max-w-none'
      : 'h-6 sm:h-8 md:h-9 w-auto max-w-[126px] sm:max-w-none';

  return (
    <Link
      href="/"
      className={`inline-flex items-center shrink-0 group select-none transition-transform duration-200 active:scale-95 ${className}`}
      aria-label="DamsX: Find a Licensed lab — Book your Tests, Get results online."
    >
      {/* Light theme logo (deep navy "dams" + lilac-violet infinity loop on transparent background) */}
      <Image
        src="/images/logo-damsx-light.png"
        alt="DamsX"
        width={849}
        height={233}
        className={`${heightClass} object-contain transition-transform duration-200 group-hover:scale-[1.02] dark:hidden`}
        priority
      />
      {/* Dark theme logo (crisp white "dams" + bright lilac-violet infinity loop on transparent background) */}
      <Image
        src="/images/logo-damsx-dark.png"
        alt="DamsX"
        width={849}
        height={233}
        className={`${heightClass} object-contain transition-transform duration-200 group-hover:scale-[1.02] hidden dark:block`}
        priority
      />
    </Link>
  );
}
