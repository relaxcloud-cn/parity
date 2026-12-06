import { useId } from "react";

interface BrandLogoProps {
  className?: string;
}

export function BrandLogo({ className = "h-7 w-7" }: BrandLogoProps) {
  const uid = useId();
  const sqId = `${uid}-sq`;
  const bgId = `${uid}-bg`;
  const glowId = `${uid}-glow`;
  const ringLId = `${uid}-ring-l`;
  const ringRId = `${uid}-ring-r`;

  return (
    <svg viewBox="0 0 128 128" fill="none" className={className} role="img" aria-label="Parity">
      <defs>
        <clipPath id={sqId}>
          <rect x="4" y="4" width="120" height="120" rx="28" />
        </clipPath>
        <linearGradient id={bgId} x1="16" y1="4" x2="112" y2="124" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0b241d" />
          <stop offset="100%" stopColor="#040d0a" />
        </linearGradient>
        <radialGradient
          id={glowId}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(64 64) scale(58)"
        >
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={ringLId} x1="26" y1="40" x2="74" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34d399" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
        <linearGradient
          id={ringRId}
          x1="54"
          y1="40"
          x2="102"
          y2="88"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#a7f3d0" />
        </linearGradient>
      </defs>

      <g clipPath={`url(#${sqId})`}>
        <rect x="4" y="4" width="120" height="120" fill={`url(#${bgId})`} />
        <rect x="4" y="4" width="120" height="120" fill={`url(#${glowId})`} />
      </g>
      <rect
        x="4.75"
        y="4.75"
        width="118.5"
        height="118.5"
        rx="27.25"
        stroke="#34d399"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />

      <circle cx="50" cy="64" r="24" stroke={`url(#${ringLId})`} strokeWidth="11" />
      <circle
        cx="78"
        cy="64"
        r="24"
        stroke={`url(#${ringRId})`}
        strokeWidth="11"
        strokeOpacity="0.94"
      />
      <path d="M64 46.5L71.5 64L64 81.5L56.5 64L64 46.5Z" fill="#34d399" />
      <path d="M64 52L68.5 64L64 76L59.5 64L64 52Z" fill="#ffffff" />
    </svg>
  );
}
