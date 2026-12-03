// Grounded Q&A workbench with collapsible history, smart scroll, SSE streaming popover, and citation verification
import React, { useEffect, useRef, useState } from 'react';
import { KnowraMark } from '../assets/brand/KnowraMark.js';
import { knowraApi, type CitationItem, type DocumentItem } from '../services/api.js';
import { useAppDispatch, useAppSelector } from '../store/index.js';
import {
  addMessage,
  appendStreamToken,
  finalizeStream,
  openEvidenceDrawer,
  setActiveConversationId,
  setConversations,
  setMessages,
  setStreamCitations,
  startStreaming,
} from '../store/slices/chatSlice.js';
import { openAuthModal } from '../store/slices/uiSlice.js';
import { Badge } from './ui/Badge.js';
import { Button } from './ui/Button.js';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/DropdownMenu.js';
import { Progress } from './ui/Progress.js';
import { Skeleton } from './ui/Skeleton.js';
import { Switch } from './ui/Switch.js';
import {
  AskIcon,
  BlockedIcon,
  CautionIcon,
  DeleteIcon,
  GroundedIcon,
  ICON_STROKE,
  NewChatIcon,
  RetryIcon,
  SendIcon,
  SettingsIcon,
  SidebarToggleIcon,
} from './ui/icons.js';

const EXAMPLE_PROMPTS = [
  'What is our company policy on remote work stipends and travel approvals?',
  'How does the Kubernetes cluster handle rolling deploys and automatic rollback?',
  'Summarize quarterly executive bonus eligibility rules in the handbook.',
];

// Creates unique client-side message identifier outside render phase
// returns: string
function createMessageId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

// Resolves display chip number from backend citationTag (e.g. "[Evidence 2]" -> "2")
// returns: string
function getCitationChipNumber(citation: CitationItem, fallbackIdx: number): string {
  const match = /\[Evidence\s+(\d+)\]/i.exec(citation.citationTag || '');
  return match ? match[1] : String(fallbackIdx + 1);
}

// Parses inline bold syntax and [Evidence N] markers into accessible superscript chips
// returns: React.ReactNode
function renderInlineMarkdown(text: string): React.ReactNode {
  const boldParts = text.split(/(\*\*[^*]+\*\*)/g);
  return boldParts.map((part, pIdx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={pIdx} className="font-semibold text-fg">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const evidenceParts = part.split(/(\[Evidence\s+\d+\])/gi);
    return evidenceParts.map((subPart, sIdx) => {
      const match = /^\[Evidence\s+(\d+)\]$/i.exec(subPart);
      if (match) {
        return (
          <sup
            key={sIdx}
            className="mx-0.5 inline-flex items-center justify-center rounded border border-accent/35 bg-accent-subtle px-1 py-0.5 font-mono text-[10px] leading-none font-semibold text-accent tabular-nums"
          >
            {match[1]}
          </sup>
        );
      }
      return subPart;
    });
  });
}

// Converts markdown blocks into structured typographic React nodes capped to readable measure
// returns: React.ReactNode
function renderFormattedMarkdown(rawText: string): React.ReactNode {
  if (!rawText) return null;
  const lines = rawText.split('\n');

  return lines.map((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('#### ')) {
      return (
        <h4 key={idx} className="mt-3 mb-1.5 text-sm font-semibold text-fg">
          {renderInlineMarkdown(trimmed.slice(5))}
        </h4>
      );
    }
    if (trimmed.startsWith('### ')) {
      return (
        <h3 key={idx} className="mt-4 mb-1.5 border-b border-border pb-1 text-base font-semibold text-fg">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h2 key={idx} className="mt-4 mb-2 text-lg font-semibold text-fg">
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>
      );
    }
    if (trimmed === '---') {
      return <hr key={idx} className="my-3 border-border" />;
    }
    if (trimmed.startsWith('* ') || trimmed.startsWith('- ')) {
      return (
        <div key={idx} className="mb-1.5 flex items-start gap-2 pl-2">
          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-sm leading-relaxed text-fg">
            {renderInlineMarkdown(trimmed.slice(2))}
          </div>
        </div>
      );
    }
    if (!trimmed) {
      return <div key={idx} className="h-2" />;
    }
    return (
      <p key={idx} className="mb-2 text-sm leading-relaxed text-fg last:mb-0">
        {renderInlineMarkdown(line)}
      </p>
    );
  });
}

