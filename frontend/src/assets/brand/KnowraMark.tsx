// Custom geometric SVG monogram representing indexed document verification
import React from 'react';

interface KnowraMarkProps {
  size?: number;
  className?: string;
  title?: string;
}

// Geometric interlocking citation bracket and document ledger monogram
// returns: React.JSX.Element
export const KnowraMark: React.FC<KnowraMarkProps> = ({
  size = 20,
  className = '',
  title,
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M8.25 7.25V16.75"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M15.75 7.25L10.25 12L15.75 16.75"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16.5" cy="12" r="1.25" fill="currentColor" />
    </svg>
  );
};
