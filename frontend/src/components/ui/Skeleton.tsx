// Static tonal skeleton loader respecting prefers-reduced-motion rules
import React from 'react';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {}

// Placeholder skeleton block matching surface-sunken contrast without shimmer loops
// returns: React.JSX.Element
export const Skeleton: React.FC<SkeletonProps> = ({ className = '', ...props }) => {
  return (
    <div
      aria-hidden="true"
      className={['rounded-md bg-surface-sunken border border-border/60', className].join(' ')}
      {...props}
    />
  );
};
