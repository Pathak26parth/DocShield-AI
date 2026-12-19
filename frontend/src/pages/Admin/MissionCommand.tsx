// src/pages/Admin/MissionCommand.tsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Activity,
  Users,
  FileCheck,
  Sliders,
  RefreshCw,
  Clock,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Server,
  ShieldAlert,
  ChevronRight,
  RotateCcw,
} from 'lucide-react';
import { Button, Badge, Card, cn } from '../../components/ui';
import { useAuth } from '../../hooks/useAuth';
import {
  adminApi,
  SystemTelemetry,
  AdminOverview,
  EffectivePolicies,
} from '../../lib/api/admin.api';
import { formatDateTime } from '../../lib/date';
import { UsersManagementPanel } from './Users';
import { ReviewQueuePanel } from './ReviewQueue';
import { WatchlistManagementPanel } from './Watchlist';
import { AuditTrailPanel } from './AuditTrail';
import { SystemStatusPanel } from './SystemStatus';

type AdminTabId =
  | 'overview'
  | 'users'
  | 'review'
  | 'watchlists'
  | 'audit'
  | 'policies'
  | 'status';

interface TabConfig {
  id: AdminTabId;
  label: string;
  description: string;
  permission: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_TABS: TabConfig[] = [
  {
    id: 'overview',
    label: 'Overview',
    description: 'Operational summary across scans, review queue, watchlists, and audit activity.',
    permission: 'admin:overview',
    icon: Activity,
  },
  {
    id: 'users',
    label: 'Users and Roles',
    description: 'Manage accounts, invite operators, assign roles, and revoke sessions.',
    permission: 'users:read',
    icon: Users,
  },
  {
    id: 'review',
    label: 'Review Queue',
    description: 'Triage flagged and inconclusive screenings with supervisor sign-off.',
    permission: 'review_queue:read',
    icon: ClipboardCheck,
  },
  {
    id: 'watchlists',
    label: 'Watchlist',
    description: 'Manage local watchlist entries, expiration dates, and bulk CSV imports.',
    permission: 'watchlist:read',
    icon: ShieldAlert,
  },
  {
    id: 'audit',
    label: 'Audit Trail',
    description: 'Inspect filtered append-only governance and access records.',
    permission: 'audit_logs:read',
    icon: FileText,
  },
  {
    id: 'policies',
    label: 'Policies',
    description: 'Configure and enforce verification, tampering, liveness, and session thresholds.',
    permission: 'policies:read',
    icon: Sliders,
  },
  {
    id: 'status',
    label: 'System Status',
    description: 'Live database, AI service readiness, model profiles, and scan latency.',
    permission: 'system_status:read',
    icon: Server,
  },
];

const ROLE_DISPLAY: Record<string, string> = {
  super_admin: 'Admin',
  supervisor: 'Supervisor',
  auditor: 'Auditor',
  screening_officer: 'Officer',
};

export const MissionCommandPage: React.FC = () => {
  const { user, hasPermission } = useAuth();

  const visibleTabs = useMemo(
    () => ADMIN_TABS.filter((tab) => hasPermission(tab.permission)),
    [hasPermission]
  );

  const [activeTab, setActiveTab] = useState<AdminTabId>(() => visibleTabs[0]?.id || 'overview');
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [policies, setPolicies] = useState<EffectivePolicies | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  // Policy form state synced from GET /admin/policies
  const [faceThreshold, setFaceThreshold] = useState<number>(0.45);
  const [livenessStrictness, setLivenessStrictness] = useState<'STANDARD' | 'STRICT'>('STRICT');
  const [tamperingSensitivity, setTamperingSensitivity] = useState<number>(40);
  const [sessionTimeout, setSessionTimeout] = useState<number>(30);
  const [policySaving, setPolicySaving] = useState(false);
  const [policyFeedback, setPolicyFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const canReadOverview = hasPermission('admin:overview');
  const canReadStatus = hasPermission('system_status:read');
  const canReadPolicies = hasPermission('policies:read');
  const canUpdatePolicies = hasPermission('policies:update');

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);

  const syncPolicyForm = useCallback((effective: EffectivePolicies) => {
    setFaceThreshold(Number(effective.face_match_threshold.value));
    setLivenessStrictness(effective.liveness_strictness.value);
    setTamperingSensitivity(Number(effective.tampering_sensitivity.value));
    setSessionTimeout(Number(effective.session_inactivity_timeout.value));
  }, []);

  const fetchDashboardData = useCallback(async () => {
    try {
      setRefreshing(true);
      const [telRes, overRes, polRes] = await Promise.all([
        canReadStatus ? adminApi.getTelemetry().catch(() => null) : Promise.resolve(null),
        canReadOverview ? adminApi.getOverview().catch(() => null) : Promise.resolve(null),
        canReadPolicies ? adminApi.getPolicies().catch(() => null) : Promise.resolve(null),
      ]);
      if (telRes) setTelemetry(telRes);
      if (overRes) setOverview(overRes);
      if (polRes) {
        setPolicies(polRes);
        syncPolicyForm(polRes);
      }
      setLastRefreshed(new Date());
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canReadOverview, canReadPolicies, canReadStatus, syncPolicyForm]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const handleSavePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canUpdatePolicies) return;
    try {
      setPolicySaving(true);
      setPolicyFeedback(null);
      const updated = await adminApi.updatePolicies({
        face_match_threshold: faceThreshold,
        liveness_strictness: livenessStrictness,
        tampering_sensitivity: tamperingSensitivity,
        session_inactivity_timeout: sessionTimeout,
      });
      setPolicies(updated);
      syncPolicyForm(updated);
      setPolicyFeedback({
        type: 'success',
        message: 'Policies saved, persisted to database, audited, and active for new requests.',
      });
    } catch (err: any) {
      setPolicyFeedback({
        type: 'error',
        message: err?.message || 'Failed to update policies',
      });
    } finally {
      setPolicySaving(false);
    }
  };

  const overviewCounts = {
    totalUsers: overview?.counts?.totalUsers ?? telemetry?.metrics.totalUsers ?? null,
    totalScreenings: overview?.counts?.totalScreenings ?? telemetry?.metrics.totalScreenings ?? null,
    reviewQueueSize: overview?.counts?.reviewQueueSize ?? telemetry?.metrics.reviewQueueSize ?? null,
    totalActiveWatchlists:
      overview?.counts?.totalActiveWatchlists ?? telemetry?.metrics.totalActiveWatchlists ?? null,
  };

  const formatCount = (value: number | null | undefined) =>
    value === null || value === undefined ? 'unavailable' : value.toLocaleString();

  const renderPolicyMeta = (
    entry?:
      | EffectivePolicies['face_match_threshold']
      | EffectivePolicies['liveness_strictness']
      | EffectivePolicies['tampering_sensitivity']
      | EffectivePolicies['session_inactivity_timeout']
  ) => {
    if (!entry) return 'Loading policy metadata...';
    const editor = entry.updatedByName || entry.updatedByEmail || 'Default config';
    const when = entry.updatedAt ? formatDateTime(entry.updatedAt) : 'Not customized yet';
    return `${entry.source === 'database' ? 'Database override' : 'Default'} • ${editor} • ${when}`;
  };

  const activeTabMeta = visibleTabs.find((t) => t.id === activeTab) || visibleTabs[0];
  const roleLabel =
    (user?.roles || []).map((r) => ROLE_DISPLAY[r] || r).join(', ') || 'Operator';

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text-1)] pt-20 pb-16">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Workspace Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--border)]">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <Badge variant="accent" size="sm" className="font-mono">
                DocShield Admin
              </Badge>
              <span className="text-xs font-mono text-[var(--text-3)]">
                Single-Organization Console
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-1)]">
              {activeTabMeta?.label || 'Administration Dashboard'}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-2)] mt-1">
              {activeTabMeta?.description ||
                'Role-scoped document screening administration and governance.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {lastRefreshed && (
              <span className="text-xs font-mono text-[var(--text-3)]">
                Synced {lastRefreshed.toLocaleTimeString()}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={fetchDashboardData}
              disabled={refreshing}
              className="gap-2 font-mono text-xs"
            >
              <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Mobile / Tablet Section Switcher */}
        <nav
          aria-label="Admin sections"
          className="flex lg:hidden items-center gap-1.5 py-3.5 border-b border-[var(--border)] overflow-x-auto no-scrollbar"
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border',
                  isActive
                    ? 'bg-[var(--accent-muted)] text-[var(--accent)] border-[var(--border-accent)] font-semibold'
                    : 'text-[var(--text-2)] border-transparent hover:text-[var(--text-1)] hover:bg-[var(--surface-raised)]'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Workspace Split (Sidebar + Panel Content) */}
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-6 items-start">
          {/* Desktop Left Rail */}
          <aside className="hidden lg:block sticky top-20 space-y-4">
            <Card className="p-2.5 space-y-1">
              <div className="px-3 py-2.5 mb-1 border-b border-[var(--border)]">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-3)]">
                  Signed In As
                </div>
                <div className="text-sm font-semibold text-[var(--text-1)] truncate mt-0.5">
                  {user?.name || 'Administrator'}
                </div>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <span className="text-[11px] font-mono text-[var(--text-3)] truncate">
                    {user?.email}
                  </span>
                  <Badge variant="neutral" size="sm" className="shrink-0 font-mono">
                    {roleLabel}
                  </Badge>
                </div>
              </div>

              <nav aria-label="Admin sidebar navigation" className="space-y-1">
                {visibleTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  const showQueueBadge =
                    tab.id === 'review' &&
                    overviewCounts.reviewQueueSize !== null &&
                    overviewCounts.reviewQueueSize > 0;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors border text-left',
                        isActive
                          ? 'bg-[var(--accent-muted)] text-[var(--accent)] border-[var(--border-accent)] font-semibold'
                          : 'text-[var(--text-2)] border-transparent hover:text-[var(--text-1)] hover:bg-[var(--surface-raised)]'
                      )}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{tab.label}</span>
                      </span>
                      {showQueueBadge ? (
                        <span className="px-1.5 py-0.5 rounded-md bg-[var(--warning)]/15 text-[var(--warning)] font-mono text-[10px] font-bold">
                          {overviewCounts.reviewQueueSize}
                        </span>
                      ) : isActive ? (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      ) : null}
                    </button>
                  );
                })}
              </nav>
            </Card>
          </aside>

          {/* Primary Content Column */}
          <main className="min-w-0">
            {visibleTabs.length === 0 ? (
              <Card className="p-10 text-center text-sm text-[var(--text-2)]">
                Your account does not hold permissions for administrative sections.
              </Card>
            ) : null}

            {activeTab === 'overview' && canReadOverview && (
              <div className="space-y-6">
                {/* 4 Clean Plain-Count KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <Card
                    onClick={() => hasPermission('users:read') && setActiveTab('users')}
                    className={cn(
                      'p-5 transition-colors',
                      hasPermission('users:read') &&
                        'cursor-pointer hover:border-[var(--border-accent)]'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-[var(--text-3)]">
                        Users
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--info)]/10 text-[var(--info)] flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="mt-3 text-3xl font-bold font-mono tabular-nums text-[var(--text-1)]">
                      {loading && overviewCounts.totalUsers === null
                        ? '...'
                        : formatCount(overviewCounts.totalUsers)}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      Accounts in organization
                    </div>
                  </Card>

                  <Card className="p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-[var(--text-3)]">
                        Scans
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--safe)]/10 text-[var(--safe)] flex items-center justify-center">
                        <FileCheck className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="mt-3 text-3xl font-bold font-mono tabular-nums text-[var(--text-1)]">
                      {loading && overviewCounts.totalScreenings === null
                        ? '...'
                        : formatCount(overviewCounts.totalScreenings)}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      Completed document screenings
                    </div>
                  </Card>

                  <Card
                    onClick={() => hasPermission('review_queue:read') && setActiveTab('review')}
                    className={cn(
                      'p-5 transition-colors',
                      hasPermission('review_queue:read') &&
                        'cursor-pointer hover:border-[var(--border-accent)]'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-[var(--text-3)]">
                        Review Queue
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--warning)]/10 text-[var(--warning)] flex items-center justify-center">
                        <ClipboardCheck className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="mt-3 text-3xl font-bold font-mono tabular-nums text-[var(--text-1)]">
                      {loading && overviewCounts.reviewQueueSize === null
                        ? '...'
                        : formatCount(overviewCounts.reviewQueueSize)}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      Open &amp; claimed cases awaiting resolution
                    </div>
                  </Card>

                  <Card
                    onClick={() => hasPermission('watchlist:read') && setActiveTab('watchlists')}
                    className={cn(
                      'p-5 transition-colors',
                      hasPermission('watchlist:read') &&
                        'cursor-pointer hover:border-[var(--border-accent)]'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono uppercase tracking-wider text-[var(--text-3)]">
                        Watchlist Entries
                      </span>
                      <span className="w-8 h-8 rounded-lg bg-[var(--threat)]/10 text-[var(--threat)] flex items-center justify-center">
                        <ShieldAlert className="w-4 h-4" />
                      </span>
                    </div>
                    <div className="mt-3 text-3xl font-bold font-mono tabular-nums text-[var(--text-1)]">
                      {loading && overviewCounts.totalActiveWatchlists === null
                        ? '...'
                        : formatCount(overviewCounts.totalActiveWatchlists)}
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-3)]">
                      Active non-expired local entries
                    </div>
                  </Card>
                </div>

                {/* Recent Screenings & Audit Activity */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  <Card className="xl:col-span-7 overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--text-1)]">
                          Recent Screening Verdicts
                        </h2>
                        <p className="text-xs text-[var(--text-3)]">
                          Latest 10 automated screening evaluations
                        </p>
                      </div>
                      {hasPermission('review_queue:read') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setActiveTab('review')}
                          className="text-xs font-mono"
                        >
                          Open Review Queue
                        </Button>
                      )}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-[var(--surface-alt)] border-b border-[var(--border)] text-[var(--text-3)] font-mono uppercase">
                          <tr>
                            <th className="py-2.5 px-5">Document</th>
                            <th className="py-2.5 px-3">Type</th>
                            <th className="py-2.5 px-3">Verdict</th>
                            <th className="py-2.5 px-3">Risk</th>
                            <th className="py-2.5 px-5 text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)] font-mono">
                          {(overview?.recentScreenings || []).length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-10 text-center text-[var(--text-3)]">
                                No screening records found.
                              </td>
                            </tr>
                          ) : (
                            overview!.recentScreenings.map((item) => (
                              <tr
                                key={item.id}
                                className="hover:bg-[var(--surface-raised)] transition-colors"
                              >
                                <td className="py-3 px-5 text-[var(--text-1)] font-sans font-medium truncate max-w-[190px]">
                                  {item.document_name || item.document_id}
                                </td>
                                <td className="py-3 px-3 text-[var(--text-2)]">
                                  {item.document_type || 'N/A'}
                                </td>
                                <td className="py-3 px-3">
                                  <Badge
                                    variant={
                                      item.verdict === 'APPROVED' ||
                                      item.verdict === 'VERIFIED' ||
                                      item.verdict === 'PASSED'
                                        ? 'safe'
                                        : item.verdict === 'REJECTED'
                                          ? 'threat'
                                          : 'warning'
                                    }
                                    size="sm"
                                  >
                                    {item.verdict}
                                  </Badge>
                                </td>
                                <td className="py-3 px-3 text-[var(--text-1)] tabular-nums">
                                  {item.overall_risk_score}
                                </td>
                                <td className="py-3 px-5 text-right text-[var(--text-3)] whitespace-nowrap">
                                  {formatDateTime(item.created_at)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </Card>

                  <Card className="xl:col-span-5 overflow-hidden">
                    <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
                      <div>
                        <h2 className="text-sm font-semibold text-[var(--text-1)]">
                          Recent Audit Activity
                        </h2>
                        <p className="text-xs text-[var(--text-3)]">
                          Latest redacted governance events
                        </p>
                      </div>
                      {hasPermission('audit_logs:read') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setActiveTab('audit')}
                          className="text-xs font-mono"
                        >
                          Full Trail
                        </Button>
                      )}
                    </div>
                    <div className="p-4 space-y-2.5 max-h-[420px] overflow-y-auto">
                      {(overview?.recentAudits || []).length === 0 ? (
                        <div className="py-8 text-center text-xs text-[var(--text-3)] font-mono">
                          No audit events recorded.
                        </div>
                      ) : (
                        overview!.recentAudits.map((log) => (
                          <div
                            key={log.id}
                            className="p-3 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] text-xs"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-[var(--accent)] truncate">
                                {log.action}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--text-3)] whitespace-nowrap">
                                {formatDateTime(log.created_at)}
                              </span>
                            </div>
                            <div className="mt-1 text-[var(--text-2)] font-mono text-[11px] truncate">
                              {log.user_email || log.user_name || 'System'} • {log.resource_type}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </Card>
                </div>
              </div>
            )}

            {activeTab === 'users' && hasPermission('users:read') && (
              <UsersManagementPanel embedded />
            )}

            {activeTab === 'review' && hasPermission('review_queue:read') && (
              <ReviewQueuePanel />
            )}

            {activeTab === 'watchlists' && hasPermission('watchlist:read') && (
              <WatchlistManagementPanel embedded />
            )}

            {activeTab === 'audit' && hasPermission('audit_logs:read') && (
              <AuditTrailPanel embedded />
            )}

            {activeTab === 'policies' && canReadPolicies && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-1)]">
                      Security &amp; Verification Policies
                    </h2>
                    <p className="text-xs text-[var(--text-2)] mt-0.5">
                      Database overrides within validated ranges immediately take effect across face verification, tampering forensics, liveness, and session inactivity checks.
                    </p>
                  </div>
                  {policies?.livenessConfig && (
                    <Badge variant="neutral" size="sm" className="font-mono self-start sm:self-auto">
                      Liveness Profile: {policies.livenessConfig.level}
                    </Badge>
                  )}
                </div>

                {policyFeedback && (
                  <div
                    className={cn(
                      'px-4 py-3 rounded-xl border text-xs font-mono flex items-center gap-2',
                      policyFeedback.type === 'success'
                        ? 'bg-[var(--safe)]/10 border-[var(--safe)]/30 text-[var(--safe)]'
                        : 'bg-[var(--threat)]/10 border-[var(--threat)]/30 text-[var(--threat)]'
                    )}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{policyFeedback.message}</span>
                  </div>
                )}

                <form onSubmit={handleSavePolicies}>
                  <Card className="p-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {/* Face Match Threshold */}
                      <div className="p-4 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="policy-face-threshold"
                            className="text-xs font-mono font-bold text-[var(--text-1)] uppercase"
                          >
                            Face Match Cosine Threshold
                          </label>
                          <Badge variant="accent" size="sm" className="font-mono tabular-nums">
                            {faceThreshold.toFixed(2)}
                          </Badge>
                        </div>
                        <input
                          id="policy-face-threshold"
                          type="range"
                          min={policies?.face_match_threshold.min ?? 0.3}
                          max={policies?.face_match_threshold.max ?? 0.75}
                          step={policies?.face_match_threshold.step ?? 0.05}
                          value={faceThreshold}
                          disabled={!canUpdatePolicies}
                          onChange={(e) => setFaceThreshold(parseFloat(e.target.value))}
                          className="w-full accent-[var(--accent)] cursor-pointer"
                        />
                        <div className="flex justify-between text-[11px] font-mono text-[var(--text-3)]">
                          <span>
                            Range: {policies?.face_match_threshold.min ?? 0.3} –{' '}
                            {policies?.face_match_threshold.max ?? 0.75}
                          </span>
                          <span>Default: {policies?.face_match_threshold.defaultValue ?? 0.45}</span>
                        </div>
                        <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-3)] font-mono">
                          {renderPolicyMeta(policies?.face_match_threshold)}
                        </div>
                      </div>

                      {/* Liveness Strictness */}
                      <div className="p-4 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-mono font-bold text-[var(--text-1)] uppercase">
                            Liveness Challenge Strictness
                          </div>
                          <Badge variant="accent" size="sm" className="font-mono">
                            {livenessStrictness}
                          </Badge>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                          {(['STANDARD', 'STRICT'] as const).map((level) => (
                            <button
                              key={level}
                              type="button"
                              disabled={!canUpdatePolicies}
                              onClick={() => setLivenessStrictness(level)}
                              className={cn(
                                'py-2 px-3 rounded-lg border text-xs font-mono font-semibold transition-colors',
                                livenessStrictness === level
                                  ? 'bg-[var(--accent-muted)] border-[var(--border-accent)] text-[var(--accent)]'
                                  : 'bg-[var(--surface)] border-[var(--border)] text-[var(--text-2)] hover:text-[var(--text-1)]'
                              )}
                            >
                              {level}
                            </button>
                          ))}
                        </div>
                        <div className="text-[11px] text-[var(--text-2)] font-mono">
                          {policies?.livenessConfig
                            ? policies.livenessConfig.description
                            : 'STANDARD or STRICT challenge enforcement'}
                        </div>
                        <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-3)] font-mono">
                          {renderPolicyMeta(policies?.liveness_strictness)}
                        </div>
                      </div>

                      {/* Tampering Sensitivity */}
                      <div className="p-4 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="policy-tampering"
                            className="text-xs font-mono font-bold text-[var(--text-1)] uppercase"
                          >
                            Tampering Suspicion Cutoff
                          </label>
                          <Badge variant="accent" size="sm" className="font-mono tabular-nums">
                            {tamperingSensitivity}%
                          </Badge>
                        </div>
                        <input
                          id="policy-tampering"
                          type="range"
                          min={policies?.tampering_sensitivity.min ?? 20}
                          max={policies?.tampering_sensitivity.max ?? 60}
                          step={policies?.tampering_sensitivity.step ?? 5}
                          value={tamperingSensitivity}
                          disabled={!canUpdatePolicies}
                          onChange={(e) => setTamperingSensitivity(parseInt(e.target.value, 10))}
                          className="w-full accent-[var(--accent)] cursor-pointer"
                        />
                        <div className="flex justify-between text-[11px] font-mono text-[var(--text-3)]">
                          <span>
                            Range: {policies?.tampering_sensitivity.min ?? 20}% –{' '}
                            {policies?.tampering_sensitivity.max ?? 60}%
                          </span>
                          <span>Default: {policies?.tampering_sensitivity.defaultValue ?? 40}%</span>
                        </div>
                        <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-3)] font-mono">
                          {renderPolicyMeta(policies?.tampering_sensitivity)}
                        </div>
                      </div>

                      {/* Session Inactivity Timeout */}
                      <div className="p-4 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="policy-session-timeout"
                            className="text-xs font-mono font-bold text-[var(--text-1)] uppercase"
                          >
                            Session Inactivity Timeout (Min)
                          </label>
                          <Clock className="w-4 h-4 text-[var(--accent)]" />
                        </div>
                        <input
                          id="policy-session-timeout"
                          type="number"
                          min={policies?.session_inactivity_timeout.min ?? 5}
                          max={policies?.session_inactivity_timeout.max ?? 120}
                          step={policies?.session_inactivity_timeout.step ?? 1}
                          value={sessionTimeout}
                          disabled={!canUpdatePolicies}
                          onChange={(e) => setSessionTimeout(parseInt(e.target.value, 10) || 5)}
                          className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm font-mono text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)]"
                        />
                        <div className="flex justify-between text-[11px] font-mono text-[var(--text-3)]">
                          <span>
                            Range: {policies?.session_inactivity_timeout.min ?? 5} –{' '}
                            {policies?.session_inactivity_timeout.max ?? 120} min
                          </span>
                          <span>
                            Default: {policies?.session_inactivity_timeout.defaultValue ?? 30} min
                          </span>
                        </div>
                        <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-3)] font-mono">
                          {renderPolicyMeta(policies?.session_inactivity_timeout)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-xs text-[var(--text-3)] font-mono">
                        Saving writes old &amp; new policy diffs to the append-only audit log and invalidates cache.
                      </div>
                      {canUpdatePolicies && (
                        <div className="flex items-center gap-2.5">
                          {policies && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => syncPolicyForm(policies)}
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Reset
                            </Button>
                          )}
                          <Button type="submit" variant="primary" size="md" disabled={policySaving}>
                            {policySaving ? 'Saving & Enforcing...' : 'Save & Enforce Policies'}
                          </Button>
                        </div>
                      )}
                    </div>
                  </Card>
                </form>
              </div>
            )}

            {activeTab === 'status' && canReadStatus && (
              <SystemStatusPanel
                telemetry={telemetry}
                loading={loading || refreshing}
                onRefresh={fetchDashboardData}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

export default MissionCommandPage;
