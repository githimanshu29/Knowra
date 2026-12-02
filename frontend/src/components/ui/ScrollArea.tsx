// Radix ScrollArea primitive wrapper for overflow panes and sidebars
import React from 'react';
import * as RadixScrollArea from '@radix-ui/react-scroll-area';

// Scrollable container with hairline themed thumb
// returns: React.JSX.Element
export const ScrollArea = React.forwardRef<
  HTMLDivElement,
  RadixScrollArea.ScrollAreaProps
>(({ className = '', children, ...props }, ref) => (
  <RadixScrollArea.Root
    ref={ref}
    className={['relative overflow-hidden', className].join(' ')}
    {...props}
  >
    <RadixScrollArea.Viewport className="h-full w-full rounded-[inherit]">
      {children}
    </RadixScrollArea.Viewport>
    <RadixScrollArea.Scrollbar
      orientation="vertical"
      className="flex touch-none select-none p-0.5 w-2 transition-colors"
    >
      <RadixScrollArea.Thumb className="relative flex-1 rounded-full bg-border-strong hover:bg-fg-subtle" />
    </RadixScrollArea.Scrollbar>
    <RadixScrollArea.Corner />
  </RadixScrollArea.Root>
));

ScrollArea.displayName = 'ScrollArea';
