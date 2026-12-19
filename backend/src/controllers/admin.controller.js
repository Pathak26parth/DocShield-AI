// src/controllers/admin.controller.js
import os from 'os';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { db } from '../database/db.js';
import { env } from '../config/env.js';
import logger from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../..');

function readJsonSafe(relativePath) {
  try {
    const raw = fs.readFileSync(path.join(REPO_ROOT, relativePath), 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function computePercentile(sortedValues, p) {
  if (!sortedValues.length) return null;
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedValues.length) - 1)
  );
  return Math.round(sortedValues[idx]);
}

function summarizeDurations(rawValues) {
  const valid = rawValues
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  return {
    count: valid.length,
    p50Ms: computePercentile(valid, 50),
    p95Ms: computePercentile(valid, 95),
  };
}

async function fetchJsonWithTimeout(url, timeoutMs = 2000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: null, body: null };
  }
}

export class AdminController {
  /**
   * GET /api/v1/admin/telemetry
   * Real database ping, FastAPI readiness, model/calibration versions, stage latencies, and counts.
   */
  async getSystemTelemetry(req, res, next) {
    try {
      const startTime = Date.now();

      // 1. Database ping
      const dbHealth = await db.healthCheck();

      // 2. Real counts from database
      let totalUsers = 0;
      let totalOrgs = 0;
      let totalDocs = 0;
      let totalScreenings = 0;
      let reviewQueueSize = 0;
      let totalWatchlists = 0;
      let totalFaceVerifications = 0;
      let totalAuditLogs = 0;
      let fraudCatches = 0;
      let biometricPassCount = 0;
      let processingDurations = [];
      let tamperingDurations = [];
      let faceDurations = [];

      if (dbHealth.connected) {
        try {
          const [
            userRows,
            orgRows,
            docRows,
            scrRows,
            reviewRows,
            fraudRows,
            watchRows,
            faceRows,
            passRows,
            auditRows,
            jobRows,
            tampRows,
            faceTimeRows,
          ] = await Promise.all([
            db.query('SELECT COUNT(*) AS c FROM users'),
            db.query('SELECT COUNT(*) AS c FROM organizations'),
            db.query("SELECT COUNT(*) AS c FROM documents WHERE status = 'ACTIVE'"),
            db.query('SELECT COUNT(*) AS c FROM document_screenings'),
            db.query("SELECT COUNT(*) AS c FROM review_cases WHERE queue_status IN ('OPEN', 'CLAIMED')"),
            db.query("SELECT COUNT(*) AS c FROM document_screenings WHERE verdict = 'REJECTED'"),
            db.query('SELECT COUNT(*) AS c FROM watchlists WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW())'),
            db.query('SELECT COUNT(*) AS c FROM face_verifications'),
            db.query("SELECT COUNT(*) AS c FROM face_verifications WHERE status = 'MATCH'"),
            db.query('SELECT COUNT(*) AS c FROM audit_logs'),
            db.query(
              `SELECT TIMESTAMPDIFF(MICROSECOND, started_at, completed_at) / 1000 AS ms
               FROM document_processing_jobs
               WHERE status = 'COMPLETED' AND started_at IS NOT NULL AND completed_at IS NOT NULL
               ORDER BY completed_at DESC
               LIMIT 100`
            ),
            db.query(
              `SELECT JSON_UNQUOTE(JSON_EXTRACT(t.analysis_metadata, '$.durationMs')) AS ms
               FROM tampering_analyses t
               INNER JOIN (
                 SELECT id
                 FROM tampering_analyses
                 WHERE status = 'COMPLETED'
                 ORDER BY created_at DESC
                 LIMIT 100
               ) recent ON recent.id = t.id`
            ),
            db.query(
              `SELECT processing_time_ms AS ms
               FROM face_verifications
               WHERE processing_time_ms IS NOT NULL AND processing_time_ms > 0
               ORDER BY created_at DESC
               LIMIT 100`
            ),
          ]);

          totalUsers = Number(userRows[0]?.c || 0);
          totalOrgs = Number(orgRows[0]?.c || 0);
          totalDocs = Number(docRows[0]?.c || 0);
          totalScreenings = Number(scrRows[0]?.c || 0);
          reviewQueueSize = Number(reviewRows[0]?.c || 0);
          fraudCatches = Number(fraudRows[0]?.c || 0);
          totalWatchlists = Number(watchRows[0]?.c || 0);
          totalFaceVerifications = Number(faceRows[0]?.c || 0);
          biometricPassCount = Number(passRows[0]?.c || 0);
          totalAuditLogs = Number(auditRows[0]?.c || 0);
          processingDurations = jobRows.map((r) => r.ms);
          tamperingDurations = tampRows.map((r) => r.ms);
          faceDurations = faceTimeRows.map((r) => r.ms);
        } catch (dbErr) {
          logger.warn('Failed to query telemetry metrics:', dbErr.message);
        }
      }

      // 3. FastAPI /ready, /health, and biometric readiness probes
      const aiBaseUrl = env.AI_SERVICE_URL.replace(/\/$/, '');
      const [aiReadyProbe, aiHealthProbe, faceReadinessProbe] = await Promise.all([
        fetchJsonWithTimeout(`${aiBaseUrl}/ready`),
        fetchJsonWithTimeout(`${aiBaseUrl}/health`),
        fetchJsonWithTimeout(`${aiBaseUrl}/api/v1/face/liveness/readiness`),
      ]);

      const aiReachable = aiReadyProbe.status !== null || aiHealthProbe.status !== null;
      const aiReady = aiReadyProbe.ok ? Boolean(aiReadyProbe.body?.ready) : false;

      // 4. Read real calibration files from disk
      const livenessCal = readJsonSafe('AI/face/calibration/liveness_v1.json');
      const engineProfile = readJsonSafe('AI/face/calibration/engine_v3.json');
      const riskCal = readJsonSafe('AI/image_tampering/calibration/risk_v1.json');
      const fusionCal = readJsonSafe('AI/image_tampering/calibration/fusion_v1.json');
      const detectorsCal = readJsonSafe('AI/image_tampering/calibration/detectors_v1.json');

      const totalMemBytes = os.totalmem();
      const freeMemBytes = os.freemem();
      const usedMemBytes = totalMemBytes - freeMemBytes;
      const memUsagePercent = totalMemBytes > 0 ? Math.round((usedMemBytes / totalMemBytes) * 100) : null;
      const processMem = process.memoryUsage();
      const cpus = os.cpus();
      const loadAvg = os.loadavg();

      const biometricSuccessRatePercent =
        totalFaceVerifications > 0
          ? Math.round((biometricPassCount / totalFaceVerifications) * 100)
          : null;

      const stageLatencies = {
        documentProcessing: summarizeDurations(processingDurations),
        tamperingForensics: summarizeDurations(tamperingDurations),
        faceVerification: summarizeDurations(faceDurations),
      };

      const telemetryData = {
        timestamp: new Date().toISOString(),
        latencyMs: Date.now() - startTime,
        database: {
          status: dbHealth.connected ? 'connected' : 'unavailable',
          latencyMs: dbHealth.connected ? dbHealth.latencyMs : null,
        },
        aiService: {
          url: aiBaseUrl,
          status: aiReachable ? (aiReady ? 'ready' : 'not_ready') : 'unavailable',
          ready: aiReadyProbe.ok ? Boolean(aiReadyProbe.body?.ready) : null,
          serviceVersion: aiHealthProbe.ok ? (aiHealthProbe.body?.version || 'unavailable') : 'unavailable',
          faceReadiness: faceReadinessProbe.ok ? faceReadinessProbe.body : null,
          loadedModels: faceReadinessProbe.ok && faceReadinessProbe.body?.models_ready
            ? [
                { name: 'SCRFD + ArcFace', version: faceReadinessProbe.body.face_model || 'unavailable' },
                { name: 'Biometric Liveness Engine', version: faceReadinessProbe.body.version || 'unavailable' },
                { name: 'MiniFASNetV2 PAD', version: livenessCal?.model?.name || 'MiniFASNetV2' },
              ]
            : [],
        },
        calibrations: {
          liveness: {
            version: livenessCal?.version || 'unavailable',
            status: livenessCal?.status || 'unavailable',
            engine: livenessCal?.engine || engineProfile?.version || 'unavailable',
          },
          risk: {
            version: riskCal?.version || 'unavailable',
            status: riskCal?.calibration_status || 'unavailable',
          },
          tamperingFusion: {
            version: fusionCal?.version || 'unavailable',
            status: fusionCal?.calibration_status || 'unavailable',
          },
          tamperingDetectors: {
            version: detectorsCal?.version || 'unavailable',
            status: detectorsCal?.status || 'unavailable',
          },
        },
        stageLatencies,
        system: {
          platform: os.platform(),
          arch: os.arch(),
          hostname: os.hostname(),
          osRelease: os.release(),
          nodeVersion: process.version,
          processUptimeSeconds: Math.floor(process.uptime()),
          osUptimeSeconds: Math.floor(os.uptime()),
          cpu: {
            model: cpus[0]?.model || 'unavailable',
            cores: cpus.length,
            loadAvg1m: loadAvg[0] ?? null,
            loadAvg5m: loadAvg[1] ?? null,
            loadAvg15m: loadAvg[2] ?? null,
          },
          memory: {
            totalMB: Math.round(totalMemBytes / (1024 * 1024)),
            usedMB: Math.round(usedMemBytes / (1024 * 1024)),
            freeMB: Math.round(freeMemBytes / (1024 * 1024)),
            usagePercent: memUsagePercent,
            heapUsedMB: Math.round(processMem.heapUsed / (1024 * 1024)),
            heapTotalMB: Math.round(processMem.heapTotal / (1024 * 1024)),
            rssMB: Math.round(processMem.rss / (1024 * 1024)),
          },
        },
        metrics: {
          totalOrganizations: totalOrgs,
          totalUsers,
          totalDocuments: totalDocs,
          totalScreenings,
          reviewQueueSize,
          totalFraudCatches: fraudCatches,
          totalActiveWatchlists: totalWatchlists,
          totalFaceVerifications,
          biometricSuccessRatePercent,
          totalAuditEvents: totalAuditLogs,
        },
      };

      res.status(200).json({
        success: true,
        data: telemetryData,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/v1/admin/overview
   * Recent screenings, audit entries, and local watchlist entries.
   */
  async getAdminOverview(req, res, next) {
    try {
      const [
        recentScreenings,
        recentAudits,
        topWatchlists,
        userRows,
        scrRows,
        reviewRows,
        watchRows,
      ] = await Promise.all([
        db.query(
          `SELECT s.id, s.document_id, s.organization_id, s.verdict, s.overall_risk_score, s.overall_risk_level, s.created_at,
                  d.name AS document_name, d.document_type, o.name AS organization_name
           FROM document_screenings s
           LEFT JOIN documents d ON s.document_id = d.id
           LEFT JOIN organizations o ON s.organization_id = o.id
           ORDER BY s.created_at DESC
           LIMIT 10`
        ),
        db.query(
          `SELECT a.id, a.action, a.resource_type, a.resource_id, a.metadata, a.created_at, a.ip_address,
                  u.email AS user_email, u.name AS user_name
           FROM audit_logs a
           LEFT JOIN users u ON a.actor_user_id = u.id
           ORDER BY a.created_at DESC
           LIMIT 12`
        ),
        db.query(
          `SELECT id, full_name, document_number, nationality, reason, risk_level, listed_by, source, created_at
           FROM watchlists
           WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW())
           ORDER BY created_at DESC
           LIMIT 6`
        ),
        db.query('SELECT COUNT(*) AS c FROM users'),
        db.query('SELECT COUNT(*) AS c FROM document_screenings'),
        db.query("SELECT COUNT(*) AS c FROM review_cases WHERE queue_status IN ('OPEN', 'CLAIMED')"),
        db.query('SELECT COUNT(*) AS c FROM watchlists WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW())'),
      ]);

      res.status(200).json({
        success: true,
        data: {
          recentScreenings: recentScreenings || [],
          recentAudits: recentAudits || [],
          topWatchlists: topWatchlists || [],
          counts: {
            totalUsers: Number(userRows[0]?.c || 0),
            totalScreenings: Number(scrRows[0]?.c || 0),
            reviewQueueSize: Number(reviewRows[0]?.c || 0),
            totalActiveWatchlists: Number(watchRows[0]?.c || 0),
          },
        },
      });
    } catch (error) {
      next(error);
    }
  }
}

export const adminController = new AdminController();
