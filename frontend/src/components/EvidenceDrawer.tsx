// Slide-over evidence inspection panel (right drawer on 1024px+, bottom sheet below)
import React, { useState } from 'react';
import { useAppDispatch, useAppSelector } from '../store/index.js';
import { closeEvidenceDrawer } from '../store/slices/chatSlice.js';
import { Badge } from './ui/Badge.js';
import { Button } from './ui/Button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog.js';
import { ScrollArea } from './ui/ScrollArea.js';
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  FileTextIcon,
  GroundedIcon,
  ICON_STROKE,
} from './ui/icons.js';

// Displays cited chunk passage, hierarchy breadcrumb, page number, and similarity provenance
// returns: React.JSX.Element
export const EvidenceDrawer: React.FC = () => {
  const dispatch = useAppDispatch();
  const { isEvidenceDrawerOpen, activeEvidence } = useAppSelector((state) => state.chat);
  const [copied, setCopied] = useState(false);

  const snippetText = activeEvidence?.sourceSnippet || activeEvidence?.snippet || '';

  const handleCopySnippet = () => {
    if (!snippetText) return;
    navigator.clipboard.writeText(snippetText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Dialog
      open={isEvidenceDrawerOpen && Boolean(activeEvidence)}
      onOpenChange={(open) => {
        if (!open) dispatch(closeEvidenceDrawer());
      }}
    >
      <DialogContent
        variant="side-sheet"
        closeLabel="Close evidence inspector"
        className="overscroll-contain"
      >
        {activeEvidence && (
          <>
            <div className="shrink-0 border-b border-border px-5 py-4 pr-14">
              <DialogTitle className="text-base font-semibold text-fg">
                Source Evidence
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-xs text-fg-muted">
                Verified chunk provenance retrieved for this claim.
              </DialogDescription>
            </div>

            <ScrollArea className="flex-1 min-h-0">
              <div className="space-y-5 p-5">
                {/* Document Metadata */}
                <section className="rounded-lg border border-border bg-surface-sunken p-4">
                  <div className="flex items-start gap-2.5">
                    <FileTextIcon
                      size={18}
                      strokeWidth={ICON_STROKE}
                      className="mt-0.5 shrink-0 text-accent"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-fg break-words">
                        {activeEvidence.documentTitle || 'Source document'}
                      </h3>
                      <p className="mt-0.5 font-mono text-[11px] text-fg-subtle truncate">
                        doc:{activeEvidence.documentId}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {activeEvidence.pageNumber !== null && activeEvidence.pageNumber !== undefined && (
                      <Badge variant="neutral">Page {activeEvidence.pageNumber}</Badge>
                    )}
                    <Badge variant="neutral" className="font-mono">
                      chunk:{(activeEvidence.chunkId || activeEvidence.documentId || '').slice(0, 8)}
                    </Badge>
                    {typeof activeEvidence.relevanceScore === 'number' && (
                      <Badge variant="grounded">
                        <GroundedIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                        <span>Score {activeEvidence.relevanceScore.toFixed(3)}</span>
                      </Badge>
                    )}
                  </div>
                </section>

                {/* Heading Path */}
                {activeEvidence.headingPath && (
                  <section>
                    <h4 className="mb-1.5 text-xs font-medium text-fg-subtle">
                      Section hierarchy
                    </h4>
                    <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-surface-sunken px-3 py-2 text-xs text-fg-muted">
                      {activeEvidence.headingPath.split('>').map((crumb, idx, arr) => (
                        <React.Fragment key={idx}>
                          <span
                            className={
                              idx === arr.length - 1 ? 'font-semibold text-fg' : 'text-fg-muted'
                            }
                          >
                            {crumb.trim()}
                          </span>
                          {idx < arr.length - 1 && (
                            <ChevronRightIcon
                              size={12}
                              strokeWidth={ICON_STROKE}
                              className="text-fg-subtle shrink-0"
                              aria-hidden="true"
                            />
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </section>
                )}

                {/* Highlighted Passage */}
                <section>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h4 className="text-xs font-medium text-fg-subtle">
                      Retrieved passage
                    </h4>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleCopySnippet}
                      aria-live="polite"
                    >
                      {copied ? (
                        <CheckIcon size={14} strokeWidth={ICON_STROKE} className="text-grounded" aria-hidden="true" />
                      ) : (
                        <CopyIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                      )}
                      <span>{copied ? 'Copied' : 'Copy snippet'}</span>
                    </Button>
                  </div>

                  <div className="rounded-md border border-border bg-surface-sunken p-4">
                    <blockquote className="rounded border border-accent/25 bg-accent-subtle px-3 py-2.5 text-sm leading-relaxed text-fg whitespace-pre-wrap break-words">
                      {snippetText || 'No passage text attached to this citation.'}
                    </blockquote>
                  </div>
                </section>

                {/* Context Expansion Summary */}
                <section className="rounded-md border border-border bg-surface p-3.5 text-xs leading-relaxed text-fg-muted">
                  <div className="font-semibold text-fg mb-1">
                    Parent-child context expansion
                  </div>
                  Vector matching runs against focused child segments, while the surrounding parent
                  section block is supplied for answer generation to preserve section boundaries
                  and tabular rows.
                </section>
              </div>
            </ScrollArea>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
