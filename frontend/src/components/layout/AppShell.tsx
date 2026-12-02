// Responsive application shell for authenticated and logged-out Knowra views
import React, { useState } from 'react';
import { KnowraMark } from '../../assets/brand/KnowraMark.js';
import { useAppDispatch, useAppSelector } from '../../store/index.js';
import { logout } from '../../store/slices/authSlice.js';
import { openAuthModal, setActiveView, type NavigationTab } from '../../store/slices/uiSlice.js';
import { Button } from '../ui/Button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/Dialog.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu.js';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../ui/Tooltip.js';
import {
  AskIcon,
  ChevronDownIcon,
  DocumentsIcon,
  EvaluationIcon,
  ICON_STROKE,
  MenuIcon,
  SecurityIcon,
  SignInIcon,
  SignOutIcon,
  TenantIcon,
  ThemeDarkIcon,
  ThemeLightIcon,
} from '../ui/icons.js';
import { useTheme } from './useTheme.js';

interface NavDestination {
  id: NavigationTab;
  label: string;
  description: string;
  icon: typeof AskIcon;
}

const NAV_DESTINATIONS: NavDestination[] = [
  {
    id: 'intelligence',
    label: 'Ask',
    description: 'Query workspace documents with grounded citations',
    icon: AskIcon,
  },
  {
    id: 'vault',
    label: 'Documents',
    description: 'Upload files, inspect ingestion stages, and manage access',
    icon: DocumentsIcon,
  },
  {
    id: 'security',
    label: 'Security',
    description: 'Test prompt-injection rules and PII redaction coverage',
    icon: SecurityIcon,
  },
  {
    id: 'telemetry',
    label: 'Evaluation',
    description: 'Review retrieval benchmark snapshots and RRF scoring',
    icon: EvaluationIcon,
  },
];

interface AppShellProps {
  children: React.ReactNode;
  activeView: NavigationTab;
}

