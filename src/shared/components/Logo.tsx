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
      ? 'h-10 sm:h-12 w-auto'
      : 'h-7 sm:h-9 md:h-10 w-auto';

  return (
    <Link
      href="/"
      className={`inline-flex items-center group select-none transition-transform duration-200 active:scale-95 ${className}`}
      aria-label="DamsX Health Technology"
    >
      {/* Light theme logo (dark ink + violet X on transparent background) */}
      <Image
        src="/images/logo-damsx-light.png"
        alt="DamsX Health Technology"
        width={686}
        height={225}
        className={`${heightClass} object-contain transition-transform duration-200 group-hover:scale-[1.02] dark:hidden`}
        priority
      />
      {/* Dark theme logo (white text + violet X on transparent background) */}
      <Image
        src="/images/logo-damsx-dark.png"
        alt="DamsX Health Technology"
        width={686}
        height={225}
        className={`${heightClass} object-contain transition-transform duration-200 group-hover:scale-[1.02] hidden dark:block`}
        priority
      />
    </Link>
  );
}
