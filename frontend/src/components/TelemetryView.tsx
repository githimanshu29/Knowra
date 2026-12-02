// Retrieval evaluation snapshot dashboard with tabular metrics, stacked latency bar, and RRF table
import React, { useState } from 'react';
import { Badge } from './ui/Badge.js';
import {
  ArrowRightIcon,
  EvaluationIcon,
  GroundedIcon,
  ICON_STROKE,
} from './ui/icons.js';

interface RetrievalCandidate {
  id: string;
  chunkTitle: string;
  denseRank: number;
  sparseRank: number;
  denseScore: number;
  sparseScore: number;
  parentExpanded: boolean;
}

const SNAPSHOT_META = {
  label: 'Snapshot from rag-evaluation.test.ts & db-integration-rbac.test.ts, run on 2026-11-21',
  suiteCount: '168 passing tests across 8 Vitest suites',
  rrfK: 60,
} as const;

// 4-tile grid divides evenly across 1 (mobile), 2 (tablet), and 4 (desktop) columns without orphans
const SNAPSHOT_METRICS = [
  {
    label: 'Recall@1 (role-scoped eval)',
    value: '100%',
    detail: 'Target chunk ranked #1 across Engineering & HR integration queries',
  },
  {
    label: 'Mean Reciprocal Rank (MRR)',
    value: '1.00',
    detail: '1 / rank_first across labeled PostgreSQL integration queries',
  },
  {
    label: 'Cross-tenant & RBAC leaks',
    value: '0.0%',
    detail: 'Dual-tenant compound WHERE + ACL checks returned 0 unauthorized chunks',
  },
  {
    label: 'Safe abstention precision',
    value: '100%',
    detail: 'Zero-evidence queries abstain cleanly in rag-evaluation.test.ts',
  },
];

const LATENCY_STAGES = [
  { name: 'Query embedding', timeMs: 82, pct: 22, barClass: 'bg-accent' },
  { name: 'Hybrid Postgres (HNSW + GIN)', timeMs: 34, pct: 9, barClass: 'bg-grounded' },
  { name: 'RRF fusion (k=60)', timeMs: 4, pct: 1, barClass: 'bg-fg' },
  { name: 'Reranker stage', timeMs: 95, pct: 25, barClass: 'bg-caution' },
  { name: 'Parent chunk expansion', timeMs: 14, pct: 4, barClass: 'bg-fg-muted' },
  { name: 'LLM first token (TTFT)', timeMs: 145, pct: 39, barClass: 'bg-blocked' },
];

const SAMPLE_CANDIDATES: RetrievalCandidate[] = [
  {
    id: 'c-1',
    chunkTitle: 'Employee Stock Option Plan (ESOP) Vesting Schedule — Sec. 4.2',
    denseRank: 1,
    sparseRank: 2,
    denseScore: 0.892,
    sparseScore: 0.741,
    parentExpanded: true,
  },
  {
    id: 'c-2',
    chunkTitle: 'Corporate Governance Policy — Clause 9.1 Board Quorum',
    denseRank: 3,
    sparseRank: 1,
    denseScore: 0.764,
    sparseScore: 0.852,
    parentExpanded: true,
  },
  {
    id: 'c-3',
    chunkTitle: 'Infrastructure Runbook — PostgreSQL Connection Pool Limits',
    denseRank: 2,
    sparseRank: 5,
    denseScore: 0.811,
    sparseScore: 0.512,
    parentExpanded: false,
  },
  {
    id: 'c-4',
    chunkTitle: 'Vendor Procurement Compliance — Master Service Agreements',
    denseRank: 4,
    sparseRank: 4,
    denseScore: 0.698,
    sparseScore: 0.623,
    parentExpanded: false,
  },
];

// Computes RRF consensus score
// returns: number
function computeRrfScore(denseRank: number, sparseRank: number, k: number): number {
  return 1 / (k + denseRank) + 1 / (k + sparseRank);
}

