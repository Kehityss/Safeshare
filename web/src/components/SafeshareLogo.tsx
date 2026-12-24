import React from 'react';

export function PicpoolLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Picpool logo"
      className="shrink-0 drop-shadow-[0_6px_14px_rgba(0,122,255,0.28)]"
    >
      <defs>
        <linearGradient id="ss-logo-grad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0A84FF" />
          <stop offset="100%" stopColor="#0055D4" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#ss-logo-grad)" />
      <path
        d="M18 23.5C18 21.015 20.015 19 22.5 19H28.2C29.4 19 30.54 19.52 31.32 20.43L33.1 22.5H41.5C43.985 22.5 46 24.515 46 27V40.5C46 42.985 43.985 45 41.5 45H22.5C20.015 45 18 42.985 18 40.5V23.5Z"
        fill="white"
        fillOpacity="0.22"
        stroke="white"
        strokeWidth="2.4"
      />
      <circle cx="32" cy="34" r="5.5" fill="white" />
      <circle cx="32" cy="34" r="2.2" fill="#0066D6" />
    </svg>
  );
}

export const SafeshareLogo = PicpoolLogo;
