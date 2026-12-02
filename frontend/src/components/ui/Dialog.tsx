// Radix Dialog primitive wrapper supporting centered modals and responsive side/bottom sheets
import React from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { CloseIcon, ICON_STROKE } from './icons.js';

export const Dialog = RadixDialog.Root;
export const DialogTrigger = RadixDialog.Trigger;
export const DialogClose = RadixDialog.Close;
export const DialogTitle = RadixDialog.Title;
export const DialogDescription = RadixDialog.Description;

export interface DialogContentProps extends RadixDialog.DialogContentProps {
  variant?: 'modal' | 'responsive-sheet' | 'side-sheet' | 'left-drawer';
  showCloseButton?: boolean;
  closeLabel?: string;
}

const variantLayoutClasses: Record<NonNullable<DialogContentProps['variant']>, string> = {
  modal:
    'fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-24px)] max-w-[480px] max-h-[90dvh] rounded-lg border border-border bg-surface p-6 overflow-y-auto overscroll-contain',
  'responsive-sheet':
    'fixed inset-x-0 bottom-0 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 w-full md:w-[calc(100%-32px)] md:max-w-[520px] max-h-[92dvh] rounded-t-xl md:rounded-lg border-t md:border border-border bg-surface p-5 md:p-6 overflow-y-auto overscroll-contain pb-[calc(20px+env(safe-area-inset-bottom))] md:pb-6',
  'side-sheet':
    'fixed inset-x-0 bottom-0 lg:inset-y-0 lg:left-auto lg:right-0 w-full lg:max-w-[480px] max-h-[88dvh] lg:max-h-none lg:h-full rounded-t-xl lg:rounded-none border-t lg:border-t-0 lg:border-l border-border bg-surface flex flex-col overflow-hidden overscroll-contain pb-[env(safe-area-inset-bottom)] lg:pb-0',
  'left-drawer':
    'fixed inset-y-0 left-0 w-[min(320px,88vw)] h-full border-r border-border bg-surface flex flex-col overflow-hidden overscroll-contain pb-[env(safe-area-inset-bottom)]',
};

// Accessible dialog portal with theme-matched backdrop scrim and focus trapping
// returns: React.JSX.Element
export const DialogContent = React.forwardRef<HTMLDivElement, DialogContentProps>(
  (
    {
      variant = 'modal',
      showCloseButton = true,
      closeLabel = 'Close dialog',
      className = '',
      children,
      ...props
    },
    ref
  ) => {
    return (
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-50 bg-scrim transition-opacity duration-150 ease-out" />
        <RadixDialog.Content
          ref={ref}
          className={[
            'z-50 text-fg shadow-lg focus-visible:outline-2 focus-visible:outline-accent',
            'transition-[transform,opacity] duration-200 ease-out',
            variantLayoutClasses[variant],
            className,
          ].join(' ')}
          {...props}
        >
          {children}
          {showCloseButton && (
            <RadixDialog.Close
              aria-label={closeLabel}
              className="absolute right-3.5 top-3.5 inline-flex h-[44px] w-[44px] md:h-8 md:w-8 items-center justify-center rounded-md border border-transparent text-fg-muted hover:bg-surface-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
            >
              <CloseIcon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </RadixDialog.Close>
          )}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    );
  }
);

DialogContent.displayName = 'DialogContent';