// Retrieval evaluation snapshot dashboard with honest static labeling and tabular numerals
// returns: React.JSX.Element
export const TelemetryView: React.FC = () => {
  const [selectedCandidateId, setSelectedCandidateId] = useState<string>('c-1');

  const selectedCandidate =
    SAMPLE_CANDIDATES.find((c) => c.id === selectedCandidateId) || SAMPLE_CANDIDATES[0];
  const selectedRrfScore = computeRrfScore(
    selectedCandidate.denseRank,
    selectedCandidate.sparseRank,
    SNAPSHOT_META.rrfK
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-fg">
            Evaluation
          </h1>
          <p className="mt-1 text-sm text-fg-muted">{SNAPSHOT_META.label}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="neutral">
            <EvaluationIcon size={12} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>Static test snapshot</span>
          </Badge>
          <Badge variant="grounded" className="font-mono">
            {SNAPSHOT_META.suiteCount}
          </Badge>
        </div>
      </div>

      {/* Evenly divisible 4-column metric strip (1 / 2 / 4 cols) */}
      <section aria-label="Snapshot retrieval metrics" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {SNAPSHOT_METRICS.map((item, idx) => (
          <div key={idx} className="rounded-lg border border-border bg-surface p-4 space-y-2">
            <div className="text-xs font-medium text-fg-muted">{item.label}</div>
            <div className="font-mono text-2xl font-semibold tracking-tight text-fg tabular-nums">
              {item.value}
            </div>
            <p className="text-xs leading-relaxed text-fg-subtle">{item.detail}</p>
          </div>
        ))}
      </section>

      {/* Stacked Horizontal Latency Bar + Legend */}
      <section className="rounded-lg border border-border bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-fg">
              Pipeline latency budget (illustrative trace)
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Stage-by-stage timing breakdown from query receipt to first SSE token (~374 ms total).
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-fg tabular-nums">374 ms</span>
        </div>

        <div
          role="img"
          aria-label="Stacked horizontal latency distribution across 6 retrieval stages totaling 374ms"
          className="flex h-3.5 w-full overflow-hidden rounded-full border border-border bg-surface-sunken"
        >
          {LATENCY_STAGES.map((stage, idx) => {
            const widthVar = { '--segment-pct': `${stage.pct}%` } as React.CSSProperties;
            return (
              <div
                key={idx}
                style={widthVar}
                title={`${stage.name}: ${stage.timeMs}ms (${stage.pct}%)`}
                className={`segment-fill h-full ${stage.barClass}`}
              />
            );
          })}
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LATENCY_STAGES.map((stage, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-surface-sunken px-3 py-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-xs ${stage.barClass}`} aria-hidden="true" />
                <span className="truncate text-fg-muted">{stage.name}</span>
              </div>
              <span className="font-mono font-semibold text-fg tabular-nums shrink-0">
                {stage.timeMs} ms
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* RRF Candidate Fusion Table */}
      <section className="rounded-lg border border-border bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold text-fg">
              Reciprocal Rank Fusion (k=60) candidate scoring
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Select a candidate row to inspect its rank fusion calculation across dense HNSW and sparse PostgreSQL{' '}
              <span className="font-mono">ts_rank_cd</span>.
            </p>
          </div>
          <span className="font-mono text-xs text-fg-muted">
            1/(60 + r_dense) + 1/(60 + r_lexical)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-border bg-surface-sunken text-xs font-medium text-fg-subtle">
              <tr>
                <th className="px-4 py-2.5">Candidate chunk</th>
                <th className="px-4 py-2.5">Dense rank</th>
                <th className="px-4 py-2.5">Lexical rank</th>
                <th className="px-4 py-2.5">RRF score</th>
                <th className="px-4 py-2.5">Context</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {SAMPLE_CANDIDATES.map((cand) => {
                const rrf = computeRrfScore(cand.denseRank, cand.sparseRank, SNAPSHOT_META.rrfK);
                const isSelected = cand.id === selectedCandidateId;
                return (
                  <tr
                    key={cand.id}
                    className={
                      isSelected
                        ? 'bg-accent-subtle transition-colors'
                        : 'hover:bg-surface-hover/50 transition-colors'
                    }
                  >
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setSelectedCandidateId(cand.id)}
                        className="flex items-center gap-2 text-left text-sm font-medium text-fg focus-visible:outline-2 focus-visible:outline-accent rounded cursor-pointer"
                      >
                        <span className="font-mono text-xs text-accent shrink-0 whitespace-nowrap">{cand.id}</span>
                        <span>{cand.chunkTitle}</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fg tabular-nums whitespace-nowrap">
                      #{cand.denseRank} <span className="text-fg-subtle">({cand.denseScore.toFixed(3)})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fg tabular-nums whitespace-nowrap">
                      #{cand.sparseRank} <span className="text-fg-subtle">({cand.sparseScore.toFixed(3)})</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-fg tabular-nums whitespace-nowrap">
                      {rrf.toFixed(5)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge variant={cand.parentExpanded ? 'grounded' : 'neutral'}>
                        {cand.parentExpanded ? 'Parent expanded' : 'Leaf chunk'}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-surface-sunken px-4 py-3 sm:px-5 text-xs">
          <div className="font-mono text-fg tabular-nums">
            <span className="text-fg-subtle mr-2">{selectedCandidate.id}:</span>
            1 / (60 + {selectedCandidate.denseRank}) + 1 / (60 + {selectedCandidate.sparseRank}) ={' '}
            <strong className="text-accent">{selectedRrfScore.toFixed(5)}</strong>
          </div>
          <div className="inline-flex items-center gap-1.5 text-grounded">
            <GroundedIcon size={14} strokeWidth={ICON_STROKE} aria-hidden="true" />
            <span>Tenant isolation enforced: WHERE tenant_id = $1</span>
          </div>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-xs text-fg-muted">
        <span>PostgreSQL 16 (Neon) + pgvector HNSW + GIN tsvector</span>
        <a
          href="https://github.com/githimanshu29/Knowra"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
        >
          <span>Source repository</span>
          <ArrowRightIcon size={13} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </a>
      </footer>
    </div>
  );
};
