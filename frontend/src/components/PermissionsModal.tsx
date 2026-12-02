// Document-level RBAC permission management dialog
import React, { useEffect, useId, useState } from 'react';
import { knowraApi, type DocumentPermissionItem } from '../services/api.js';
import { useAppDispatch, useAppSelector } from '../store/index.js';
import { closePermissionsModal } from '../store/slices/uiSlice.js';
import { Badge } from './ui/Badge.js';
import { Button } from './ui/Button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog.js';
import { Skeleton } from './ui/Skeleton.js';
import { Switch } from './ui/Switch.js';
import {
  BlockedIcon,
  DeleteIcon,
  GroundedIcon,
  ICON_STROKE,
  PermissionsIcon,
} from './ui/icons.js';

// Manages tenant-wide access visibility and user/role permission grants for a document
// returns: React.JSX.Element
export const PermissionsModal: React.FC = () => {
  const dispatch = useAppDispatch();
  const { isPermissionsModalOpen, permissionDocId, permissionDocTitle } = useAppSelector(
    (state) => state.ui
  );

  const formId = useId();
  const [isPublic, setIsPublic] = useState(false);
  const [permissionsList, setPermissionsList] = useState<DocumentPermissionItem[]>([]);
  const [roleIdInput, setRoleIdInput] = useState('');
  const [userIdInput, setUserIdInput] = useState('');
  const [permissionLevel, setPermissionLevel] = useState<'read' | 'write' | 'admin'>('read');
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const refreshDetails = async (docId: string) => {
    setIsLoading(true);
    try {
      const data = await knowraApi.getDocument(docId);
      setIsPublic(Boolean(data.document?.isPublicWithinTenant));
      setPermissionsList(data.document?.permissions || data.permissions || []);
    } catch (err) {
      console.error('Failed to load document permissions:', err);
      setFeedback({ type: 'error', message: 'Failed to load document access policy.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isPermissionsModalOpen || !permissionDocId) return;
    let cancelled = false;
    knowraApi
      .getDocument(permissionDocId)
      .then((data) => {
        if (cancelled) return;
        setFeedback(null);
        setIsPublic(Boolean(data.document?.isPublicWithinTenant));
        setPermissionsList(data.document?.permissions || data.permissions || []);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load document permissions:', err);
        setFeedback({ type: 'error', message: 'Failed to load document access policy.' });
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPermissionsModalOpen, permissionDocId]);

  const handleTogglePublic = async (checked: boolean) => {
    if (!permissionDocId) return;
    setIsLoading(true);
    setFeedback(null);
    try {
      await knowraApi.updateAccessLevel(permissionDocId, checked);
      setIsPublic(checked);
      setFeedback({
        type: 'success',
        message: checked
          ? 'Visibility updated to all members of this tenant.'
          : 'Visibility restricted to owners and explicit grants.',
      });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response
        ?.data;
      setFeedback({
        type: 'error',
        message: msg?.message || msg?.error || 'Could not update visibility level.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddPermission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissionDocId) return;

    if (!roleIdInput.trim() && !userIdInput.trim()) {
      setFeedback({ type: 'error', message: 'Provide either a Role UUID or a User UUID.' });
      return;
    }

    setIsLoading(true);
    setFeedback(null);
    try {
      await knowraApi.addPermission(
        permissionDocId,
        roleIdInput.trim() || undefined,
        userIdInput.trim() || undefined,
        permissionLevel
      );
      setRoleIdInput('');
      setUserIdInput('');
      setFeedback({ type: 'success', message: 'Permission grant added.' });
      await refreshDetails(permissionDocId);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response
        ?.data;
      setFeedback({
        type: 'error',
        message:
          msg?.message ||
          msg?.error ||
          'Permission grant failed. Verify UUID belongs to this tenant.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeletePermission = async (permId: string) => {
    if (!permissionDocId) return;
    setIsLoading(true);
    setFeedback(null);
    try {
      await knowraApi.deletePermission(permissionDocId, permId);
      setPermissionsList((prev) => prev.filter((p) => p.id !== permId));
      setFeedback({ type: 'success', message: 'Permission grant revoked.' });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response
        ?.data;
      setFeedback({
        type: 'error',
        message: msg?.message || msg?.error || 'Failed to revoke permission.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const inputClass =
    'w-full min-h-[44px] md:min-h-[36px] rounded-md border border-border bg-surface-sunken px-3 py-1.5 text-base md:text-xs font-mono text-fg placeholder:text-fg-subtle focus-visible:outline-2 focus-visible:outline-accent';

  return (
    <Dialog
      open={isPermissionsModalOpen && Boolean(permissionDocId)}
      onOpenChange={(open) => {
        if (!open) dispatch(closePermissionsModal());
      }}
    >
      <DialogContent
        variant="responsive-sheet"
        closeLabel="Close permissions dialog"
        className="md:max-w-[580px] overscroll-contain"
      >
        <div className="flex items-start gap-3 pr-8">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface-sunken text-accent">
            <PermissionsIcon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="font-display text-lg font-bold text-fg">
              Document access control
            </DialogTitle>
            <DialogDescription className="mt-0.5 truncate text-xs text-fg-muted">
              {permissionDocTitle || 'Manage tenant visibility and explicit RBAC grants'}
            </DialogDescription>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={[
              'mt-4 flex items-center gap-2 rounded-md border px-3 py-2 text-xs',
              feedback.type === 'success'
                ? 'border-grounded/35 bg-grounded-bg text-grounded'
                : 'border-blocked/35 bg-blocked-bg text-blocked',
            ].join(' ')}
          >
            {feedback.type === 'success' ? (
              <GroundedIcon size={15} strokeWidth={ICON_STROKE} className="shrink-0" aria-hidden="true" />
            ) : (
              <BlockedIcon size={15} strokeWidth={ICON_STROKE} className="shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Tenant-wide visibility toggle */}
        <div className="mt-4 flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-sunken p-3.5">
          <div className="min-w-0">
            <label htmlFor={`${formId}-public-switch`} className="block text-sm font-semibold text-fg cursor-pointer">
              Public within tenant
            </label>
            <p className="text-xs text-fg-muted">
              {isPublic
                ? 'Every authenticated user in this tenant can retrieve this document.'
                : 'Restricted to document owner and explicit role/user grants below.'}
            </p>
          </div>
          <Switch
            id={`${formId}-public-switch`}
            checked={isPublic}
            disabled={isLoading}
            onCheckedChange={handleTogglePublic}
          />
        </div>

        {/* Grant new permission */}
        <form onSubmit={handleAddPermission} className="mt-5 space-y-3 border-t border-border pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
            Grant role or user permission
          </h3>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${formId}-role`} className="mb-1 block text-xs font-medium text-fg-muted">
                Role UUID
              </label>
              <input
                id={`${formId}-role`}
                name="roleId"
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="11111111-…"
                value={roleIdInput}
                onChange={(e) => setRoleIdInput(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor={`${formId}-user`} className="mb-1 block text-xs font-medium text-fg-muted">
                Or user UUID
              </label>
              <input
                id={`${formId}-user`}
                name="userId"
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="User UUID…"
                value={userIdInput}
                onChange={(e) => setUserIdInput(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
            <div className="flex-1">
              <label htmlFor={`${formId}-level`} className="mb-1 block text-xs font-medium text-fg-muted">
                Access level
              </label>
              <select
                id={`${formId}-level`}
                value={permissionLevel}
                onChange={(e) => setPermissionLevel(e.target.value as 'read' | 'write' | 'admin')}
                className="w-full min-h-[44px] md:min-h-[36px] rounded-md border border-border bg-surface-sunken px-3 py-1.5 text-base md:text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                <option value="read" className="bg-surface text-fg">
                  Read (RAG retrieval)
                </option>
                <option value="write" className="bg-surface text-fg">
                  Write (Re-upload version)
                </option>
                <option value="admin" className="bg-surface text-fg">
                  Admin (Delete and share)
                </option>
              </select>
            </div>

            <Button type="submit" variant="primary" size="md" loading={isLoading}>
              Grant access
            </Button>
          </div>
        </form>

        {/* Active grants table */}
        <div className="mt-5 border-t border-border pt-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">
              Active permission grants
            </h3>
            <span className="font-mono text-xs text-fg-muted tabular-nums">
              {permissionsList.length}
            </span>
          </div>

          {isLoading && permissionsList.length === 0 ? (
            <div className="space-y-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : permissionsList.length === 0 ? (
            <div className="rounded-md border border-border bg-surface-sunken px-4 py-6 text-center text-xs text-fg-muted">
              No explicit role or user grants configured yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-surface-sunken text-fg-subtle border-b border-border">
                  <tr>
                    <th className="px-3 py-2 font-medium">Principal</th>
                    <th className="px-3 py-2 font-medium">Level</th>
                    <th className="px-3 py-2 text-right font-medium">Revoke</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {permissionsList.map((perm) => (
                    <tr key={perm.id}>
                      <td className="px-3 py-2 font-mono text-fg">
                        {perm.role?.name
                          ? `role:${perm.role.name}`
                          : perm.roleId
                            ? `role:${perm.roleId.slice(0, 8)}…`
                            : perm.user?.email
                              ? perm.user.email
                              : `user:${(perm.userId || '').slice(0, 8)}…`}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={perm.permissionLevel === 'admin' ? 'accent' : 'grounded'}>
                          {perm.permissionLevel}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={isLoading}
                          onClick={() => handleDeletePermission(perm.id)}
                          aria-label="Revoke permission"
                          className="text-blocked hover:bg-blocked-bg hover:text-blocked"
                        >
                          <DeleteIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
