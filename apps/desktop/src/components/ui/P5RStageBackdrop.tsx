export function P5RStageBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      <svg
        aria-hidden="true"
        className="h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="p5r-crimson-sheen" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e60012" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#e60012" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="p5r-corner-sheen" x1="1" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor="#e60012" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#e60012" stopOpacity="0" />
          </linearGradient>
          <pattern
            id="p5r-fine-dots"
            width="12"
            height="12"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-16)"
          >
            <circle cx="3" cy="3" r="1.1" fill="#e60012" fillOpacity="0.12" />
          </pattern>
        </defs>

        {/* Clean editorial diagonal crimson cut — top-left */}
        <polygon points="0,0 440,0 160,360 0,240" fill="url(#p5r-crimson-sheen)" />
        <polygon points="0,0 300,0 110,250 0,170" fill="url(#p5r-fine-dots)" />
        <line
          x1="0"
          y1="238"
          x2="442"
          y2="-2"
          stroke="#e60012"
          strokeOpacity="0.22"
          strokeWidth="1.5"
        />

        {/* Editorial diagonal stage slash — bottom-right */}
        <polygon points="1440,420 1440,900 860,900 1240,580" fill="url(#p5r-corner-sheen)" />
        <polygon points="1440,560 1440,900 1020,900 1300,660" fill="url(#p5r-fine-dots)" />
        <line
          x1="858"
          y1="900"
          x2="1442"
          y2="418"
          stroke="#e60012"
          strokeOpacity="0.24"
          strokeWidth="1.5"
        />
        <line
          x1="874"
          y1="900"
          x2="1442"
          y2="432"
          stroke="#f5c518"
          strokeOpacity="0.22"
          strokeWidth="1"
        />
      </svg>
    </div>
  );
}
