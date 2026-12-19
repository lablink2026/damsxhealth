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
      ? 'h-8 sm:h-11 w-auto max-w-[160px] sm:max-w-none'
      : 'h-6 sm:h-8 md:h-9 w-auto max-w-[112px] sm:max-w-none';

  return (
    <Link
      href="/"
      className={`inline-flex items-center shrink-0 group select-none transition-transform duration-200 active:scale-95 ${className}`}
      aria-label="DamsX — Find a licensed lab. Book your tests."
    >
      {/* Light theme logo (charcoal "dams" + gradient violet X on transparent background) */}
      <Image
        src="/images/logo-damsx-light.png"
        alt="damsX"
        width={636}
        height={168}
        className={`${heightClass} object-contain transition-transform duration-200 group-hover:scale-[1.02] dark:hidden`}
        priority
      />
      {/* Dark theme logo (crisp white "dams" + gradient violet X on transparent background) */}
      <Image
        src="/images/logo-damsx-dark.png"
        alt="damsX"
        width={636}
        height={168}
        className={`${heightClass} object-contain transition-transform duration-200 group-hover:scale-[1.02] hidden dark:block`}
        priority
      />
    </Link>
  );
}
