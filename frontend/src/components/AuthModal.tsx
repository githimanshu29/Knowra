// Accessible authentication dialog (centered modal on desktop, sheet on mobile)
import React, { useId, useState } from 'react';
import { KnowraMark } from '../assets/brand/KnowraMark.js';
import { knowraApi } from '../services/api.js';
import { useAppDispatch, useAppSelector } from '../store/index.js';
import { setCredentials, setTenantSlug } from '../store/slices/authSlice.js';
import { closeAuthModal, setActiveView, setAuthModalTab } from '../store/slices/uiSlice.js';
import { Button } from './ui/Button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog.js';
import { Tabs, TabsList, TabsTrigger } from './ui/Tabs.js';
import {
  BlockedIcon,
  GroundedIcon,
  ICON_STROKE,
  PasswordHideIcon,
  PasswordShowIcon,
} from './ui/icons.js';

// Tenant login and registration dialog with accessible labels, password toggle, and RBAC presets
// returns: React.JSX.Element
export const AuthModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const { isAuthModalOpen, authModalTab } = useAppSelector((state) => state.ui);
  const { tenantSlug } = useAppSelector((state) => state.auth);

  const formId = useId();
  const [slug, setSlug] = useState(tenantSlug === 'default-tenant' ? 'enterprise-corp' : tenantSlug || 'enterprise-corp');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Validates form fields inline before API submission
  const validateFields = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (authModalTab === 'register' && orgName.trim().length < 2) {
      nextErrors.orgName = 'Enter an organization name (at least 2 characters).';
    }
    if (!/^[a-z0-9-]{2,}$/.test(slug.trim())) {
      nextErrors.slug = 'Use lowercase letters, numbers, or hyphens (min 2 characters).';
    }
    if (authModalTab === 'register' && fullName.trim().length < 2) {
      nextErrors.fullName = 'Enter your full name.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Enter a valid work email address.';
    }
    if (password.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  // Submits login credentials
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!validateFields()) return;

    setIsLoading(true);
    try {
      const res = await knowraApi.login(slug.trim(), email.trim(), password);
      dispatch(setCredentials({ token: res.token, user: res.user, tenantSlug: slug.trim() }));
      dispatch(setActiveView('intelligence'));
      dispatch(closeAuthModal());
    } catch (err: unknown) {
      const errData = (err as { response?: { data?: { message?: string; error?: string } } })?.response?.data;
      setErrorMessage(errData?.message || errData?.error || 'Sign in failed. Verify tenant slug, email, and password.');
    } finally {
      setIsLoading(false);
    }
  };

  // Submits new workspace creation
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!validateFields()) return;

    setIsLoading(true);
    try {
      const cleanSlug = slug.trim();
      const res = await knowraApi.registerTenant({
        tenantName: orgName.trim(),
        tenantSlug: cleanSlug,
        adminEmail: email.trim(),
        adminPassword: password,
        adminFullName: fullName.trim(),
      });

      setSuccessMessage('Workspace created. Signing in…');
      dispatch(setCredentials({ token: res.token, user: res.user, tenantSlug: cleanSlug }));
      dispatch(setActiveView('intelligence'));
      setTimeout(() => {
        setSuccessMessage(null);
        dispatch(closeAuthModal());
      }, 600);
    } catch (err: unknown) {
      const errData = (err as { response?: { data?: { message?: string; error?: string } } })?.response?.data;
      setErrorMessage(errData?.message || errData?.error || 'Workspace registration failed. Check whether the slug or email is already registered.');
    } finally {
      setIsLoading(false);
    }
  };

  // Fills demo RBAC test credentials
  const applyPreset = (presetRole: 'admin' | 'engineer' | 'hr') => {
    setSlug('enterprise-corp');
    dispatch(setTenantSlug('enterprise-corp'));
    if (presetRole === 'admin') {
      setEmail('admin@testcorp.com');
      setPassword('admin123');
    } else if (presetRole === 'engineer') {
      setEmail('engineer@testcorp.com');
      setPassword('eng123');
    } else {
      setEmail('hr@testcorp.com');
      setPassword('hr123');
    }
    setFieldErrors({});
    setErrorMessage(null);
  };

  const inputBaseClass =
    'w-full min-h-[44px] md:min-h-[38px] rounded-md border border-border bg-surface-sunken px-3 py-2 text-base md:text-sm text-fg placeholder:text-fg-subtle focus-visible:outline-2 focus-visible:outline-accent transition-colors duration-150';

  return (
    <Dialog
      open={isAuthModalOpen}
      onOpenChange={(open) => {
        if (!open) dispatch(closeAuthModal());
      }}
    >
      <DialogContent
        variant="responsive-sheet"
        closeLabel="Close authentication dialog"
        className="max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:rounded-none max-md:border-0 overscroll-contain"
      >
        <div className="flex items-center gap-2.5 pr-8">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface-sunken text-accent">
            <KnowraMark size={18} />
          </span>
          <div>
            <DialogTitle className="font-display text-lg font-bold text-fg">
              {authModalTab === 'login' ? 'Sign in to workspace' : 'Create isolated workspace'}
            </DialogTitle>
            <DialogDescription className="text-xs text-fg-muted">
              {authModalTab === 'login'
                ? 'Authenticate inside your organization tenant boundary.'
                : 'Provision a new tenant with role-based document access control.'}
            </DialogDescription>
          </div>
        </div>

        <Tabs
          value={authModalTab}
          onValueChange={(val) => {
            dispatch(setAuthModalTab(val as 'login' | 'register'));
            setErrorMessage(null);
            setFieldErrors({});
          }}
          className="mt-5"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="login">Sign in</TabsTrigger>
            <TabsTrigger value="register">Create workspace</TabsTrigger>
          </TabsList>
        </Tabs>

        {errorMessage && (
          <div
            role="alert"
            aria-live="polite"
            className="mt-4 flex items-start gap-2 rounded-md border border-blocked/35 bg-blocked-bg px-3 py-2.5 text-xs text-blocked"
          >
            <BlockedIcon size={16} strokeWidth={ICON_STROKE} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            aria-live="polite"
            className="mt-4 flex items-center gap-2 rounded-md border border-grounded/35 bg-grounded-bg px-3 py-2.5 text-xs text-grounded"
          >
            <GroundedIcon size={16} strokeWidth={ICON_STROKE} className="shrink-0" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        <form
          onSubmit={authModalTab === 'login' ? handleLogin : handleRegister}
          noValidate
          className="mt-4 space-y-3.5"
        >
          {authModalTab === 'register' && (
            <div>
              <label htmlFor={`${formId}-org`} className="mb-1.5 block text-xs font-medium text-fg-muted">
                Organization name
              </label>
              <input
                id={`${formId}-org`}
                name="organization"
                type="text"
                autoComplete="organization"
                required
                placeholder="Acme Systems…"
                value={orgName}
                onChange={(e) => {
                  setOrgName(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, orgName: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.orgName)}
                className={inputBaseClass}
              />
              {fieldErrors.orgName && (
                <p className="mt-1 text-xs text-blocked">{fieldErrors.orgName}</p>
              )}
            </div>
          )}

          <div>
            <label htmlFor={`${formId}-slug`} className="mb-1.5 block text-xs font-medium text-fg-muted">
              Tenant slug
            </label>
            <input
              id={`${formId}-slug`}
              name="tenantSlug"
              type="text"
              autoComplete="off"
              spellCheck={false}
              required
              placeholder="enterprise-corp…"
              value={slug}
              onChange={(e) => {
                const cleaned = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                setSlug(cleaned);
                dispatch(setTenantSlug(cleaned));
                setFieldErrors((prev) => ({ ...prev, slug: '' }));
              }}
              aria-invalid={Boolean(fieldErrors.slug)}
              className={`${inputBaseClass} font-mono`}
            />
            {fieldErrors.slug && (
              <p className="mt-1 text-xs text-blocked">{fieldErrors.slug}</p>
            )}
          </div>

          {authModalTab === 'register' && (
            <div>
              <label htmlFor={`${formId}-name`} className="mb-1.5 block text-xs font-medium text-fg-muted">
                Admin full name
              </label>
              <input
                id={`${formId}-name`}
                name="fullName"
                type="text"
                autoComplete="name"
                required
                placeholder="Elena Rostova…"
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, fullName: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.fullName)}
                className={inputBaseClass}
              />
              {fieldErrors.fullName && (
                <p className="mt-1 text-xs text-blocked">{fieldErrors.fullName}</p>
              )}
            </div>
          )}

          <div>
            <label htmlFor={`${formId}-email`} className="mb-1.5 block text-xs font-medium text-fg-muted">
              Work email
            </label>
            <input
              id={`${formId}-email`}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              required
              placeholder="name@company.com…"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFieldErrors((prev) => ({ ...prev, email: '' }));
              }}
              aria-invalid={Boolean(fieldErrors.email)}
              className={inputBaseClass}
            />
            {fieldErrors.email && (
              <p className="mt-1 text-xs text-blocked">{fieldErrors.email}</p>
            )}
          </div>

          <div>
            <label htmlFor={`${formId}-password`} className="mb-1.5 block text-xs font-medium text-fg-muted">
              Password
            </label>
            <div className="relative">
              <input
                id={`${formId}-password`}
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={authModalTab === 'login' ? 'current-password' : 'new-password'}
                required
                placeholder="At least 6 characters…"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, password: '' }));
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                className={`${inputBaseClass} pr-11`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 md:h-8 md:w-8 items-center justify-center rounded text-fg-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
              >
                {showPassword ? (
                  <PasswordHideIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                ) : (
                  <PasswordShowIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                )}
              </button>
            </div>
            {fieldErrors.password && (
              <p className="mt-1 text-xs text-blocked">{fieldErrors.password}</p>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={isLoading}
            className="mt-2 w-full"
          >
            {isLoading
              ? authModalTab === 'login'
                ? 'Signing in…'
                : 'Creating workspace…'
              : authModalTab === 'login'
                ? 'Sign in'
                : 'Create workspace'}
          </Button>
        </form>

        {authModalTab === 'login' && (
          <div className="mt-5 border-t border-border pt-4">
            <p className="mb-2 text-xs text-fg-subtle">
              Quick role evaluation fill (demo tenant <span className="font-mono text-fg-muted">enterprise-corp</span>)
            </p>
            <div className="grid grid-cols-3 gap-2">
              <Button variant="secondary" size="sm" onClick={() => applyPreset('admin')}>
                Admin
              </Button>
              <Button variant="secondary" size="sm" onClick={() => applyPreset('engineer')}>
                Engineer
              </Button>
              <Button variant="secondary" size="sm" onClick={() => applyPreset('hr')}>
                HR Lead
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
