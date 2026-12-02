// Radix Progress bar wrapper using CSS variable transform without layout jitter
import React from 'react';
import * as RadixProgress from '@radix-ui/react-progress';

export interface ProgressProps extends RadixProgress.ProgressProps {
  value?: number;
  indicatorClassName?: string;
}

// Accessible linear progress bar driven by a CSS variable offset
// returns: React.JSX.Element
export const Progress = React.forwardRef<HTMLDivElement, ProgressProps>(
  ({ value = 0, className = '', indicatorClassName = '', ...props }, ref) => {
    const clamped = Math.max(0, Math.min(100, value));
    const cssVars = {
      '--progress-offset': `-${100 - clamped}%`,
    } as React.CSSProperties;

    return (
      <RadixProgress.Root
        ref={ref}
        value={clamped}
        className={[
          'relative h-2 w-full overflow-hidden rounded-full bg-surface-sunken border border-border',
          className,
        ].join(' ')}
        {...props}
      >
        <RadixProgress.Indicator
          style={cssVars}
          className={[
            'progress-fill h-full w-full bg-accent',
            indicatorClassName,
          ].join(' ')}
        />
      </RadixProgress.Root>
    );
  }
);

Progress.displayName = 'Progress';
