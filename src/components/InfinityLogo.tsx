interface InfinityLogoProps {
  className?: string;
}

export function InfinityLogo({ className = 'h-9 w-9' }: InfinityLogoProps) {
  return (
    <svg
      viewBox="0 0 1024 1024"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="nx-logo-glow" cx="50%" cy="50%" r="48%">
          <stop offset="0%" stopColor="#1E293B" stopOpacity="0.72" />
          <stop offset="55%" stopColor="#131B29" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#0D1117" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="nx-logo-grad" x1="184" y1="382" x2="840" y2="642" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="52%" stopColor="#5B9DF9" />
          <stop offset="100%" stopColor="#818CF8" />
        </linearGradient>
        <linearGradient id="nx-logo-play" x1="664" y1="468" x2="748" y2="556" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#BAE6FD" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="1024" height="1024" rx="224" ry="224" fill="#0D1117" />
      <rect x="0" y="0" width="1024" height="1024" rx="224" ry="224" fill="url(#nx-logo-glow)" />
      <path
        d="M 326 382 C 254 382 200 439 200 512 C 200 585 254 642 326 642 C 402 642 462 568 512 512 C 562 456 622 382 698 382 C 770 382 824 439 824 512 C 824 585 770 642 698 642 C 622 642 562 568 512 512 C 462 456 402 382 326 382 Z"
        stroke="url(#nx-logo-grad)"
        strokeWidth="62"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 672 470 Q 672 460 681 465 L 744 504 Q 752 512 744 520 L 681 559 Q 672 564 672 554 Z"
        fill="url(#nx-logo-play)"
      />
    </svg>
  );
}
