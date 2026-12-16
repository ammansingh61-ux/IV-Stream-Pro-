interface InfinityLogoProps {
  className?: string;
}

export function InfinityLogo({ className = 'h-7 w-7' }: InfinityLogoProps) {
  return (
    <svg
      viewBox="0 0 48 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="iv-infinity-grad" x1="2" y1="14" x2="46" y2="14" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="50%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#F43F5E" />
        </linearGradient>
      </defs>
      <path
        d="M13.5 6C8.80558 6 5 9.58172 5 14C5 18.4183 8.80558 22 13.5 22C18.5 22 21.5 17.2 24 14C26.5 10.8 29.5 6 34.5 6C39.1944 6 43 9.58172 43 14C43 18.4183 39.1944 22 34.5 22C29.5 22 26.5 17.2 24 14C21.5 10.8 18.5 6 13.5 6Z"
        stroke="url(#iv-infinity-grad)"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
