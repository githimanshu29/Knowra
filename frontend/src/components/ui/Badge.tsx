// Semantic status badge and tag chip component
import React from 'react';

export type BadgeVariant = 'neutral' | 'accent' | 'grounded' | 'caution' | 'blocked';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const variantClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-surface-sunken text-fg-muted border-border',
  accent: 'bg-accent-subtle text-accent border-accent/30',
  grounded: 'bg-grounded-bg text-grounded border-grounded/35',
  caution: 'bg-caution-bg text-caution border-caution/35',
  blocked: 'bg-blocked-bg text-blocked border-blocked/35',
};

// Compact pill tag reserved strictly for statuses, labels, and extension chips
// returns: React.JSX.Element
export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  className = '',
  children,
  ...props
}) => {
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums whitespace-nowrap',
        variantClasses[variant],
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </span>
  );
};
