interface WindArrowProps {
  deg: number | null | undefined;
  className?: string;
}

/**
 * Meteorological wind flow arrow: `deg` is the direction the wind blows FROM
 * (0° = from North), so the arrow rotates `deg + 180` to point where the wind flows.
 */
export function WindArrow({ deg, className = 'h-3.5 w-3.5' }: WindArrowProps) {
  if (deg === null || deg === undefined || Number.isNaN(deg)) return null;
  const rotation = (deg + 180) % 360;

  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`inline-block shrink-0 ${className}`}
      style={{ transform: `rotate(${rotation}deg)` }}
    >
      <path
        d="M8 2.25L12.25 12.75L8 10.25L3.75 12.75L8 2.25Z"
        fill="currentColor"
      />
    </svg>
  );
}
