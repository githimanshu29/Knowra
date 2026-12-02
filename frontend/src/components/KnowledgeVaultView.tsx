// Documents workspace with responsive table/rows, RBAC access controls, and 4-step ingestion progress
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { knowraApi, type DocumentItem, type IngestionJobItem } from '../services/api.js';
import { useAppDispatch, useAppSelector } from '../store/index.js';
import {
  removeDocumentState,
  setDocumentLoading,
  setDocuments,
  setFilterQuery,
  setUploading,
  setUploadProgress,
} from '../store/slices/documentSlice.js';
import { openAuthModal, openPermissionsModal } from '../store/slices/uiSlice.js';
import { Badge } from './ui/Badge.js';
import { Button } from './ui/Button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog.js';
import { Progress } from './ui/Progress.js';
import { Skeleton } from './ui/Skeleton.js';
import {
  BlockedIcon,
  CautionIcon,
  CheckIcon,
  DeleteIcon,
  DocumentsIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  GroundedIcon,
  ICON_STROKE,
  PermissionsIcon,
  RefreshIcon,
  RetryIcon,
  SearchIcon,
  UploadIcon,
} from './ui/icons.js';

const INGESTION_STEPS = [
  { key: 'parse', label: 'Parse', doneAt: 30, activeFrom: 0 },
  { key: 'chunk', label: 'Chunk', doneAt: 70, activeFrom: 30 },
  { key: 'embed', label: 'Embed', doneAt: 85, activeFrom: 70 },
  { key: 'index', label: 'Index', doneAt: 100, activeFrom: 85 },
] as const;

// Formats file size into crisp units
// returns: string
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

// Formats ISO timestamp using browser locale safely
// returns: string
function formatUpdatedDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

// Extracts concise uppercase extension tag from filename or MIME type
// returns: string
function getExtensionTag(filename = '', mimeType = ''): string {
  const safeName = filename || '';
  const safeMime = mimeType || '';
  const parts = safeName.split('.');
  if (parts.length > 1) {
    return parts[parts.length - 1].toUpperCase().slice(0, 6);
  }
  if (safeMime.includes('pdf')) return 'PDF';
  if (safeMime.includes('word')) return 'DOCX';
  if (safeMime.includes('csv')) return 'CSV';
  return 'TXT';
}

