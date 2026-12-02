// Radix Tooltip primitive wrappers
import React from 'react';
import * as RadixTooltip from '@radix-ui/react-tooltip';

export const TooltipProvider = RadixTooltip.Provider;
export const Tooltip = RadixTooltip.Root;
export const TooltipTrigger = RadixTooltip.Trigger;

// Accessible floating tooltip with hairline border and fast ease-out motion
// returns: React.JSX.Element
export const TooltipContent = React.forwardRef<
  HTMLDivElement,
  RadixTooltip.TooltipContentProps
>(({ className = '', sideOffset = 6, children, ...props }, ref) => (
  <RadixTooltip.Portal>
    <RadixTooltip.Content
      ref={ref}
      sideOffset={sideOffset}
      className={[
        'z-50 rounded-md border border-border-strong bg-surface px-2.5 py-1 text-xs font-medium text-fg shadow-md',
        'transition-opacity duration-150 ease-out',
        className,
      ].join(' ')}
      {...props}
    >
      {children}
      <RadixTooltip.Arrow className="fill-border-strong" />
    </RadixTooltip.Content>
  </RadixTooltip.Portal>
));

TooltipContent.displayName = 'TooltipContent';
