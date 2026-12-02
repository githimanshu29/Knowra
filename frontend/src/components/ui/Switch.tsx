// Radix Switch primitive wrapper for boolean settings such as SSE streaming and public access
import React from 'react';
import * as RadixSwitch from '@radix-ui/react-switch';

// Accessible toggle switch component
// returns: React.JSX.Element
export const Switch = React.forwardRef<HTMLButtonElement, RadixSwitch.SwitchProps>(
  ({ className = '', ...props }, ref) => (
    <RadixSwitch.Root
      ref={ref}
      className={[
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-surface-sunken',
        'transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2',
        'data-[state=checked]:bg-accent data-[state=checked]:border-accent disabled:cursor-not-allowed disabled:opacity-50',
        className,
      ].join(' ')}
      {...props}
    >
      <RadixSwitch.Thumb
        className={[
          'pointer-events-none block h-4 w-4 rounded-full bg-fg transition-transform duration-150 ease-out',
          'translate-x-1 data-[state=checked]:translate-x-6 data-[state=checked]:bg-accent-fg',
        ].join(' ')}
      />
    </RadixSwitch.Root>
  )
);

Switch.displayName = 'Switch';
