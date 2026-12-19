// src/pages/Admin/MissionCommand.tsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Activity,
  Users,
  FileCheck,
  AlertTriangle,
  Sliders,
  RefreshCw,
  Clock,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Server,
  ShieldAlert,
} from 'lucide-react';
import { Button, Badge, Card, cn } from '../../components/ui';
import { DocShieldLogo } from '../../components/common/DocShieldLogo';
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
  permission: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ADMIN_TABS: TabConfig[] = [
  { id: 'overview', label: 'Overview', permission: 'admin:overview', icon: Activity },
  { id: 'users', label: 'Users and Roles', permission: 'users:read', icon: Users },
  { id: 'review', label: 'Review Queue', permission: 'review_queue:read', icon: ClipboardCheck },
  { id: 'watchlists', label: 'Watchlist', permission: 'watchlist:read', icon: ShieldAlert },
  { id: 'audit', label: 'Audit Trail', permission: 'audit_logs:read', icon: FileText },
  { id: 'policies', label: 'Policies', permission: 'policies:read', icon: Sliders },
  { id: 'status', label: 'System Status', permission: 'system_status:read', icon: Server },
];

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

  // Editable policy form state synced from GET /admin/policies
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

  // Keep activeTab valid for the signed-in role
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

  const renderPolicyMeta = (entry?: EffectivePolicies['face_match_threshold'] | EffectivePolicies['liveness_strictness'] | EffectivePolicies['tampering_sensitivity'] | EffectivePolicies['session_inactivity_timeout']) => {
    if (!entry) return 'Loading policy metadata...';
    const editor = entry.updatedByName || entry.updatedByEmail || 'Default config';
    const when = entry.updatedAt ? formatDateTime(entry.updatedAt) : 'Not customized yet';
    return `Effective: ${entry.value} (${entry.source}) • Last updated by ${editor} • ${when}`;
  };

  return (
    <div className="min-h-screen bg-[var(--bg-void)] text-[var(--text-1)] pb-20 relative">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 relative z-10">
        {/* Header Bar */}
        <header className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-6 border-b border-[var(--border-hairline)]">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)]/40 flex items-center justify-center">
                <DocShieldLogo size={18} />
              </div>
              <Badge variant="neutral" size="sm" className="font-mono">
                ADMINISTRATION CONSOLE
              </Badge>
              <Badge variant="neutral" size="sm" className="font-mono">
                SINGLE-ORGANIZATION DEPLOYMENT
              </Badge>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              DocShield Operations Console
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-3)]">
              Role-scoped review queue, user governance, local watchlist management, append-only audit trail, enforced thresholds, and live system diagnostics.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-xs font-mono">
              <div className="text-[10px] text-[var(--text-3)]">OPERATOR</div>
              <div className="text-white font-semibold">
                {user?.email || 'Authenticated'} ({user?.roles?.join(', ') || 'role'})
              </div>
            </div>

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
        </header>

        {/* Navigation Tabs */}
        <nav
          aria-label="Admin console sections"
          className="flex items-center gap-1.5 py-4 border-b border-[var(--border-hairline)] overflow-x-auto no-scrollbar"
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-mono font-semibold whitespace-nowrap transition-colors border',
                  isActive
                    ? 'bg-[var(--accent)]/15 text-[var(--accent)] border-[var(--accent)]/40'
                    : 'text-[var(--text-3)] border-transparent hover:text-white hover:bg-white/5'
                )}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Tab Body */}
        <main className="mt-6">
          {visibleTabs.length === 0 ? (
            <Card className="p-8 text-center text-sm text-[var(--text-3)]">
              Your account does not hold permissions for administrative sections.
            </Card>
          ) : null}

          {activeTab === 'overview' && canReadOverview && (
            <div className="space-y-6">
              {/* 4 Plain Real Count Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <Card className="p-5 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between text-xs font-mono text-[var(--text-3)] uppercase">
                    <span>Users</span>
                    <Users className="w-4 h-4 text-sky-400" />
                  </div>
                  <div className="mt-2 text-3xl font-bold font-mono text-white">
                    {loading && overviewCounts.totalUsers === null ? 'Loading...' : formatCount(overviewCounts.totalUsers)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-3)]">Registered accounts in organization</div>
                </Card>

                <Card className="p-5 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between text-xs font-mono text-[var(--text-3)] uppercase">
                    <span>Scans</span>
                    <FileCheck className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div className="mt-2 text-3xl font-bold font-mono text-white">
                    {loading && overviewCounts.totalScreenings === null ? 'Loading...' : formatCount(overviewCounts.totalScreenings)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-3)]">Completed document screening records</div>
                </Card>

                <Card className="p-5 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between text-xs font-mono text-[var(--text-3)] uppercase">
                    <span>Review Queue</span>
                    <ClipboardCheck className="w-4 h-4 text-amber-400" />
                  </div>
                  <div className="mt-2 text-3xl font-bold font-mono text-white">
                    {loading && overviewCounts.reviewQueueSize === null ? 'Loading...' : formatCount(overviewCounts.reviewQueueSize)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-3)]">Open &amp; claimed cases awaiting resolution</div>
                </Card>

                <Card className="p-5 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between text-xs font-mono text-[var(--text-3)] uppercase">
                    <span>Watchlist Entries</span>
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  </div>
                  <div className="mt-2 text-3xl font-bold font-mono text-white">
                    {loading && overviewCounts.totalActiveWatchlists === null
                      ? 'Loading...'
                      : formatCount(overviewCounts.totalActiveWatchlists)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--text-3)]">Active non-expired local watchlist records</div>
                </Card>
              </div>

              {/* Recent Screenings + Recent Activity */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="lg:col-span-7 p-5 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-sm font-semibold text-white">Recent Screening Verdicts</h2>
                    <span className="text-[11px] font-mono text-[var(--text-3)]">
                      {lastRefreshed ? `Updated ${lastRefreshed.toLocaleTimeString()}` : ''}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-hairline)] text-[var(--text-3)] font-mono">
                          <th className="py-2 pr-3">Document</th>
                          <th className="py-2 pr-3">Type</th>
                          <th className="py-2 pr-3">Verdict</th>
                          <th className="py-2 pr-3">Risk</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]/50 font-mono">
                        {(overview?.recentScreenings || []).length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-[var(--text-3)]">
                              No screening records found.
                            </td>
                          </tr>
                        ) : (
                          overview!.recentScreenings.map((item) => (
                            <tr key={item.id} className="hover:bg-white/5">
                              <td className="py-2.5 pr-3 text-white font-sans truncate max-w-[180px]">
                                {item.document_name || item.document_id}
                              </td>
                              <td className="py-2.5 pr-3 text-[var(--text-3)]">{item.document_type || 'N/A'}</td>
                              <td className="py-2.5 pr-3">
                                <Badge
                                  variant={
                                    item.verdict === 'APPROVED' || item.verdict === 'VERIFIED'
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
                              <td className="py-2.5 pr-3 text-white">{item.overall_risk_score}</td>
                              <td className="py-2.5 text-[var(--text-3)]">
                                {formatDateTime(item.created_at)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>

                <Card className="lg:col-span-5 p-5 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <h2 className="text-sm font-semibold text-white mb-4">Recent Audit Activity</h2>
                  <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                    {(overview?.recentAudits || []).length === 0 ? (
                      <div className="py-6 text-center text-xs text-[var(--text-3)] font-mono">
                        No audit events recorded.
                      </div>
                    ) : (
                      overview!.recentAudits.map((log) => (
                        <div
                          key={log.id}
                          className="p-3 rounded-lg bg-[var(--bg-void)]/60 border border-[var(--border-hairline)]/60 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-[var(--accent)]">
                              {log.action}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-3)]">
                              {formatDateTime(log.created_at)}
                            </span>
                          </div>
                          <div className="mt-1 text-[var(--text-2)] font-mono truncate">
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
                  <h2 className="text-lg font-semibold text-white">Security &amp; Verification Policies</h2>
                  <p className="text-xs text-[var(--text-3)]">
                    Database overrides within validated ranges immediately enforced across face verification, tampering forensics, liveness, and session inactivity checks.
                  </p>
                </div>
                {policies?.livenessConfig && (
                  <Badge variant="neutral" size="sm" className="font-mono self-start sm:self-auto">
                    Liveness Profile: {policies.livenessConfig.label}
                  </Badge>
                )}
              </div>

              {policyFeedback && (
                <div
                  className={cn(
                    'px-4 py-3 rounded-lg border text-xs font-mono flex items-center gap-2',
                    policyFeedback.type === 'success'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  )}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{policyFeedback.message}</span>
                </div>
              )}

              <form onSubmit={handleSavePolicies}>
                <Card className="p-6 bg-[var(--bg-surface)] border-[var(--border-hairline)]">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Face Match Threshold */}
                    <div className="p-4 rounded-xl bg-[var(--bg-void)]/60 border border-[var(--border-hairline)] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="policy-face-threshold" className="text-xs font-mono font-bold text-white uppercase">
                          Face Match Cosine Threshold
                        </label>
                        <Badge variant="neutral" size="sm" className="font-mono">
                          {faceThreshold.toFixed(2)}
                        </Badge>
                      </div>
                      <input
                        id="policy-face-threshold"
                        type="range"
                        min={policies?.face_match_threshold.min ?? 0.3}
                        max={policies?.face_match_threshold.max ?? 0.75}
                        step={policies?.face_match_threshold.step ?? 0.01}
                        value={faceThreshold}
                        disabled={!canUpdatePolicies}
                        onChange={(e) => setFaceThreshold(parseFloat(e.target.value))}
                        className="w-full accent-[var(--accent)]"
                      />
                      <div className="flex justify-between text-[11px] font-mono text-[var(--text-3)]">
                        <span>Range: {policies?.face_match_threshold.min ?? 0.30} – {policies?.face_match_threshold.max ?? 0.75}</span>
                        <span>Default: {policies?.face_match_threshold.defaultValue ?? 0.45}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-3)] font-mono">
                        {renderPolicyMeta(policies?.face_match_threshold)}
                      </div>
                    </div>

                    {/* Liveness Strictness */}
                    <div className="p-4 rounded-xl bg-[var(--bg-void)]/60 border border-[var(--border-hairline)] space-y-2.5">
                      <div className="text-xs font-mono font-bold text-white uppercase">
                        Liveness Challenge Strictness
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        {(['STANDARD', 'STRICT'] as const).map((level) => (
                          <button
                            key={level}
                            type="button"
                            disabled={!canUpdatePolicies}
                            onClick={() => setLivenessStrictness(level)}
                            className={cn(
                              'py-2.5 px-3 rounded-lg border text-xs font-mono font-semibold transition-colors',
                              livenessStrictness === level
                                ? 'bg-[var(--accent)]/15 border-[var(--accent)] text-[var(--accent)]'
                                : 'border-[var(--border-hairline)] text-[var(--text-3)] hover:text-white'
                            )}
                          >
                            {level}
                          </button>
                        ))}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)] font-mono">
                        {policies?.livenessConfig
                          ? `Timeout ${(policies.livenessConfig.challengeTimeoutMs / 1000).toFixed(0)}s • Min pass score ${policies.livenessConfig.minLivenessPassScore}`
                          : 'STANDARD or STRICT challenge enforcement'}
                      </div>
                      <div className="text-[11px] text-[var(--text-3)] font-mono">
                        {renderPolicyMeta(policies?.liveness_strictness)}
                      </div>
                    </div>

                    {/* Tampering Sensitivity */}
                    <div className="p-4 rounded-xl bg-[var(--bg-void)]/60 border border-[var(--border-hairline)] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="policy-tampering" className="text-xs font-mono font-bold text-white uppercase">
                          Tampering Suspicion Cutoff
                        </label>
                        <Badge variant="neutral" size="sm" className="font-mono">
                          {tamperingSensitivity}%
                        </Badge>
                      </div>
                      <input
                        id="policy-tampering"
                        type="range"
                        min={policies?.tampering_sensitivity.min ?? 20}
                        max={policies?.tampering_sensitivity.max ?? 60}
                        step={policies?.tampering_sensitivity.step ?? 1}
                        value={tamperingSensitivity}
                        disabled={!canUpdatePolicies}
                        onChange={(e) => setTamperingSensitivity(parseInt(e.target.value, 10))}
                        className="w-full accent-[var(--accent)]"
                      />
                      <div className="flex justify-between text-[11px] font-mono text-[var(--text-3)]">
                        <span>Range: {policies?.tampering_sensitivity.min ?? 20}% – {policies?.tampering_sensitivity.max ?? 60}%</span>
                        <span>Default: {policies?.tampering_sensitivity.defaultValue ?? 40}%</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-3)] font-mono">
                        {renderPolicyMeta(policies?.tampering_sensitivity)}
                      </div>
                    </div>

                    {/* Session Inactivity Timeout */}
                    <div className="p-4 rounded-xl bg-[var(--bg-void)]/60 border border-[var(--border-hairline)] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="policy-session-timeout" className="text-xs font-mono font-bold text-white uppercase">
                          Session Inactivity Timeout (Minutes)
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
                        className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-sm font-mono text-white"
                      />
                      <div className="flex justify-between text-[11px] font-mono text-[var(--text-3)]">
                        <span>Range: {policies?.session_inactivity_timeout.min ?? 5} – {policies?.session_inactivity_timeout.max ?? 120} min</span>
                        <span>Default: {policies?.session_inactivity_timeout.defaultValue ?? 30} min</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-3)] font-mono">
                        {renderPolicyMeta(policies?.session_inactivity_timeout)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 pt-4 border-t border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-[var(--text-3)] font-mono">
                      Every save records old &amp; new values in the append-only audit log and invalidates the policy cache.
                    </div>
                    {canUpdatePolicies && (
                      <Button type="submit" variant="primary" size="md" disabled={policySaving}>
                        {policySaving ? 'Saving & Enforcing...' : 'Save & Enforce Policies'}
                      </Button>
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
  );
};

export default MissionCommandPage;