// Extracts two-letter uppercase initials for account avatar
// returns: string
function getUserInitials(fullName?: string | null, email?: string | null): string {
  const source = (fullName || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

// Executive workbench shell adapting across desktop rail, tablet icon rail, mobile bottom bar, and public nav
// returns: React.JSX.Element
export const AppShell: React.FC<AppShellProps> = ({ children, activeView }) => {
  const dispatch = useAppDispatch();
  const { user, isAuthenticated, tenantSlug } = useAppSelector((state) => state.auth);
  const { theme, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentTabMeta =
    NAV_DESTINATIONS.find((item) => item.id === activeView) || NAV_DESTINATIONS[0];

  const handleSignOut = () => {
    dispatch(logout());
    dispatch(setActiveView('landing'));
  };

  // Logged-out landing shell
  if (!isAuthenticated || !user) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-bg text-fg">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[100] rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg"
        >
          Skip to content
        </a>

        <header className="sticky top-0 z-40 h-14 border-b border-border bg-bg/95 backdrop-blur-xs">
          <div className="mx-auto flex h-full max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 text-fg no-underline focus-visible:outline-2 focus-visible:outline-accent rounded-md py-1 pr-2"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-accent">
                <KnowraMark size={18} />
              </span>
              <span className="font-display text-lg font-bold tracking-tight text-fg">
                Knowra
              </span>
            </a>

            <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
              <a
                href="#pipeline"
                className="text-sm font-medium text-fg-muted hover:text-fg transition-colors duration-150"
              >
                Retrieval pipeline
              </a>
              <a
                href="#security"
                className="text-sm font-medium text-fg-muted hover:text-fg transition-colors duration-150"
              >
                Security model
              </a>
            </nav>

            <div className="flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleTheme}
                    aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  >
                    {theme === 'dark' ? (
                      <ThemeLightIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    ) : (
                      <ThemeDarkIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                </TooltipContent>
              </Tooltip>

              <div className="hidden md:flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => dispatch(openAuthModal('login'))}
                >
                  <SignInIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Sign in</span>
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => dispatch(openAuthModal('register'))}
                >
                  <span>Create workspace</span>
                </Button>
              </div>

              <div className="md:hidden">
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label="Open navigation menu"
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen(true)}
                >
                  <MenuIcon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </header>

        <Dialog open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <DialogContent variant="responsive-sheet" closeLabel="Close navigation menu">
            <DialogTitle className="font-display text-lg font-bold text-fg">
              Knowra
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs text-fg-muted">
              Enterprise document search with citation verification.
            </DialogDescription>

            <nav aria-label="Mobile navigation" className="mt-5 flex flex-col gap-1">
              <a
                href="#pipeline"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-fg hover:bg-surface-hover"
              >
                Retrieval pipeline
              </a>
              <a
                href="#security"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-md px-3 text-sm font-medium text-fg hover:bg-surface-hover"
              >
                Security model
              </a>
            </nav>

            <div className="mt-5 flex flex-col gap-2.5 border-t border-border pt-4">
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={() => {
                  setMobileMenuOpen(false);
                  dispatch(openAuthModal('register'));
                }}
              >
                Create workspace
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                onClick={() => {
                  setMobileMenuOpen(false);
                  dispatch(openAuthModal('login'));
                }}
              >
                <SignInIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>Sign in</span>
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <main id="main-content" className="flex-1 min-w-0">
          {children}
        </main>
      </div>
    );
  }

  const userInitials = getUserInitials(user.fullName, user.email);
  const displayName = user.fullName || user.email;
  const displayRole = user.isSuperAdmin ? 'Admin' : 'Member';

  // Authenticated workspace shell
  return (
    <div className="min-h-[100dvh] flex bg-bg text-fg">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[100] rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg"
      >
        Skip to content
      </a>

      {/* Desktop & tablet left rail: icon-only at 768-1023px, labelled at 1024px+ */}
      <aside
        aria-label="Workspace navigation"
        className="hidden md:flex md:w-16 lg:w-[220px] shrink-0 flex-col border-r border-border bg-surface sticky top-0 h-[100dvh]"
      >
        <div className="flex h-14 items-center border-b border-border px-3 lg:px-4">
          <button
            type="button"
            onClick={() => dispatch(setActiveView('intelligence'))}
            className="flex w-full items-center justify-center lg:justify-start gap-2.5 rounded-md py-1 text-left focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
            aria-label="Knowra workspace home"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface-sunken text-accent">
              <KnowraMark size={18} />
            </span>
            <span className="hidden lg:inline font-display text-lg font-bold tracking-tight text-fg">
              Knowra
            </span>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-2 lg:p-3">
          {NAV_DESTINATIONS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;

            const navButton = (
              <button
                key={item.id}
                type="button"
                onClick={() => dispatch(setActiveView(item.id))}
                aria-current={isActive ? 'page' : undefined}
                aria-label={item.label}
                className={[
                  'group relative flex min-h-[44px] lg:min-h-[40px] w-full items-center justify-center lg:justify-start gap-3 rounded-md px-2.5 lg:px-3 text-sm font-medium',
                  'transition-colors duration-150 ease-out cursor-pointer',
                  'focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2',
                  isActive
                    ? 'bg-accent-subtle text-fg font-semibold border border-accent/30'
                    : 'text-fg-muted border border-transparent hover:bg-surface-hover hover:text-fg',
                ].join(' ')}
              >
                <Icon
                  size={18}
                  strokeWidth={ICON_STROKE}
                  className={isActive ? 'text-accent shrink-0' : 'text-fg-subtle group-hover:text-fg shrink-0'}
                  aria-hidden="true"
                />
                <span className="hidden lg:inline truncate">{item.label}</span>
              </button>
            );

            return (
              <React.Fragment key={item.id}>
                <div className="lg:hidden">
                  <Tooltip>
                    <TooltipTrigger asChild>{navButton}</TooltipTrigger>
                    <TooltipContent side="right">{item.label}</TooltipContent>
                  </Tooltip>
                </div>
                <div className="hidden lg:block">{navButton}</div>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="border-t border-border p-2 lg:p-3">
          <div className="hidden lg:flex items-center gap-2 rounded-md border border-border bg-surface-sunken px-2.5 py-2 text-xs text-fg-muted">
            <span className="h-2 w-2 rounded-full bg-grounded shrink-0" aria-hidden="true" />
            <span className="truncate font-mono text-[11px]">pgvector ready</span>
          </div>
          <div className="flex lg:hidden justify-center py-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={0}
                  aria-label="PostgreSQL pgvector ready"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface-sunken"
                >
                  <span className="h-2 w-2 rounded-full bg-grounded" aria-hidden="true" />
                </span>
              </TooltipTrigger>
              <TooltipContent side="right">PostgreSQL pgvector ready</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </aside>

      {/* Main Column: sticky top bar + content + mobile bottom bar */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 h-14 shrink-0 border-b border-border bg-surface">
          <div className="flex h-full items-center justify-between gap-3 px-4 md:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => dispatch(setActiveView('intelligence'))}
                className="inline-flex md:hidden items-center gap-2 rounded-md py-1 pr-1 text-left focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
                aria-label="Knowra workspace home"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface-sunken text-accent">
                  <KnowraMark size={17} />
                </span>
                <span className="font-display text-base font-bold tracking-tight text-fg">
                  Knowra
                </span>
              </button>

              <div className="hidden md:flex min-w-0 items-center gap-2">
                <h2 className="text-sm font-semibold text-fg truncate">
                  {currentTabMeta.label}
                </h2>
                <span className="hidden xl:inline text-xs text-fg-subtle truncate">
                  — {currentTabMeta.description}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Tenant badge */}
              <div
                className="hidden sm:inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-sunken px-2.5 text-xs text-fg-muted max-w-[160px]"
                title={`Tenant: ${tenantSlug || 'default-tenant'}`}
              >
                <TenantIcon size={14} strokeWidth={ICON_STROKE} className="text-fg-subtle shrink-0" aria-hidden="true" />
                <span className="truncate font-mono text-[11px] font-medium text-fg">
                  {tenantSlug || 'default-tenant'}
                </span>
              </div>

              {/* Theme toggle */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleTheme}
                    aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  >
                    {theme === 'dark' ? (
                      <ThemeLightIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    ) : (
                      <ThemeDarkIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                </TooltipContent>
              </Tooltip>

              {/* Account menu dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Account menu"
                    className="inline-flex min-h-[44px] md:min-h-[36px] items-center gap-2 rounded-md border border-border bg-surface-sunken px-2 md:px-2.5 py-1 text-sm text-fg hover:bg-surface-hover hover:border-border-strong transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
                  >
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-accent text-[11px] font-semibold text-accent-fg tabular-nums">
                      {userInitials}
                    </span>
                    <span className="hidden sm:inline max-w-[120px] truncate text-xs font-medium text-fg">
                      {displayName}
                    </span>
                    <ChevronDownIcon size={14} strokeWidth={ICON_STROKE} className="text-fg-subtle shrink-0" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>

                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="px-2.5 py-2">
                    <div className="text-sm font-semibold text-fg truncate">{displayName}</div>
                    <div className="text-xs text-fg-muted truncate">{user.email}</div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full border border-border bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-fg-muted">
                        {displayRole}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-sunken px-2 py-0.5 font-mono text-[11px] text-fg-muted">
                        <TenantIcon size={11} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        {tenantSlug || 'default-tenant'}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={handleSignOut}
                    className="text-blocked data-[highlighted]:bg-blocked-bg data-[highlighted]:text-blocked"
                  >
                    <SignOutIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                    <span>Sign out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <main
          id="main-content"
          className="flex-1 min-w-0 pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0"
        >
          <div className="mx-auto w-full max-w-[1200px] px-4 py-4 md:px-6 md:py-6">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile bottom tab bar (< 768px), 44px touch targets, safe-area inset */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex md:hidden items-stretch border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        {NAV_DESTINATIONS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => dispatch(setActiveView(item.id))}
              aria-current={isActive ? 'page' : undefined}
              className={[
                'flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors duration-150 cursor-pointer',
                'focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-[-2px]',
                isActive ? 'text-accent font-semibold' : 'text-fg-muted hover:text-fg',
              ].join(' ')}
            >
              <Icon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span className="truncate max-w-full">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
