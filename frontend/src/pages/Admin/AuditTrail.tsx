// src/pages/Admin/AuditTrail.tsx
import React, { useEffect, useState, useCallback } from 'react';
import { auditApi } from '../../lib/api/audit.api';
import { userApi } from '../../lib/api/user.api';
import { useAuth } from '../../hooks/useAuth';
import { AuditLog, User } from '../../types';
import { Button, Card, Badge, SectionHeader } from '../../components/ui';
import { formatDateTime } from '../../lib/date';

const AUDIT_ACTION_OPTIONS = [
  'LOGIN',
  'LOGOUT',
  'LOGIN_FAILED',
  'REGISTER',
  'DOCUMENT_CREATED',
  'DOCUMENT_VIEWED',
  'DOCUMENT_DOWNLOADED',
  'SCREENING_COMPLETED',
  'REVIEW_CASE_CREATED',
  'REVIEW_CASE_CLAIMED',
  'REVIEW_CASE_ASSIGNED',
  'REVIEW_CASE_RESOLVED',
  'USER_CREATED',
  'USER_UPDATED',
  'USER_STATUS_CHANGED',
  'ROLE_ASSIGNED',
  'SESSIONS_REVOKED',
  'POLICY_UPDATED',
  'WATCHLIST_ENTRY_CREATED',
  'WATCHLIST_ENTRY_UPDATED',
  'WATCHLIST_ENTRY_DELETED',
  'WATCHLIST_CSV_IMPORTED',
  'AUDIT_EXPORTED',
];

