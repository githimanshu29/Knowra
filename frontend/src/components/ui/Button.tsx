// Accessible button primitive adhering to Knowra design tokens and 44px mobile touch targets
import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-accent-fg border-transparent hover:bg-accent-hover active:translate-y-px',
  secondary:
    'bg-surface text-fg border-border hover:bg-surface-hover hover:border-border-strong active:translate-y-px',
  ghost:
    'bg-transparent text-fg-muted border-transparent hover:bg-surface-hover hover:text-fg active:translate-y-px',
  danger:
    'bg-blocked-bg text-blocked border-blocked/40 hover:bg-blocked/20 active:translate-y-px',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] md:min-h-[32px] px-2.5 py-1.5 text-xs gap-1.5',
  md: 'min-h-[44px] md:min-h-[38px] px-3.5 py-2 text-sm gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm gap-2',
  icon: 'h-[44px] w-[44px] md:h-9 md:w-9 p-0 justify-center',
};

// Reusable button component supporting keyboard focus and disabled semantics
// returns: React.JSX.Element
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      disabled,
      className = '',
      type = 'button',
      children,
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        className={[
          'inline-flex items-center justify-center rounded-md border font-medium whitespace-nowrap',
          'transition-[background-color,border-color,color,transform,opacity] duration-150 ease-out',
          'focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2',
          'disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
          variantClasses[variant],
          sizeClasses[size],
          className,
        ].join(' ')}
        {...props}
      >
        {children}
      </button>
    );
  }
);

Button.displayName = 'Button';
