// Radix DropdownMenu primitive wrappers for account menus and compact popovers
import React from 'react';
import * as RadixDropdown from '@radix-ui/react-dropdown-menu';

export const DropdownMenu = RadixDropdown.Root;
export const DropdownMenuTrigger = RadixDropdown.Trigger;
export const DropdownMenuLabel = RadixDropdown.Label;
export const DropdownMenuSeparator = React.forwardRef<
  HTMLDivElement,
  RadixDropdown.DropdownMenuSeparatorProps
>(({ className = '', ...props }, ref) => (
  <RadixDropdown.Separator
    ref={ref}
    className={['my-1 h-px bg-border', className].join(' ')}
    {...props}
  />
));
DropdownMenuSeparator.displayName = 'DropdownMenuSeparator';

// Dropdown content menu surface
// returns: React.JSX.Element
export const DropdownMenuContent = React.forwardRef<
  HTMLDivElement,
  RadixDropdown.DropdownMenuContentProps
>(({ className = '', sideOffset = 6, align = 'end', ...props }, ref) => (
  <RadixDropdown.Portal>
    <RadixDropdown.Content
      ref={ref}
      sideOffset={sideOffset}
      align={align}
      className={[
        'z-50 min-w-[210px] rounded-lg border border-border bg-surface p-1.5 text-fg shadow-lg',
        'transition-[transform,opacity] duration-150 ease-out',
        className,
      ].join(' ')}
      {...props}
    />
  </RadixDropdown.Portal>
));
DropdownMenuContent.displayName = 'DropdownMenuContent';

// Individual selectable dropdown item
// returns: React.JSX.Element
export const DropdownMenuItem = React.forwardRef<
  HTMLDivElement,
  RadixDropdown.DropdownMenuItemProps
>(({ className = '', ...props }, ref) => (
  <RadixDropdown.Item
    ref={ref}
    className={[
      'flex min-h-[44px] md:min-h-[32px] select-none items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent cursor-pointer',
      'data-[highlighted]:bg-surface-hover data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className,
    ].join(' ')}
    {...props}
  />
));
DropdownMenuItem.displayName = 'DropdownMenuItem';
