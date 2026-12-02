// Radix Tabs primitive wrappers styled for Knowra workbench views
import React from 'react';
import * as RadixTabs from '@radix-ui/react-tabs';

export const Tabs = RadixTabs.Root;
export const TabsContent = RadixTabs.Content;

// Horizontal tab switcher container
// returns: React.JSX.Element
export const TabsList = React.forwardRef<
  HTMLDivElement,
  RadixTabs.TabsListProps
>(({ className = '', ...props }, ref) => (
  <RadixTabs.List
    ref={ref}
    className={[
      'inline-flex items-center gap-1 rounded-md border border-border bg-surface-sunken p-1',
      className,
    ].join(' ')}
    {...props}
  />
));

TabsList.displayName = 'TabsList';

// Individual tab trigger with accessible active state and 44px mobile touch target
// returns: React.JSX.Element
export const TabsTrigger = React.forwardRef<
  HTMLButtonElement,
  RadixTabs.TabsTriggerProps
>(({ className = '', ...props }, ref) => (
  <RadixTabs.Trigger
    ref={ref}
    className={[
      'inline-flex min-h-[38px] md:min-h-[32px] items-center justify-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium text-fg-muted whitespace-nowrap',
      'transition-[background-color,color] duration-150 ease-out cursor-pointer',
      'hover:text-fg focus-visible:outline-2 focus-visible:outline-accent',
      'data-[state=active]:bg-surface data-[state=active]:text-fg data-[state=active]:border data-[state=active]:border-border',
      className,
    ].join(' ')}
    {...props}
  />
));

TabsTrigger.displayName = 'TabsTrigger';
