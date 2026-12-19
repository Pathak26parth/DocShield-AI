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
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';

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
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-slate-900/60 border border-slate-800/80">
    <div>
      <div className="text-sm font-medium text-white">{label}</div>
      <div className="text-xs text-slate-400">
        Samples: {summary ? summary.count : 'unavailable'}
      </div>
    </div>
    <div className="flex items-center gap-4 text-xs font-mono">
      <div>
        <span className="text-slate-500 mr-1">p50</span>
        <span className="text-slate-200">{formatDurationMs(summary?.p50Ms)}</span>
      </div>
      <div>
        <span className="text-slate-500 mr-1">p95</span>
        <span className="text-cyan-300">{formatDurationMs(summary?.p95Ms)}</span>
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
      <div className="p-8 text-center text-sm text-slate-400 bg-slate-900/40 border border-slate-800 rounded-xl">
        Probing database, FastAPI readiness, and stage latency telemetry...
      </div>
    );
  }

  if (!telemetry) {
    return (
      <div className="p-8 text-center text-sm text-slate-400 bg-slate-900/40 border border-slate-800 rounded-xl">
        Telemetry is currently unavailable.
      </div>
    );
  }

  const dbConnected = telemetry.database?.status === 'connected';
  const aiStatus = telemetry.aiService?.status || 'unavailable';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Live System Status</h2>
          <p className="text-xs text-slate-400">
            Last probed: {new Date(telemetry.timestamp).toLocaleString()} ({telemetry.latencyMs} ms total probe)
          </p>
        </div>
        {onRefresh && (
          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={loading}
            className="border-slate-700 text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Re-probe
          </Button>
        )}
      </div>

      {/* Top health probes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Database className="w-4 h-4 text-emerald-400" />
              MySQL Database
            </span>
            <Badge
              variant="outline"
              className={
                dbConnected
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
              }
            >
              {telemetry.database?.status || 'unavailable'}
            </Badge>
          </div>
          <div className="text-xl font-semibold font-mono text-white">
            {formatDurationMs(telemetry.database?.latencyMs)}
          </div>
          <div className="text-xs text-slate-500">Live SELECT 1 ping latency</div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Server className="w-4 h-4 text-cyan-400" />
              FastAPI AI Engine (/ready)
            </span>
            <Badge
              variant="outline"
              className={
                aiStatus === 'ready'
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : aiStatus === 'not_ready'
                    ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                    : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
              }
            >
              {aiStatus}
            </Badge>
          </div>
          <div className="text-sm font-mono text-white truncate" title={telemetry.aiService?.url}>
            Version: {telemetry.aiService?.serviceVersion || 'unavailable'}
          </div>
          <div className="text-xs text-slate-500 truncate">{telemetry.aiService?.url}</div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-indigo-400" />
              Backend Host &amp; Runtime
            </span>
            <Badge variant="outline" className="bg-slate-800 text-slate-300 border-slate-700 font-mono">
              {telemetry.system.nodeVersion}
            </Badge>
          </div>
          <div className="text-sm font-mono text-white">
            {telemetry.system.cpu.cores} cores • {telemetry.system.memory.usagePercent !== null ? `${telemetry.system.memory.usagePercent}% RAM` : 'unavailable'}
          </div>
          <div className="text-xs text-slate-500">
            Process uptime: {formatUptime(telemetry.system.processUptimeSeconds)}
          </div>
        </div>
      </div>

      {/* Stage latencies + Loaded models */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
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
          <div className="pt-2 text-xs text-slate-400 flex items-center justify-between border-t border-slate-800/80">
            <span>Biometric match rate across recorded checks</span>
            <span className="font-mono text-slate-200">
              {telemetry.metrics.biometricSuccessRatePercent !== null
                ? `${telemetry.metrics.biometricSuccessRatePercent}% (${telemetry.metrics.totalFaceVerifications} checks)`
                : 'unavailable'}
            </span>
          </div>
        </div>

        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white flex items-center gap-2">
            <HardDrive className="w-4 h-4 text-emerald-400" />
            Loaded AI Models &amp; Calibration Profiles
          </h3>

          <div>
            <div className="text-xs font-medium text-slate-400 uppercase mb-2">
              Runtime Models Reported by FastAPI
            </div>
            {telemetry.aiService?.loadedModels && telemetry.aiService.loadedModels.length > 0 ? (
              <div className="space-y-2">
                {telemetry.aiService.loadedModels.map((model) => (
                  <div
                    key={model.name}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/60 border border-slate-800/80 text-xs"
                  >
                    <span className="text-slate-200 font-medium">{model.name}</span>
                    <span className="font-mono text-cyan-300">{model.version}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-3 py-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80 text-xs text-slate-400 font-mono">
                unavailable (FastAPI biometric models not loaded or service offline)
              </div>
            )}
          </div>

          <div>
            <div className="text-xs font-medium text-slate-400 uppercase mb-2 flex items-center gap-1.5">
              <FileCode2 className="w-3.5 h-3.5 text-amber-400" />
              On-Disk Calibration Files
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                <div className="text-slate-400">Liveness</div>
                <div className="font-mono text-white mt-0.5">
                  {telemetry.calibrations?.liveness?.version || 'unavailable'} ({telemetry.calibrations?.liveness?.status || 'unavailable'})
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                <div className="text-slate-400">Risk Scoring</div>
                <div className="font-mono text-white mt-0.5">
                  {telemetry.calibrations?.risk?.version || 'unavailable'} ({telemetry.calibrations?.risk?.status || 'unavailable'})
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                <div className="text-slate-400">Tampering Fusion</div>
                <div className="font-mono text-white mt-0.5">
                  {telemetry.calibrations?.tamperingFusion?.version || 'unavailable'} ({telemetry.calibrations?.tamperingFusion?.status || 'unavailable'})
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800/80">
                <div className="text-slate-400">Tampering Detectors</div>
                <div className="font-mono text-white mt-0.5">
                  {telemetry.calibrations?.tamperingDetectors?.version || 'unavailable'} ({telemetry.calibrations?.tamperingDetectors?.status || 'unavailable'})
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SystemStatusPanel;