// Four-stage stepped ingestion tracker driven by backend worker progressPercent
// returns: React.JSX.Element
const IngestionStepper: React.FC<{ job?: IngestionJobItem | null; status: DocumentItem['status'] }> = ({
  job,
  status,
}) => {
  const pct = job?.progressPercent ?? (status === 'QUEUED' ? 5 : 15);

  return (
    <div className="mt-1.5 space-y-1.5" aria-label={`Ingestion progress ${pct}%`}>
      <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
        <span className="font-mono tabular-nums">{pct}%</span>
        {job && job.retryCount > 0 && (
          <span className="font-mono text-caution tabular-nums">
            Retry {job.retryCount}/{job.maxRetries}
          </span>
        )}
      </div>
      <div className="grid grid-cols-4 gap-1">
        {INGESTION_STEPS.map((step) => {
          const isDone = pct >= step.doneAt;
          const isActive = !isDone && pct >= step.activeFrom;
          return (
            <div key={step.key} className="space-y-1">
              <div
                className={[
                  'h-1.5 rounded-full',
                  isDone
                    ? 'bg-grounded'
                    : isActive
                      ? 'bg-accent'
                      : 'bg-surface-sunken border border-border',
                ].join(' ')}
              />
              <div
                className={[
                  'text-[10px] font-medium truncate',
                  isDone ? 'text-grounded' : isActive ? 'text-fg' : 'text-fg-subtle',
                ].join(' ')}
              >
                {step.label}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// Documents workbench listing tenant knowledge sources, pipeline steppers, and access controls
// returns: React.JSX.Element
export const KnowledgeVaultView: React.FC = () => {
  const dispatch = useAppDispatch();
  const { isAuthenticated } = useAppSelector((state) => state.auth);
  const { documents, isLoading, isUploading, uploadProgress, filterQuery } = useAppSelector(
    (state) => state.document
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadFeedback, setUploadFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [selectedErrorDoc, setSelectedErrorDoc] = useState<DocumentItem | null>(null);
  const [jobsByDocId, setJobsByDocId] = useState<Record<string, IngestionJobItem>>({});

  const loadDocuments = useCallback(() => {
    if (!isAuthenticated) return;
    setLoadError(null);
    dispatch(setDocumentLoading(true));
    knowraApi
      .getDocuments()
      .then((docs) => dispatch(setDocuments(docs)))
      .catch((err) => {
        console.error('Failed to load documents:', err);
        setLoadError('Could not load documents from backend.');
      })
      .finally(() => dispatch(setDocumentLoading(false)));
  }, [isAuthenticated, dispatch]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    knowraApi
      .getDocuments()
      .then((docs) => {
        if (cancelled) return;
        setLoadError(null);
        dispatch(setDocuments(docs));
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load documents:', err);
        setLoadError('Could not load documents from backend.');
      })
      .finally(() => {
        if (!cancelled) dispatch(setDocumentLoading(false));
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, dispatch]);

  // Polls both list and single-document ingestionJobs progressPercent while jobs are queued or running
  useEffect(() => {
    const activeDocs = documents.filter(
      (d) => d.status === 'PROCESSING' || d.status === 'QUEUED'
    );
    if (activeDocs.length === 0 || !isAuthenticated) return;

    const pollProgress = async () => {
      try {
        const [docs, ...details] = await Promise.all([
          knowraApi.getDocuments(),
          ...activeDocs.slice(0, 6).map((d) => knowraApi.getDocument(d.id).catch(() => null)),
        ]);
        dispatch(setDocuments(docs));

        const nextJobs: Record<string, IngestionJobItem> = {};
        for (const res of details) {
          const jobs = res?.document?.ingestionJobs;
          if (res?.document?.id && jobs && jobs.length > 0) {
            const latest = [...jobs].sort(
              (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
            )[0];
            nextJobs[res.document.id] = latest;
          }
        }
        if (Object.keys(nextJobs).length > 0) {
          setJobsByDocId((prev) => ({ ...prev, ...nextJobs }));
        }
      } catch (err) {
        console.error('Polling ingestion progress failed:', err);
      }
    };

    void pollProgress();
    const intervalId = setInterval(() => {
      void pollProgress();
    }, 2000);

    return () => clearInterval(intervalId);
  }, [documents, isAuthenticated, dispatch]);

  const handleUploadFile = async (file: File) => {
    if (!isAuthenticated) {
      dispatch(openAuthModal('login'));
      return;
    }

    dispatch(setUploading(true));
    dispatch(setUploadProgress(0));
    setUploadFeedback(null);

    try {
      const res = await knowraApi.uploadDocument(file, (percent) => {
        dispatch(setUploadProgress(percent));
      });
      setUploadFeedback({
        type: 'success',
        message: `Queued "${file.name}" (${res.status || 'QUEUED'}).`,
      });
      loadDocuments();
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })
        ?.response?.data;
      setUploadFeedback({
        type: 'error',
        message: msg?.message || msg?.error || 'Upload failed. Check file format and size.',
      });
    } finally {
      dispatch(setUploading(false));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void handleUploadFile(e.dataTransfer.files[0]);
    }
  };

  const handleDeleteDoc = async (doc: DocumentItem) => {
    if (!window.confirm(`Delete "${doc.title}" and all indexed chunks?`)) return;
    try {
      await knowraApi.deleteDocument(doc.id);
      dispatch(removeDocumentState(doc.id));
      if (selectedErrorDoc?.id === doc.id) {
        setSelectedErrorDoc(null);
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setUploadFeedback({
        type: 'error',
        message: msg || 'Unauthorized to delete this document.',
      });
    }
  };

  const filteredDocuments = useMemo(() => {
    const q = filterQuery.toLowerCase();
    return documents.filter(
      (d) => (d.title || '').toLowerCase().includes(q) || (d.filename || '').toLowerCase().includes(q)
    );
  }, [documents, filterQuery]);

  const renderTypeIcon = (mime = '') => {
    if ((mime || '').includes('csv')) {
      return (
        <FileSpreadsheetIcon
          size={16}
          strokeWidth={ICON_STROKE}
          className="text-grounded shrink-0"
          aria-hidden="true"
        />
      );
    }
    return (
      <FileTextIcon
        size={16}
        strokeWidth={ICON_STROKE}
        className="text-fg-muted shrink-0"
        aria-hidden="true"
      />
    );
  };

  const renderStatusCell = (doc: DocumentItem) => {
    if (doc.status === 'READY') {
      return (
        <Badge variant="grounded">
          <GroundedIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
          <span>Ready</span>
        </Badge>
      );
    }
    if (doc.status === 'PROCESSING' || doc.status === 'QUEUED') {
      return (
        <div className="min-w-[160px]">
          <Badge variant="caution">
            <CautionIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>{doc.status === 'QUEUED' ? 'Queued' : 'Processing'}</span>
          </Badge>
          <IngestionStepper job={jobsByDocId[doc.id]} status={doc.status} />
        </div>
      );
    }
    if (doc.status === 'ERROR') {
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="blocked">
              <BlockedIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Failed</span>
            </Badge>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedErrorDoc(doc)}
            >
              Inspect error
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <RetryIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
              <span>Re-upload</span>
            </Button>
          </div>
          {doc.errorMessage && (
            <p className="max-w-[260px] truncate text-xs text-blocked" title={doc.errorMessage}>
              {doc.errorMessage}
            </p>
          )}
        </div>
      );
    }
    return <Badge variant="neutral">{doc.status}</Badge>;
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-fg">
            Documents
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Upload files for parent-child chunking, SHA-256 deduplication, and RBAC permission control.
          </p>
        </div>

        <Button
          variant="secondary"
          size="md"
          onClick={loadDocuments}
          disabled={isLoading}
        >
          <RefreshIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Compact Keyboard-Accessible Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={[
          'rounded-lg border border-dashed px-4 py-5 sm:px-6 transition-colors duration-150',
          dragOver
            ? 'border-accent bg-accent-subtle'
            : 'border-border-strong bg-surface',
        ].join(' ')}
      >
        <input
          ref={fileInputRef}
          type="file"
          id="vault-file-upload"
          accept=".pdf,.docx,.csv,.txt,.md"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void handleUploadFile(e.target.files[0]);
              e.target.value = '';
            }
          }}
          className="sr-only"
        />

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-border bg-surface-sunken text-accent">
              <UploadIcon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-fg">
                Drop a file here or upload from disk
              </h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                Supported formats: PDF, DOCX, CSV, Markdown, TXT. Files are scanned for magic bytes before indexing.
              </p>
            </div>
          </div>

          <Button
            variant="primary"
            size="md"
            loading={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 w-full sm:w-auto"
          >
            <UploadIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>{isUploading ? `Uploading ${uploadProgress}%…` : 'Select file'}</span>
          </Button>
        </div>

        {isUploading && (
          <div className="mt-4 space-y-1">
            <Progress value={uploadProgress} aria-label="File upload progress" />
          </div>
        )}

        {uploadFeedback && (
          <div
            role={uploadFeedback.type === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={[
              'mt-4 flex items-center gap-2 rounded-md border px-3 py-2 text-xs',
              uploadFeedback.type === 'error'
                ? 'border-blocked/35 bg-blocked-bg text-blocked'
                : 'border-grounded/35 bg-grounded-bg text-grounded',
            ].join(' ')}
          >
            {uploadFeedback.type === 'error' ? (
              <BlockedIcon size={15} strokeWidth={ICON_STROKE} className="shrink-0" aria-hidden="true" />
            ) : (
              <CheckIcon size={15} strokeWidth={ICON_STROKE} className="shrink-0" aria-hidden="true" />
            )}
            <span>{uploadFeedback.message}</span>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-sm">
          <label htmlFor="doc-search-input" className="sr-only">
            Filter documents
          </label>
          <SearchIcon
            size={15}
            strokeWidth={ICON_STROKE}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle"
            aria-hidden="true"
          />
          <input
            id="doc-search-input"
            type="text"
            autoComplete="off"
            placeholder="Filter by title or filename…"
            value={filterQuery}
            onChange={(e) => dispatch(setFilterQuery(e.target.value))}
            className="w-full min-h-[44px] md:min-h-[38px] rounded-md border border-border bg-surface pl-9 pr-3 py-1.5 text-base md:text-sm text-fg placeholder:text-fg-subtle focus-visible:outline-2 focus-visible:outline-accent"
          />
        </div>
        <div className="font-mono text-xs text-fg-muted tabular-nums">
          {filteredDocuments.length} {filteredDocuments.length === 1 ? 'document' : 'documents'}
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-md border border-blocked/35 bg-blocked-bg px-4 py-3 text-xs text-blocked"
        >
          <span>{loadError}</span>
          <Button variant="secondary" size="sm" onClick={loadDocuments}>
            <RetryIcon size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {/* Loading Skeletons */}
      {isLoading && documents.length === 0 ? (
        <div className="space-y-2 rounded-lg border border-border bg-surface p-4" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface px-6 py-12 text-center">
          <span className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-md border border-border bg-surface-sunken text-fg-muted">
            <DocumentsIcon size={20} strokeWidth={ICON_STROKE} aria-hidden="true" />
          </span>
          <h3 className="text-base font-semibold text-fg">
            {filterQuery ? 'No matching documents' : 'No documents uploaded yet'}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-fg-muted">
            {filterQuery
              ? 'Clear the filter or upload a new file above.'
              : 'Upload a PDF, DOCX, CSV, Markdown, or TXT document to build your tenant index.'}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop / Tablet Table (768px+) */}
          <div className="hidden md:block overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border bg-surface-sunken text-xs font-medium text-fg-subtle">
                <tr>
                  <th className="px-4 py-2.5">Name</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Access</th>
                  <th className="px-4 py-2.5">Updated</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredDocuments.map((doc) => {
                  const ext = getExtensionTag(doc.filename, doc.mimeType);
                  return (
                    <tr key={doc.id} className="hover:bg-surface-hover/50 transition-colors">
                      <td className="px-4 py-3 max-w-[280px]">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="mt-0.5">{renderTypeIcon(doc.mimeType)}</span>
                          <div className="min-w-0">
                            <div className="truncate font-medium text-fg" title={doc.title}>
                              {doc.title}
                            </div>
                            <div className="truncate font-mono text-xs text-fg-subtle" title={doc.filename}>
                              {doc.filename}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="neutral" className="font-mono">
                            {ext}
                          </Badge>
                          <span className="font-mono text-xs text-fg-muted tabular-nums">
                            {formatBytes(doc.fileSizeBytes)}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3 align-top">{renderStatusCell(doc)}</td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <Badge variant={doc.isPublicWithinTenant ? 'neutral' : 'caution'}>
                          {doc.isPublicWithinTenant ? 'Tenant public' : 'Restricted RBAC'}
                        </Badge>
                      </td>

                      <td className="px-4 py-3 font-mono text-xs text-fg-muted tabular-nums whitespace-nowrap">
                        {formatUpdatedDate(doc.updatedAt || doc.createdAt)}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              dispatch(openPermissionsModal({ docId: doc.id, title: doc.title }))
                            }
                            aria-label={`Manage permissions for ${doc.title}`}
                          >
                            <PermissionsIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                            <span>Access</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteDoc(doc)}
                            aria-label={`Delete ${doc.title}`}
                            className="text-blocked hover:bg-blocked-bg hover:text-blocked"
                          >
                            <DeleteIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Rows (< 768px) */}
          <div className="md:hidden divide-y divide-border rounded-lg border border-border bg-surface">
            {filteredDocuments.map((doc) => {
              const ext = getExtensionTag(doc.filename, doc.mimeType);
              return (
                <div key={doc.id} className="space-y-3 p-4">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="mt-0.5">{renderTypeIcon(doc.mimeType)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-fg">{doc.title}</div>
                      <div className="truncate font-mono text-xs text-fg-subtle">{doc.filename}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="neutral" className="font-mono">
                      {ext}
                    </Badge>
                    <Badge variant={doc.isPublicWithinTenant ? 'neutral' : 'caution'}>
                      {doc.isPublicWithinTenant ? 'Tenant public' : 'Restricted RBAC'}
                    </Badge>
                    <span className="font-mono text-xs text-fg-muted tabular-nums">
                      {formatBytes(doc.fileSizeBytes)}
                    </span>
                  </div>

                  <div>{renderStatusCell(doc)}</div>

                  <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
                    <span className="font-mono text-[11px] text-fg-subtle tabular-nums">
                      {formatUpdatedDate(doc.updatedAt || doc.createdAt)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() =>
                          dispatch(openPermissionsModal({ docId: doc.id, title: doc.title }))
                        }
                      >
                        <PermissionsIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        <span>Access</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDeleteDoc(doc)}
                        aria-label={`Delete ${doc.title}`}
                        className="text-blocked hover:bg-blocked-bg hover:text-blocked"
                      >
                        <DeleteIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Error Diagnostic Dialog */}
      <Dialog
        open={Boolean(selectedErrorDoc)}
        onOpenChange={(open) => {
          if (!open) setSelectedErrorDoc(null);
        }}
      >
        <DialogContent
          variant="responsive-sheet"
          closeLabel="Close error details"
          className="md:max-w-[560px]"
        >
          {selectedErrorDoc && (
            <>
              <div className="flex items-start gap-3 pr-8">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-blocked/35 bg-blocked-bg text-blocked">
                  <BlockedIcon size={18} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <DialogTitle className="font-display text-lg font-bold text-fg">
                    Ingestion failure details
                  </DialogTitle>
                  <DialogDescription className="truncate font-mono text-xs text-fg-muted">
                    {selectedErrorDoc.filename}
                  </DialogDescription>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                <div className="rounded-md border border-border bg-surface-sunken px-3 py-2 font-mono text-xs text-fg-muted break-all">
                  doc:{selectedErrorDoc.id}
                </div>

                <div>
                  <h3 className="mb-1 text-xs font-medium text-fg-subtle">
                    Worker exception log
                  </h3>
                  <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-blocked/35 bg-surface-sunken p-3 font-mono text-xs text-blocked">
                    {selectedErrorDoc.errorMessage || 'Unknown ingestion error occurred.'}
                  </pre>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <Button variant="secondary" size="md" onClick={() => setSelectedErrorDoc(null)}>
                  Close
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    setSelectedErrorDoc(null);
                    fileInputRef.current?.click();
                  }}
                >
                  <RetryIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Re-upload file</span>
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
