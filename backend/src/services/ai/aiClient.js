// src/services/ai/aiClient.js
import { env } from '../../config/env.js';

export class AiClient {
  _serviceUrl(pathname) {
    if (!env.AI_SERVICE_URL) {
      throw new Error('AI_SERVICE_URL is not configured in environment variables.');
    }
    return `${env.AI_SERVICE_URL.replace(/\/$/, '')}${pathname}`;
  }

  async biometricHealth() {
    try {
      const response = await fetch(this._serviceUrl('/api/v1/face/liveness/readiness'), {
        signal: AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const health = await response.json();
        if (health.version === 'docshield-live-v4' && health.models_ready === true &&
            health.face_model === 'buffalo_s' && health.duration_seconds === 150 &&
            (health.mode === 'ready' && health.calibrated === true ||
             health.mode === 'research' && health.calibrated === false && env.NODE_ENV !== 'production')) return health;
        return { mode: 'unavailable', reason: health.reason || 'Restart the AI service with the current biometric engine.' };
      }
    } catch { /* handled as unavailable */ }
    return { mode: 'unavailable', reason: 'Cannot reach the biometric service. Check the AI server and retry.' };
  }

  async faceQuality(bytes, document = false) {
    const form = new FormData();
    form.append('file', new Blob([bytes]), document ? 'document' : 'preview.jpg');
    return this._postForm(this._serviceUrl('/api/v1/face/quality?document=' + document), form, 'Face quality', 8000);
  }

  async guided(operation, entry, bytes) {
    const form = new FormData();
    form.append('key', entry.key);
    form.append('operation', operation);
    if (bytes) form.append('file', new Blob([bytes]), operation === 'sample' ? 'frame.jpg' : 'document');
    if (operation === 'sample') form.append('actions', JSON.stringify(entry.actions));
    return this._postForm(this._serviceUrl('/api/v1/face/guided'), form, 'Guided verification', 8000);
  }

  async _postForm(url, formData, label, timeout) {
    const response = await fetch(url, { method: 'POST', body: formData, signal: timeout ? AbortSignal.timeout(timeout) : undefined });
    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`FastAPI ${label} failed with status ${response.status}: ${errText}`);
    }
    return response.json();
  }

  /**
   * Send document image/file to the unified FastAPI AI service for Stage 1 Document Detection.
   * 
   * @param {Buffer} fileBuffer - The binary document file content.
   * @param {string} originalFilename - The original name of the uploaded document.
   * @param {string} mimeType - The MIME type of the file.
   * @param {string} documentType - The uppercase document type (e.g. 'PASSPORT').
   */
  async analyzeDocument(fileBuffer, originalFilename, mimeType, documentType) {
    if (!env.AI_SERVICE_URL) {
      throw new Error('AI_SERVICE_URL is not configured in environment variables.');
    }

    const url = this._serviceUrl('/api/v1/document/screen-document');

    const formData = new FormData();
    // Convert Buffer to Blob for standard FormData upload
    const blob = new Blob([fileBuffer], { type: mimeType });
    formData.append('file', blob, originalFilename);
    formData.append('document_type', documentType.toLowerCase());

    return this._postForm(url, formData, 'Document Detection');
  }

  async analyzeTampering(fileBuffer, originalFilename, mimeType, options = {}) {
    const formData = new FormData();
    formData.append('file', new Blob([fileBuffer], { type: mimeType }), originalFilename);
    if (options.documentText) formData.append('ocr_text', options.documentText);
    if (Number.isFinite(options.semanticSignalCount)) formData.append('semantic_signal_count', String(options.semanticSignalCount));
    if (Number.isFinite(options.semanticHighSignalCount)) formData.append('semantic_high_signal_count', String(options.semanticHighSignalCount));
    if (Array.isArray(options.ocrRegions)) formData.append('ocr_regions_json', JSON.stringify(options.ocrRegions));
    const query = options.saveDebug ? '?save_debug=true' : '';
    return this._postForm(this._serviceUrl(`/api/v1/tampering/analyze${query}`), formData, 'Tampering Analysis');
  }

  async verifyFace(docBuffer, docFilename, docMimeType, liveBuffer, liveFilename, liveMimeType, threshold) {
    const formData = new FormData();
    formData.append('doc_image', new Blob([docBuffer], { type: docMimeType }), docFilename);
    formData.append('live_image', new Blob([liveBuffer], { type: liveMimeType }), liveFilename);
    const query = threshold !== undefined && threshold !== null
      ? `?threshold=${encodeURIComponent(String(threshold))}`
      : '';
    return this._postForm(this._serviceUrl(`/api/v1/face/verify${query}`), formData, 'Face Verification');
  }

  async verifyLiveness(videoBuffer, videoFilename, challengeActions) {
    const formData = new FormData();
    formData.append('video', new Blob([videoBuffer], { type: 'video/webm' }), videoFilename);
    formData.append('challenge_actions_json', JSON.stringify(challengeActions));
    return this._postForm(this._serviceUrl('/api/v1/face/liveness/challenge'), formData, 'Liveness Verification');
  }
}

export const aiClient = new AiClient();
