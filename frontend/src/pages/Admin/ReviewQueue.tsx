// src/pages/Admin/ReviewQueue.tsx
import React, { useCallback, useEffect, useState } from 'react';
import {
  reviewQueueApi,
  ReviewCase,
  ReviewCaseEvent,
  ReviewQueueListResponse,
  OfficerDecision,
} from '../../lib/api/reviewQueue.api';
import { userApi } from '../../lib/api/user.api';
import { useAuth } from '../../hooks/useAuth';
import { Badge, Button, Card } from '../../components/ui';
import { BiometricEvidence } from '../../components/common/BiometricEvidence';
import { formatDateTime } from '../../lib/date';
import { User } from '../../types';

const STATUS_BADGE: Record<string, 'warning' | 'accent' | 'safe' | 'threat' | 'neutral'> = {
  OPEN: 'warning',
  CLAIMED: 'accent',
  APPROVED: 'safe',
  REJECTED: 'threat',
  RETAKE_REQUESTED: 'warning',
};

export const ReviewQueuePanel: React.FC = () => {
  const { hasPermission } = useAuth();
  const canClaim = hasPermission('review_queue:claim');
  const canResolve = hasPermission('review_queue:resolve');
  const canListUsers = hasPermission('users:read');

  const [data, setData] = useState<ReviewQueueListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  // Users for assignment dropdown (if admin)
  const [assignableUsers, setAssignableUsers] = useState<User[]>([]);

  // Detail modal
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [caseDetail, setCaseDetail] = useState<{
    reviewCase: ReviewCase;
    history: ReviewCaseEvent[];
    evidence: any;
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [assignTarget, setAssignTarget] = useState('');
  const [decision, setDecision] = useState<OfficerDecision>('APPROVE');
  const [note, setNote] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const fetchQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await reviewQueueApi.listQueue({
        status: statusFilter || undefined,
        documentType: docTypeFilter || undefined,
        assignee: assigneeFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        page,
        limit: 15,
      });
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load review queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, docTypeFilter, assigneeFilter, startDate, endDate, page]);

  useEffect(() => {
    fetchQueue();
  }, [fetchQueue]);

  useEffect(() => {
    if (canListUsers) {
      userApi.listUsers({ limit: 50, status: 'ACTIVE' }).then((res) => {
        if (res.success && res.data) setAssignableUsers(res.data);
      }).catch(() => {});
    }
  }, [canListUsers]);

  const openCase = async (caseId: string) => {
    setSelectedCaseId(caseId);
    setDetailLoading(true);
    setError(null);
    setNote('');
    try {
      const detail = await reviewQueueApi.getCase(caseId);
      setCaseDetail(detail);
      setAssignTarget(detail.reviewCase.assigned_to || '');
    } catch (err: any) {
      setError(err.message || 'Failed to load case details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleClaim = async (caseId: string) => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await reviewQueueApi.claimCase(caseId);
      setNotice('Case claimed.');
      await fetchQueue();
      if (selectedCaseId === caseId) await openCase(caseId);
    } catch (err: any) {
      setError(err.message || 'Claim failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAssign = async () => {
    if (!selectedCaseId || !assignTarget) return;
    setActionBusy(true);
    setError(null);
    try {
      await reviewQueueApi.assignCase(selectedCaseId, assignTarget);
      setNotice('Case assigned.');
      await fetchQueue();
      await openCase(selectedCaseId);
    } catch (err: any) {
      setError(err.message || 'Assignment failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCaseId) return;
    if (note.trim().length < 3) {
      setError('Resolution note is mandatory (minimum 3 characters).');
      return;
    }
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await reviewQueueApi.resolveCase(selectedCaseId, { decision, note: note.trim() });
      setNotice(`Case resolved as ${decision}. System verdict preserved.`);
      setNote('');
      await fetchQueue();
      await openCase(selectedCaseId);
    } catch (err: any) {
      setError(err.message || 'Resolution failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const counts = data?.counts || { OPEN: 0, CLAIMED: 0, APPROVED: 0, REJECTED: 0, RETAKE_REQUESTED: 0 };
  const oldest = data?.oldestWaitingCase;
  const oldestAgeMins = oldest
    ? Math.max(0, Math.round((Date.now() - Date.parse(oldest.created_at)) / 60000))
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold font-mono text-[var(--text-1)]">Supervisor Manual Review Queue</h3>
          <p className="text-xs text-[var(--text-3)] font-mono">
            Scans flagged as REVIEW_REQUIRED, SUSPICIOUS, INCONCLUSIVE, or NEEDS_REVIEW. Officer decisions never overwrite the system verdict.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={fetchQueue}>
          Refresh Queue
        </Button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-[var(--threat)]/10 border border-[var(--threat)]/40 text-xs font-mono text-[var(--threat)] flex justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-xl bg-[var(--safe)]/10 border border-[var(--safe)]/40 text-xs font-mono text-[var(--safe)] flex justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="underline ml-3">Dismiss</button>
        </div>
      )}

      {/* Status Counts + Oldest Waiting Case */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono">
        {(['OPEN', 'CLAIMED', 'APPROVED', 'REJECTED', 'RETAKE_REQUESTED'] as const).map((st) => (
          <Card key={st} className="p-3 bg-[var(--surface-raised)]">
            <span className="text-[10px] text-[var(--text-3)] block">{st}</span>
            <span className="text-xl font-bold text-[var(--text-1)]">{counts[st] ?? 0}</span>
          </Card>
        ))}
        <Card className="p-3 bg-[var(--surface-raised)] border-[var(--border-accent)]">
          <span className="text-[10px] text-[var(--text-3)] block">OLDEST WAITING</span>
          {oldest ? (
            <>
              <span className="text-sm font-bold text-[var(--warning)] block truncate">{oldest.document_name}</span>
              <span className="text-[10px] text-[var(--text-3)]">
                {oldestAgeMins !== null ? `${oldestAgeMins}m waiting` : formatDateTime(oldest.created_at)}
              </span>
            </>
          ) : (
            <span className="text-xs text-[var(--safe)]">None waiting</span>
          )}
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs font-mono">
          <select
            aria-label="Filter queue status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
          >
            <option value="">All Statuses</option>
            <option value="OPEN">OPEN</option>
            <option value="CLAIMED">CLAIMED</option>
            <option value="APPROVED">APPROVED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="RETAKE_REQUESTED">RETAKE_REQUESTED</option>
            <option value="REVIEW_REQUIRED">System: REVIEW_REQUIRED</option>
            <option value="SUSPICIOUS">System: SUSPICIOUS</option>
            <option value="INCONCLUSIVE">System: INCONCLUSIVE</option>
            <option value="NEEDS_REVIEW">System: NEEDS_REVIEW</option>
          </select>

          <select
            aria-label="Filter document type"
            value={docTypeFilter}
            onChange={(e) => { setDocTypeFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
          >
            <option value="">All Document Types</option>
            <option value="PASSPORT">PASSPORT</option>
            <option value="VISA">VISA</option>
            <option value="NATIONAL_ID">NATIONAL_ID</option>
            <option value="DRIVING_LICENSE">DRIVING_LICENSE</option>
            <option value="PERMIT">PERMIT</option>
          </select>

          <select
            aria-label="Filter assignee"
            value={assigneeFilter}
            onChange={(e) => { setAssigneeFilter(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
          >
            <option value="">All Assignees</option>
            <option value="unassigned">Unassigned</option>
            {assignableUsers.map((u) => (
              <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
          />
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
            className="px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
          />
        </div>
      </Card>

      {/* Queue Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)] text-[var(--text-3)] uppercase text-[10px]">
              <tr>
                <th className="p-3">Document</th>
                <th className="p-3">System Verdict</th>
                <th className="p-3">Officer Decision</th>
                <th className="p-3">Queue Status</th>
                <th className="p-3">Assignee</th>
                <th className="p-3">Waiting Since</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading ? (
                <tr><td colSpan={7} className="p-6 text-center text-[var(--text-3)]">Loading queue…</td></tr>
              ) : !data?.cases.length ? (
                <tr><td colSpan={7} className="p-6 text-center text-[var(--text-3)]">No review cases match these filters.</td></tr>
              ) : (
                data.cases.map((c) => (
                  <tr key={c.id} className="hover:bg-[var(--surface-raised)]/50">
                    <td className="p-3">
                      <span className="font-bold text-[var(--text-1)] block">{c.document_name}</span>
                      <span className="text-[10px] text-[var(--text-3)]">{c.document_type} · Risk {c.overall_risk_score ?? '—'}/100</span>
                    </td>
                    <td className="p-3">
                      <Badge variant="warning" size="sm">{c.system_verdict}</Badge>
                    </td>
                    <td className="p-3">
                      {c.officer_decision ? (
                        <Badge variant={c.officer_decision === 'APPROVE' ? 'safe' : c.officer_decision === 'REJECT' ? 'threat' : 'warning'} size="sm">
                          {c.officer_decision}
                        </Badge>
                      ) : (
                        <span className="text-[var(--text-3)]">Pending</span>
                      )}
                    </td>
                    <td className="p-3">
                      <Badge variant={STATUS_BADGE[c.queue_status] || 'neutral'} size="sm">{c.queue_status}</Badge>
                    </td>
                    <td className="p-3 text-[var(--text-2)]">{c.assignee_name || 'Unassigned'}</td>
                    <td className="p-3 text-[var(--text-2)]">{formatDateTime(c.created_at)}</td>
                    <td className="p-3 text-right space-x-2">
                      {canClaim && ['OPEN', 'CLAIMED'].includes(c.queue_status) && !c.assigned_to && (
                        <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => handleClaim(c.id)}>
                          Claim
                        </Button>
                      )}
                      <Button size="sm" variant="primary" onClick={() => openCase(c.id)}>
                        Inspect
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Case Evidence & Decision Modal */}
      {selectedCaseId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <Card className="w-full max-w-4xl max-h-[90dvh] overflow-y-auto p-6 space-y-5 bg-[var(--surface)] border-[var(--border-strong)]">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <h4 className="text-sm font-bold font-mono text-[var(--text-1)]">
                  Review Case Evidence · {caseDetail?.reviewCase.document_name || selectedCaseId}
                </h4>
                <p className="text-[11px] font-mono text-[var(--text-3)]">
                  System verdict is preserved independently of the officer decision.
                </p>
              </div>
              <button onClick={() => { setSelectedCaseId(null); setCaseDetail(null); }} className="text-[var(--text-3)] hover:text-[var(--text-1)]">
                ✕
              </button>
            </div>

            {detailLoading || !caseDetail ? (
              <p className="text-xs font-mono text-[var(--text-3)]">Loading full evidence…</p>
            ) : (
              <div className="space-y-5 text-xs font-mono">
                {/* Side-by-side System Verdict vs Officer Decision */}
                <div className="grid sm:grid-cols-2 gap-4">
                  <Card className="p-4 bg-[var(--surface-raised)] space-y-1">
                    <span className="text-[10px] uppercase text-[var(--text-3)] block">System Verdict (Immutable)</span>
                    <Badge variant="warning" size="sm">{caseDetail.reviewCase.system_verdict}</Badge>
                    <p className="text-[11px] text-[var(--text-2)] pt-1">
                      Risk Score: {caseDetail.evidence.riskScore?.risk_score ?? caseDetail.reviewCase.overall_risk_score ?? 'N/A'}/100 ({caseDetail.evidence.riskScore?.risk_level ?? caseDetail.reviewCase.overall_risk_level ?? 'N/A'})
                    </p>
                  </Card>

                  <Card className="p-4 bg-[var(--surface-raised)] space-y-1">
                    <span className="text-[10px] uppercase text-[var(--text-3)] block">Officer Decision</span>
                    {caseDetail.reviewCase.officer_decision ? (
                      <>
                        <Badge variant={caseDetail.reviewCase.officer_decision === 'APPROVE' ? 'safe' : caseDetail.reviewCase.officer_decision === 'REJECT' ? 'threat' : 'warning'} size="sm">
                          {caseDetail.reviewCase.officer_decision}
                        </Badge>
                        <p className="text-[11px] text-[var(--text-2)] pt-1">{caseDetail.reviewCase.decision_note}</p>
                        <p className="text-[10px] text-[var(--text-3)]">
                          By {caseDetail.reviewCase.resolver_name || caseDetail.reviewCase.resolved_by} at {formatDateTime(caseDetail.reviewCase.resolved_at)}
                        </p>
                      </>
                    ) : (
                      <span className="text-[var(--text-3)] block pt-1">Not resolved yet ({caseDetail.reviewCase.queue_status})</span>
                    )}
                  </Card>
                </div>

                {/* Evidence Summary */}
                <div className="grid md:grid-cols-2 gap-4">
                  <Card className="p-4 bg-[var(--surface-raised)] space-y-2">
                    <span className="text-[10px] uppercase text-[var(--text-3)] block font-bold">OCR, Validation & Tampering Evidence</span>
                    <div>OCR Confidence: {caseDetail.evidence.extraction?.confidence_score ?? 'N/A'}</div>
                    <div>Tampering Outcome: {caseDetail.evidence.tampering?.analysis_metadata?.tamperingOutcome || caseDetail.evidence.tampering?.status || 'N/A'}</div>
                    <div>Tampering Score: {caseDetail.evidence.tampering?.overall_tampering_score ?? 'N/A'}</div>
                    <div>Risk Explanation: {caseDetail.evidence.riskScore?.explanation || caseDetail.reviewCase.screening_summary || 'N/A'}</div>
                  </Card>
                  <Card className="p-4 bg-[var(--surface-raised)] space-y-2">
                    <span className="text-[10px] uppercase text-[var(--text-3)] block font-bold">Biometric Evidence</span>
                    {caseDetail.evidence.faceVerification ? (
                      <BiometricEvidence result={caseDetail.evidence.faceVerification} />
                    ) : (
                      <p className="text-[var(--text-3)]">No biometric capture recorded.</p>
                    )}
                  </Card>
                </div>

                {/* Claim / Assign Controls */}
                {canClaim && ['OPEN', 'CLAIMED'].includes(caseDetail.reviewCase.queue_status) && (
                  <Card className="p-4 bg-[var(--surface-raised)] flex flex-wrap items-center gap-3">
                    <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => handleClaim(caseDetail.reviewCase.id)}>
                      Claim for Myself
                    </Button>
                    {assignableUsers.length > 0 && (
                      <>
                        <select
                          value={assignTarget}
                          onChange={(e) => setAssignTarget(e.target.value)}
                          className="px-2 py-1.5 rounded bg-[var(--surface)] border border-[var(--border)] text-xs"
                        >
                          <option value="">Assign to user…</option>
                          {assignableUsers.map((u) => (
                            <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
                          ))}
                        </select>
                        <Button size="sm" variant="outline" disabled={actionBusy || !assignTarget} onClick={handleAssign}>
                          Assign
                        </Button>
                      </>
                    )}
                  </Card>
                )}

                {/* Resolve Form */}
                {canResolve && (
                  <form onSubmit={handleResolve} className="p-4 rounded-xl border border-[var(--border-accent)] bg-[var(--surface-raised)] space-y-3">
                    <span className="text-xs font-bold block">Resolve Case (Mandatory Note)</span>
                    <div className="flex flex-wrap gap-2">
                      {(['APPROVE', 'REJECT', 'REQUEST_RETAKE'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDecision(d)}
                          className={`px-3 py-1.5 rounded border text-xs ${
                            decision === d
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[#05070A] font-bold'
                              : 'border-[var(--border)] text-[var(--text-2)]'
                          }`}
                        >
                          {d.replace(/_/g, ' ')}
                        </button>
                      ))}
                    </div>
                    <textarea
                      required
                      minLength={3}
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Mandatory reviewer justification note (e.g. Verified physical passport hologram; glare in scan)..."
                      className="w-full p-2.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--text-1)]"
                    />
                    <Button type="submit" size="sm" variant="primary" loading={actionBusy}>
                      Submit Decision
                    </Button>
                  </form>
                )}

                {/* Assignment & Resolution History */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase text-[var(--text-3)] block font-bold">Case Event History</span>
                  <div className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-xl">
                    {caseDetail.history.map((ev) => (
                      <div key={ev.id} className="p-2.5 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-bold text-[var(--accent)]">{ev.event_type}</span>
                          {ev.decision && <span className="ml-2 text-[var(--text-1)]">({ev.decision})</span>}
                          {ev.note && <p className="text-[11px] text-[var(--text-2)]">{ev.note}</p>}
                          <span className="text-[10px] text-[var(--text-3)]">
                            Actor: {ev.actor_name || ev.actor_email || 'System'}
                            {ev.assignee_name ? ` · Assignee: ${ev.assignee_name}` : ''}
                          </span>
                        </div>
                        <span className="text-[10px] text-[var(--text-3)]">{formatDateTime(ev.created_at)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};