export const AuditTrailPanel: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { hasPermission } = useAuth();
  const canExport = hasPermission('audit_logs:export');
  const canListUsers = hasPermission('users:read');

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  const [actorUserId, setActorUserId] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await auditApi.listAuditLogs({
        page,
        limit: 15,
        search: search.trim() || undefined,
        actorUserId: actorUserId || undefined,
        action: actionFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      if (res.success) {
        setLogs(res.data);
        setTotalPages(res.pagination.totalPages || 1);
      }
    } catch {
      // ignore error
    } finally {
      setLoading(false);
    }
  }, [page, search, actorUserId, actionFilter, startDate, endDate]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  useEffect(() => {
    if (canListUsers) {
      userApi.listUsers({ limit: 50 }).then((res) => {
        if (res.success && res.data) setUsers(res.data);
      }).catch(() => {});
    }
  }, [canListUsers]);

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const blob = await auditApi.exportCsv({
        search: search.trim() || undefined,
        actorUserId: actorUserId || undefined,
        action: actionFilter || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `docshield-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      await fetchLogs();
    } finally {
      setExporting(false);
    }
  };

  const getActionBadgeVariant = (action: string) => {
    if (action.includes('LOGIN_FAILED') || action.includes('ALERT') || action.includes('DELETED') || action.includes('REVOKED')) {
      return 'threat';
    }
    if (action.includes('LOGIN') || action.includes('RESOLVED') || action.includes('CREATED')) {
      return 'safe';
    }
    if (action.includes('PASSWORD') || action.includes('ASSIGNED') || action.includes('POLICY') || action.includes('STATUS')) {
      return 'warning';
    }
    return 'neutral';
  };

  return (
    <div className={embedded ? 'space-y-5' : 'min-h-screen pt-24 pb-16 px-4 sm:px-6 max-w-7xl mx-auto space-y-6'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {embedded ? (
          <div>
            <h3 className="text-base font-bold font-mono text-[var(--text-1)]">Append-Only Audit Log</h3>
            <p className="text-xs text-[var(--text-3)] font-mono">
              Append-only audit log capturing authentication, document access, scans, decisions, user/role updates, policies, and watchlist events. No document text or biometric media is stored.
            </p>
          </div>
        ) : (
          <SectionHeader
            eyebrow="Security Operations Center"
            title="Append-Only Audit Log"
            description="Append-only event log capturing authentication, document views/downloads, scans, decisions, user/role changes, policy updates, and watchlist changes."
            className="mb-0"
          />
        )}

        {canExport && (
          <Button size="sm" variant="outline" loading={exporting} onClick={handleExportCsv}>
            Export CSV
          </Button>
        )}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid sm:grid-cols-2 lg:grid-cols-12 gap-3 text-xs font-mono">
          <div className="lg:col-span-4">
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search action, resource, or user..."
              className="w-full px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)] placeholder-[var(--text-3)] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by user"
              value={actorUserId}
              onChange={(e) => { setActorUserId(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
            >
              <option value="">All Users</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.name} ({u.email})</option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3">
            <select
              aria-label="Filter by action"
              value={actionFilter}
              onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
              className="w-full px-3 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
            >
              <option value="">All Actions</option>
              {AUDIT_ACTION_OPTIONS.map((act) => (
                <option key={act} value={act}>{act}</option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-1">
            <input
              type="date"
              aria-label="Audit start date"
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); setPage(1); }}
              className="w-full px-2 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
            />
          </div>

          <div className="lg:col-span-1">
            <input
              type="date"
              aria-label="Audit end date"
              value={endDate}
              onChange={(e) => { setEndDate(e.target.value); setPage(1); }}
              className="w-full px-2 py-2 rounded bg-[var(--surface-raised)] border border-[var(--border)] text-[var(--text-1)]"
            />
          </div>
        </div>
      </Card>

      {/* Audit Log Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-10 text-center">
            <div className="w-7 h-7 mx-auto border-2 border-[var(--border-strong)] border-t-[var(--accent)] rounded-full animate-spin mb-2" />
            <p className="text-xs font-mono text-[var(--text-3)]">Querying append-only audit log…</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[var(--surface-raised)] border-b border-[var(--border)] text-[var(--text-2)] uppercase">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Network IP</th>
                  <th className="px-4 py-3 text-right">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] text-[var(--text-1)]">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--surface-raised)]/40 transition-colors">
                    <td className="px-4 py-3 text-xs font-mono text-[var(--text-1)]">
                      {formatDateTime(log.created_at || log.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={getActionBadgeVariant(log.action)} size="sm">
                        {log.action}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {log.actor_name || log.actorName ? (
                        <div>
                          <span className="font-bold text-[var(--text-1)]">{log.actor_name || log.actorName}</span>
                          <span className="text-[10px] text-[var(--text-3)] block">{log.actor_email || log.actorEmail}</span>
                        </div>
                      ) : (
                        <span className="text-[var(--text-3)] italic">System / Anonymous</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-2)]">
                      {log.resource_type || log.resourceType}
                      {(log.resource_id || log.resourceId) && (
                        <span className="text-[10px] text-[var(--text-3)] block truncate max-w-[140px]">
                          {log.resource_id || log.resourceId}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--text-3)]">
                      {log.ip_address || log.ipAddress || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {log.metadata ? (
                        <button
                          onClick={() => setSelectedLog(log)}
                          className="text-[var(--accent)] hover:underline font-bold"
                        >
                          View Payload
                        </button>
                      ) : (
                        <span className="text-[var(--text-3)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-3)]">
                      No audit events match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="p-4 border-t border-[var(--border)] flex items-center justify-between text-xs font-mono">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="text-[var(--text-2)]">Page {page} of {totalPages}</span>
            <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        )}
      </Card>

      {selectedLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <Card className="max-w-lg w-full p-6 bg-[var(--surface)] border-[var(--border-strong)] shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-[var(--text-1)] font-mono">
                Audit Event [{selectedLog.action}]
              </h3>
              <button onClick={() => setSelectedLog(null)} className="text-[var(--text-3)] hover:text-[var(--text-1)]">✕</button>
            </div>
            <div className="mb-4">
              <p className="text-xs text-[var(--text-3)] font-mono mb-2">User Agent:</p>
              <p className="text-xs text-[var(--text-2)] font-mono bg-[var(--surface-raised)] p-2 rounded break-all">
                {selectedLog.user_agent || selectedLog.userAgent || 'N/A'}
              </p>
            </div>
            <div>
              <p className="text-xs text-[var(--text-3)] font-mono mb-2">Metadata JSON:</p>
              <pre className="text-[11px] font-mono text-[var(--accent)] bg-[var(--surface-raised)] p-3 rounded overflow-x-auto max-h-60">
                {JSON.stringify(selectedLog.metadata, null, 2)}
              </pre>
            </div>
            <div className="mt-4 pt-3 border-t border-[var(--border)] text-right">
              <Button size="sm" variant="secondary" onClick={() => setSelectedLog(null)}>Close</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export const AuditTrailPage: React.FC = () => <AuditTrailPanel />;
export default AuditTrailPage;
