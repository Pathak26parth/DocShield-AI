import React from 'react';
import {
  Activity,
  Cpu,
  Database,
  FileCode2,
  HardDrive,
  RefreshCw,
  Server,
} from 'lucide-react';
import { SystemTelemetry, StageLatencySummary } from '../../lib/api/admin.api';
import { Badge, Button, Card } from '../../components/ui';

interface SystemStatusPanelProps {
  telemetry: SystemTelemetry | null;
  loading?: boolean;
  onRefresh?: () => void;
}

const formatDurationMs = (val: number | null | undefined): string => {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'unavailable';
  return `${val} ms`;
};

const formatUptime = (seconds: number | undefined): string => {
  if (seconds === undefined || !Number.isFinite(seconds)) return 'unavailable';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hrs}h ${mins}m`;
};

const StageLatencyRow: React.FC<{ label: string; summary?: StageLatencySummary }> = ({
  label,
  summary,
}) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)]">
    <div>
      <div className="text-xs sm:text-sm font-semibold text-[var(--text-1)]">{label}</div>
      <div className="text-[11px] font-mono text-[var(--text-3)] mt-0.5">
        Samples: {summary ? summary.count : 'unavailable'}
      </div>
    </div>
    <div className="flex items-center gap-4 text-xs font-mono">
      <div className="px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--border)]">
        <span className="text-[var(--text-3)] mr-1.5">p50</span>
        <span className="text-[var(--text-1)] font-semibold">{formatDurationMs(summary?.p50Ms)}</span>
      </div>
      <div className="px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--border)]">
        <span className="text-[var(--text-3)] mr-1.5">p95</span>
        <span className="text-[var(--accent)] font-semibold">{formatDurationMs(summary?.p95Ms)}</span>
      </div>
    </div>
  </div>
);

export const SystemStatusPanel: React.FC<SystemStatusPanelProps> = ({
  telemetry,
  loading = false,
  onRefresh,
}) => {
  if (!telemetry && loading) {
    return (
      <Card className="p-10 text-center text-xs font-mono text-[var(--text-3)]">
        Probing database, FastAPI readiness, and stage latency telemetry...
      </Card>
    );
  }

  if (!telemetry) {
    return (
      <Card className="p-10 text-center text-xs font-mono text-[var(--text-3)]">
        Telemetry is currently unavailable.
      </Card>
    );
  }

  const dbConnected = telemetry.database?.status === 'connected';
  const aiStatus = telemetry.aiService?.status || 'unavailable';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-1)]">Live System Status</h2>
          <p className="text-xs font-mono text-[var(--text-3)] mt-0.5">
            Last probed: {new Date(telemetry.timestamp).toLocaleString()} ({telemetry.latencyMs} ms total probe)
          </p>
        </div>
        {onRefresh && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onRefresh}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Re-probe
          </Button>
        )}
      </div>

      {/* Top health probes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono font-semibold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[var(--safe)]" />
              MySQL Database
            </span>
            <Badge variant={dbConnected ? 'safe' : 'threat'} size="sm" dot>
              {telemetry.database?.status || 'unavailable'}
            </Badge>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[var(--text-1)]">
            {formatDurationMs(telemetry.database?.latencyMs)}
          </div>
          <div className="text-xs text-[var(--text-3)]">Live SELECT 1 ping latency</div>
        </Card>

        <Card className="p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono font-semibold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1.5">
              <Server className="w-4 h-4 text-[var(--accent)]" />
              FastAPI AI (/ready)
            </span>
            <Badge
              variant={
                aiStatus === 'ready'
                  ? 'safe'
                  : aiStatus === 'not_ready'
                    ? 'warning'
                    : 'threat'
              }
              size="sm"
              dot
            >
              {aiStatus}
            </Badge>
          </div>
          <div className="text-sm font-mono font-semibold text-[var(--text-1)] truncate" title={telemetry.aiService?.url}>
            Version: {telemetry.aiService?.serviceVersion || 'unavailable'}
          </div>
          <div className="text-xs font-mono text-[var(--text-3)] truncate">{telemetry.aiService?.url}</div>
        </Card>

        <Card className="p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono font-semibold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-[var(--info)]" />
              Backend Runtime
            </span>
            <Badge variant="neutral" size="sm" className="font-mono">
              {telemetry.system.nodeVersion}
            </Badge>
          </div>
          <div className="text-sm font-mono font-semibold tabular-nums text-[var(--text-1)]">
            {telemetry.system.cpu.cores} cores •{' '}
            {telemetry.system.memory.usagePercent !== null
              ? `${telemetry.system.memory.usagePercent}% RAM`
              : 'unavailable'}
          </div>
          <div className="text-xs font-mono text-[var(--text-3)]">
            Process uptime: {formatUptime(telemetry.system.processUptimeSeconds)}
          </div>
        </Card>
      </div>

      {/* Stage latencies + Loaded models */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-1)] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--accent)]" />
            Recent Scan Stage Latencies (Last 100 Completed Runs)
          </h3>
          <StageLatencyRow
            label="Document Processing (OCR & Validation)"
            summary={telemetry.stageLatencies?.documentProcessing}
          />
          <StageLatencyRow
            label="Tampering & Forensics"
            summary={telemetry.stageLatencies?.tamperingForensics}
          />
          <StageLatencyRow
            label="Biometric Face Verification"
            summary={telemetry.stageLatencies?.faceVerification}
          />
          <div className="pt-2.5 text-xs text-[var(--text-3)] flex items-center justify-between border-t border-[var(--border)]">
            <span>Biometric match rate across recorded checks</span>
            <span className="font-mono font-semibold text-[var(--text-1)]">
              {telemetry.metrics.biometricSuccessRatePercent !== null
                ? `${telemetry.metrics.biometricSuccessRatePercent}% (${telemetry.metrics.totalFaceVerifications} checks)`
                : 'unavailable'}
            </span>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-1)] flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-[var(--safe)]" />
            Loaded AI Models &amp; Calibration Profiles
          </h3>

          <div>
            <div className="text-[11px] font-mono font-semibold text-[var(--text-3)] uppercase mb-2">
              Runtime Models Reported by FastAPI
            </div>
            {telemetry.aiService?.loadedModels && telemetry.aiService.loadedModels.length > 0 ? (
              <div className="space-y-2">
                {telemetry.aiService.loadedModels.map((model) => (
                  <div
                    key={model.name}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] text-xs"
                  >
                    <span className="text-[var(--text-1)] font-medium">{model.name}</span>
                    <span className="font-mono text-[var(--accent)] font-semibold">{model.version}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-3.5 py-2.5 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)] text-xs text-[var(--text-3)] font-mono">
                unavailable (FastAPI biometric models not loaded or service offline)
              </div>
            )}
          </div>

          <div>
            <div className="text-[11px] font-mono font-semibold text-[var(--text-3)] uppercase mb-2 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-[var(--warning)]" />
              On-Disk Calibration Files
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)]">
                <div className="text-[var(--text-3)]">Liveness</div>
                <div className="font-mono font-semibold text-[var(--text-1)] mt-0.5">
                  {telemetry.calibrations?.liveness?.version || 'unavailable'} ({telemetry.calibrations?.liveness?.status || 'unavailable'})
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)]">
                <div className="text-[var(--text-3)]">Risk Scoring</div>
                <div className="font-mono font-semibold text-[var(--text-1)] mt-0.5">
                  {telemetry.calibrations?.risk?.version || 'unavailable'} ({telemetry.calibrations?.risk?.status || 'unavailable'})
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)]">
                <div className="text-[var(--text-3)]">Tampering Fusion</div>
                <div className="font-mono font-semibold text-[var(--text-1)] mt-0.5">
                  {telemetry.calibrations?.tamperingFusion?.version || 'unavailable'} ({telemetry.calibrations?.tamperingFusion?.status || 'unavailable'})
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-alt)] border border-[var(--border)]">
                <div className="text-[var(--text-3)]">Tampering Detectors</div>
                <div className="font-mono font-semibold text-[var(--text-1)] mt-0.5">
                  {telemetry.calibrations?.tamperingDetectors?.version || 'unavailable'} ({telemetry.calibrations?.tamperingDetectors?.status || 'unavailable'})
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default SystemStatusPanel;