// Computes user initials for message attribution
// returns: string
function getInitials(fullName?: string | null, email?: string | null): string {
  const source = (fullName || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

// Ask workbench implementing 100dvh fluid layout, responsive history drawer, and verification telemetry
// returns: React.JSX.Element
export const NeuralChatView: React.FC = () => {
  const dispatch = useAppDispatch();
  const { isAuthenticated, user } = useAppSelector((state) => state.auth);
  const {
    conversations,
    activeConversationId,
    messages,
    isStreaming,
    streamingText,
    streamingCitations,
  } = useAppSelector((state) => state.chat);

  const [inputQuery, setInputQuery] = useState('');
  const [useStreaming, setUseStreaming] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastFailedQuery, setLastFailedQuery] = useState<string | null>(null);
  const [availableDocs, setAvailableDocs] = useState<DocumentItem[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('all');

  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);

  const userInitials = getInitials(user?.fullName, user?.email);

  const handleScrollViewport = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isAtBottomRef.current = distanceFromBottom < 64;
  };

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !isAtBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, streamingText]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    Promise.all([knowraApi.getConversations(), knowraApi.getDocuments()])
      .then(([convs, docs]) => {
        if (cancelled) return;
        dispatch(setConversations(convs));
        setAvailableDocs(docs.filter((d) => d.status === 'READY'));
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Failed to load workspace chat context:', err);
        setChatError('Could not load conversation history. Try refreshing.');
      })
      .finally(() => {
        if (!cancelled) setIsHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, dispatch]);

  const handleSelectConversation = async (convId: string) => {
    setChatError(null);
    dispatch(setActiveConversationId(convId));
    setMobileHistoryOpen(false);
    try {
      const data = await knowraApi.getConversation(convId);
      dispatch(setMessages(data.messages || []));
      isAtBottomRef.current = true;
    } catch (err) {
      console.error('Failed to load conversation messages:', err);
      setChatError('Failed to load conversation thread.');
    }
  };

  const handleNewInvestigation = () => {
    setChatError(null);
    dispatch(setActiveConversationId(null));
    dispatch(setMessages([]));
    setMobileHistoryOpen(false);
  };

  const handleDeleteConversation = async (e: React.MouseEvent, convId: string) => {
    e.stopPropagation();
    try {
      await knowraApi.deleteConversation(convId);
      dispatch(setConversations(conversations.filter((c) => c.id !== convId)));
      if (activeConversationId === convId) {
        handleNewInvestigation();
      }
    } catch (err) {
      console.error('Failed to delete conversation:', err);
      setChatError('Could not delete conversation.');
    }
  };

  const handleSendQuery = async (queryText?: string) => {
    const textToSend = (queryText ?? inputQuery).trim();
    if (!textToSend || isSubmitting || isStreaming) return;

    if (!isAuthenticated) {
      dispatch(openAuthModal('login'));
      return;
    }

    const docIdToSend = selectedDocId !== 'all' ? selectedDocId : undefined;
    setInputQuery('');
    setChatError(null);
    setLastFailedQuery(null);
    setIsSubmitting(true);
    isAtBottomRef.current = true;

    dispatch(
      addMessage({
        id: createMessageId('user'),
        conversationId: activeConversationId || '',
        role: 'user',
        content: textToSend,
        createdAt: new Date().toISOString(),
      })
    );

    if (useStreaming) {
      dispatch(startStreaming());
      try {
        await knowraApi.streamQuery(
          textToSend,
          activeConversationId || undefined,
          {
            onToken: (token) => {
              dispatch(appendStreamToken(token));
            },
            onCitations: (citations, score, _isGrounded, warning, verifiedAnswer, isSecurityFlagged) => {
              dispatch(
                setStreamCitations({
                  citations,
                  groundingScore: score,
                  warning,
                  verifiedAnswer,
                  isSecurityFlagged,
                })
              );
            },
            onDone: (newConvId) => {
              dispatch(
                finalizeStream({
                  id: createMessageId('asst'),
                  conversationId: newConvId,
                })
              );
              if (!activeConversationId && newConvId) {
                dispatch(setActiveConversationId(newConvId));
                knowraApi.getConversations().then((c) => dispatch(setConversations(c))).catch(() => {});
              }
              setIsSubmitting(false);
            },
            onError: (errMsg) => {
              dispatch(setStreamCitations({ citations: [], groundingScore: 0, warning: errMsg }));
              dispatch(appendStreamToken(`\n\nStream interrupted: ${errMsg}`));
              dispatch(
                finalizeStream({
                  id: createMessageId('asst'),
                  conversationId: activeConversationId || '',
                })
              );
              setChatError(errMsg);
              setLastFailedQuery(textToSend);
              setIsSubmitting(false);
            },
          },
          docIdToSend
        );
      } catch (err: unknown) {
        console.error('Streaming request failed:', err);
        dispatch(
          setStreamCitations({
            citations: [],
            groundingScore: 0,
            warning: 'Network connection error',
          })
        );
        dispatch(appendStreamToken('\n\nNetwork error while streaming response.'));
        dispatch(
          finalizeStream({
            id: createMessageId('asst'),
            conversationId: activeConversationId || '',
          })
        );
        setChatError('Connection dropped while streaming. Retry your question.');
        setLastFailedQuery(textToSend);
        setIsSubmitting(false);
      }
    } else {
      try {
        const response = await knowraApi.querySync(
          textToSend,
          activeConversationId || undefined,
          docIdToSend
        );
        dispatch(
          addMessage({
            id: createMessageId('asst'),
            conversationId: response.conversationId,
            role: 'assistant',
            content: response.answer,
            citations: response.citations,
            metadata: {
              groundingScore: response.groundingScore,
              groundingWarning: response.groundingWarning,
              isSecurityFlagged: response.isSecurityFlagged,
            },
            createdAt: new Date().toISOString(),
          })
        );
        if (!activeConversationId && response.conversationId) {
          dispatch(setActiveConversationId(response.conversationId));
          knowraApi.getConversations().then((c) => dispatch(setConversations(c))).catch(() => {});
        }
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { message?: string; error?: string } } })
          ?.response?.data;
        setChatError(msg?.message || msg?.error || 'Query failed. Please retry.');
        setLastFailedQuery(textToSend);
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  // Renders conversation list inside both desktop sidebar and mobile sheet
  const renderHistoryList = () => (
    <div className="flex h-full flex-col">
      <div className="border-b border-border p-3">
        <Button
          variant="primary"
          size="md"
          onClick={handleNewInvestigation}
          className="w-full justify-center"
        >
          <NewChatIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
          <span>New thread</span>
        </Button>
      </div>

      <div className="px-3 pt-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">
        History
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        {isHistoryLoading ? (
          <div className="space-y-2 p-1">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-6 text-center text-xs text-fg-muted">
            No saved threads yet. Ask a question to create one.
          </p>
        ) : (
          conversations.map((conv) => {
            const isSelected = activeConversationId === conv.id;
            return (
              <div
                key={conv.id}
                className={[
                  'group flex items-center justify-between gap-1 rounded-md border px-2 py-1 transition-colors duration-150',
                  isSelected
                    ? 'border-accent/35 bg-accent-subtle text-fg'
                    : 'border-transparent hover:bg-surface-hover text-fg-muted',
                ].join(' ')}
              >
                <button
                  type="button"
                  onClick={() => handleSelectConversation(conv.id)}
                  className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left text-xs font-medium text-inherit focus-visible:outline-2 focus-visible:outline-accent rounded cursor-pointer"
                >
                  <AskIcon
                    size={14}
                    strokeWidth={ICON_STROKE}
                    className={isSelected ? 'text-accent shrink-0' : 'text-fg-subtle shrink-0'}
                    aria-hidden="true"
                  />
                  <span className="truncate">{conv.title || 'Untitled thread'}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => handleDeleteConversation(e, conv.id)}
                  aria-label={`Delete thread ${conv.title || 'Untitled'}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-fg-subtle hover:bg-blocked-bg hover:text-blocked focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
                >
                  <DeleteIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div
      className={[
        'grid gap-4 h-[calc(100dvh-10rem)] md:h-[calc(100dvh-6.5rem)] min-h-[440px]',
        desktopSidebarOpen ? 'lg:grid-cols-[280px_minmax(0,1fr)]' : 'lg:grid-cols-1',
      ].join(' ')}
    >
      {/* Desktop collapsible history sidebar (1024px+) */}
      {desktopSidebarOpen && (
        <aside
          aria-label="Conversation history"
          className="hidden lg:flex flex-col overflow-hidden rounded-lg border border-border bg-surface"
        >
          {renderHistoryList()}
        </aside>
      )}

      {/* Mobile & tablet history drawer (<1024px) */}
      <Dialog open={mobileHistoryOpen} onOpenChange={setMobileHistoryOpen}>
        <DialogContent
          variant="left-drawer"
          closeLabel="Close conversation history"
          className="p-0"
        >
          <div className="border-b border-border px-4 py-3.5 pr-12">
            <DialogTitle className="text-sm font-semibold text-fg">
              Conversations
            </DialogTitle>
            <DialogDescription className="text-xs text-fg-muted">
              Select a previous thread or start a new one.
            </DialogDescription>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden">{renderHistoryList()}</div>
        </DialogContent>
      </Dialog>

      {/* Main Chat Canvas */}
      <section className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface">
        {/* Workbench Subheader */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2 sm:px-4">
          <div className="flex items-center gap-2 min-w-0">
            <div className="lg:hidden">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setMobileHistoryOpen(true)}
                aria-label="Open conversation history"
              >
                <SidebarToggleIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>History</span>
              </Button>
            </div>

            <div className="hidden lg:block">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDesktopSidebarOpen((prev) => !prev)}
                aria-label={desktopSidebarOpen ? 'Collapse history sidebar' : 'Expand history sidebar'}
                aria-expanded={desktopSidebarOpen}
              >
                <SidebarToggleIcon size={15} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span>{desktopSidebarOpen ? 'Hide history' : 'History'}</span>
              </Button>
            </div>

            <span className="hidden sm:inline text-xs text-fg-subtle truncate">
              {selectedDocId === 'all'
                ? `Searching all ${availableDocs.length} ready documents`
                : 'Scoped to selected document'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" aria-label="Query settings">
                  <SettingsIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>{useStreaming ? 'Streaming' : 'Standard'}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 p-2">
                <DropdownMenuLabel className="px-2 py-1 text-xs font-semibold text-fg">
                  Response delivery
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="flex items-center justify-between gap-3 px-2 py-2">
                  <label htmlFor="sse-stream-switch" className="text-xs text-fg cursor-pointer">
                    <span className="block font-medium">Token streaming (SSE)</span>
                    <span className="block text-[11px] text-fg-muted">
                      Stream tokens before citation checks
                    </span>
                  </label>
                  <Switch
                    id="sse-stream-switch"
                    checked={useStreaming}
                    onCheckedChange={setUseStreaming}
                  />
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Scrollable Message Canvas */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScrollViewport}
          className="flex-1 overflow-y-auto px-3 py-4 sm:px-6 sm:py-6 space-y-6"
        >
          {chatError && (
            <div
              role="alert"
              className="mx-auto flex max-w-[72ch] items-center justify-between gap-3 rounded-md border border-blocked/35 bg-blocked-bg px-3.5 py-2.5 text-xs text-blocked"
            >
              <div className="flex items-center gap-2 min-w-0">
                <BlockedIcon size={15} strokeWidth={ICON_STROKE} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{chatError}</span>
              </div>
              {lastFailedQuery && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handleSendQuery(lastFailedQuery)}
                >
                  <RetryIcon size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              )}
            </div>
          )}

          {messages.length === 0 && !isStreaming ? (
            <div className="mx-auto flex max-w-[60ch] flex-col justify-center py-6 sm:py-12">
              <div className="flex items-center gap-2.5 text-accent mb-3">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface-sunken">
                  <KnowraMark size={18} />
                </span>
                <span className="font-mono text-xs font-medium text-fg-muted">
                  Hybrid RRF (k=60) + Citation Verification
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-fg text-balance">
                Ask across tenant documents
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                Every claim is checked against retrieved parent sections with numerical verification
                and role-based access enforcement.
              </p>

              <div className="mt-6 overflow-hidden rounded-lg border border-border bg-surface-sunken divide-y divide-border">
                {EXAMPLE_PROMPTS.map((promptText, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendQuery(promptText)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm text-fg hover:bg-surface-hover transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
                  >
                    <span className="min-w-0 flex-1">{promptText}</span>
                    <SendIcon
                      size={15}
                      strokeWidth={ICON_STROKE}
                      className="rotate-45 text-fg-subtle shrink-0"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[72ch] space-y-6">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isSecurityBlocked = Boolean(msg.metadata?.isSecurityFlagged);
                const groundingScore =
                  typeof msg.metadata?.groundingScore === 'number'
                    ? msg.metadata.groundingScore
                    : null;
                const scorePct =
                  groundingScore !== null ? Math.round(groundingScore * 100) : null;
                const isVerified = !isSecurityBlocked && groundingScore !== null && groundingScore >= 0.6;

                return (
                  <article key={msg.id} className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-fg-subtle">
                      {isUser ? (
                        <>
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-surface-sunken border border-border font-mono text-[10px] font-semibold text-fg">
                            {userInitials}
                          </span>
                          <span className="font-medium text-fg-muted">You</span>
                        </>
                      ) : (
                        <>
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-border bg-surface-sunken text-accent">
                            <KnowraMark size={13} />
                          </span>
                          <span className="font-medium text-fg">Knowra</span>
                        </>
                      )}
                    </div>

                    <div
                      className={[
                        'rounded-lg border px-4 py-3.5 max-w-[72ch]',
                        isUser
                          ? 'border-accent/30 bg-accent-subtle text-fg'
                          : 'border-border bg-surface-sunken text-fg',
                      ].join(' ')}
                    >
                      {isUser ? (
                        <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                          {msg.content}
                        </div>
                      ) : (
                        <div className="break-words">{renderFormattedMarkdown(msg.content)}</div>
                      )}

                      {!isUser && (groundingScore !== null || isSecurityBlocked || (msg.citations && msg.citations.length > 0)) && (
                        <div className="mt-4 space-y-3 border-t border-border pt-3">
                          {(groundingScore !== null && scorePct !== null) || isSecurityBlocked ? (
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {!isSecurityBlocked && groundingScore !== null && scorePct !== null ? (
                                <div className="flex items-center gap-2 min-w-[180px] flex-1 max-w-xs">
                                  <span className="text-[11px] font-medium text-fg-muted">
                                    Grounding
                                  </span>
                                  <Progress
                                    value={scorePct}
                                    className="h-1.5 flex-1"
                                    indicatorClassName={
                                      isVerified ? 'bg-grounded' : 'bg-caution'
                                    }
                                  />
                                  <span className="font-mono text-xs font-semibold text-fg tabular-nums">
                                    {scorePct}%
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[11px] font-medium text-blocked">
                                  Input blocked by guardrails
                                </span>
                              )}
                              <Badge variant={isSecurityBlocked ? 'blocked' : isVerified ? 'grounded' : 'caution'}>
                                {isSecurityBlocked ? (
                                  <BlockedIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                ) : isVerified ? (
                                  <GroundedIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                ) : (
                                  <CautionIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
                                )}
                                <span>
                                  {isSecurityBlocked
                                    ? 'Blocked'
                                    : isVerified
                                      ? 'Verified'
                                      : 'Partial grounding'}
                                </span>
                              </Badge>
                            </div>
                          ) : null}

                          {msg.citations && msg.citations.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {msg.citations.map((citation, cIdx) => (
                                <button
                                  key={cIdx}
                                  type="button"
                                  onClick={() => dispatch(openEvidenceDrawer(citation))}
                                  className="inline-flex min-h-[36px] md:min-h-[28px] items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-fg hover:border-accent hover:text-accent transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-accent cursor-pointer"
                                >
                                  <sup className="font-mono text-[10px] font-semibold text-accent tabular-nums">
                                    {getCitationChipNumber(citation, cIdx)}
                                  </sup>
                                  <span className="max-w-[180px] truncate font-medium">
                                    {citation.documentTitle || 'Source document'}
                                  </span>
                                  {citation.pageNumber !== null && citation.pageNumber !== undefined && (
                                    <span className="font-mono text-[11px] text-fg-subtle tabular-nums">
                                      p.{citation.pageNumber}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}

              {isStreaming && (
                <article
                  aria-live="polite"
                  aria-label="Streaming response"
                  className="space-y-2"
                >
                  <div className="flex items-center gap-2 text-xs text-fg-subtle">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-border bg-surface-sunken text-accent">
                      <KnowraMark size={13} />
                    </span>
                    <span className="font-medium text-fg">Knowra — retrieving & streaming…</span>
                  </div>

                  <div className="rounded-lg border border-accent/40 bg-surface-sunken px-4 py-3.5 max-w-[72ch]">
                    <div className="break-words">
                      {renderFormattedMarkdown(streamingText)}
                      <span className="streaming-caret" aria-hidden="true" />
                    </div>

                    {streamingCitations.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
                        {streamingCitations.map((citation, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => dispatch(openEvidenceDrawer(citation))}
                            className="inline-flex min-h-[36px] md:min-h-[28px] items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-fg hover:border-accent cursor-pointer"
                          >
                            <sup className="font-mono text-[10px] font-semibold text-accent tabular-nums">
                              {getCitationChipNumber(citation, idx)}
                            </sup>
                            <span className="max-w-[180px] truncate">{citation.documentTitle}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              )}
            </div>
          )}
        </div>

        {/* Sticky Composer */}
        <div className="shrink-0 border-t border-border bg-surface p-3 sm:px-4 sm:py-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendQuery();
            }}
            className="mx-auto flex max-w-[72ch] flex-col gap-2"
          >
            {availableDocs.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="doc-scope-select" className="text-xs font-medium text-fg-subtle shrink-0">
                  Scope:
                </label>
                <select
                  id="doc-scope-select"
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="min-h-[34px] max-w-full sm:max-w-[300px] truncate rounded-md border border-border bg-surface-sunken px-2.5 py-1 text-xs text-fg focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <option value="all" className="bg-surface text-fg">
                    All ready documents ({availableDocs.length})
                  </option>
                  {availableDocs.map((doc) => (
                    <option key={doc.id} value={doc.id} className="bg-surface text-fg">
                      {doc.filename}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-2">
              <label htmlFor="ask-query-input" className="sr-only">
                Ask a question grounded in your workspace documents
              </label>
              <input
                id="ask-query-input"
                type="text"
                autoComplete="off"
                value={inputQuery}
                onChange={(e) => setInputQuery(e.target.value)}
                placeholder="Ask across your tenant documents…"
                disabled={isSubmitting || isStreaming}
                className="min-h-[44px] min-w-0 flex-1 rounded-md border border-border bg-surface-sunken px-3.5 py-2 text-base text-fg placeholder:text-fg-subtle focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
              />
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={!inputQuery.trim() || isSubmitting || isStreaming}
                aria-label="Send query"
                className="shrink-0"
              >
                <SendIcon size={16} strokeWidth={ICON_STROKE} aria-hidden="true" />
                <span className="hidden sm:inline">Ask</span>
              </Button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
};
