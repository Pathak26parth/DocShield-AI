import crypto from 'crypto';
import { aiClient } from '../ai/aiClient.js';

const CHALLENGE_TTL_MS = 150_000;
const minutes = Number(process.env.BIOMETRIC_REPLAY_MINUTES || 10);
const REPLAY_TTL_MS = (Number.isFinite(minutes) && minutes >= 10 && minutes <= 1440 ? minutes : 10) * 60_000;

export class LivenessChallengeService {
  constructor(onClose = () => {}) {
    this.onClose = onClose;
    this.pending = new Map();
    this.seenSequences = new Map();
    setInterval(() => this._expireEntries(), 60000).unref();
  }

  close(id) {
    const entry = this.pending.get(id);
    if (entry) {
      this.pending.delete(id);
      this.onClose(entry);
    }
  }

  invalidate(documentId, organizationId, userId) {
    for (const [id, entry] of this.pending) {
      if (entry.documentId === documentId && entry.organizationId === organizationId && entry.userId === (userId || null)) this.close(id);
    }
  }

  issue({ documentId, organizationId, userId, versionId, mode }) {
    this.invalidate(documentId, organizationId, userId);
    this._expireEntries();
    const challengeId = crypto.randomUUID();
    const nonce = crypto.randomBytes(32).toString('base64url');
    const turns = crypto.randomInt(0, 2) === 0
      ? ['TURN_LEFT', 'TURN_RIGHT']
      : ['TURN_RIGHT', 'TURN_LEFT'];
    const expiresAt = Date.now() + CHALLENGE_TTL_MS;
    this.pending.set(challengeId, {
      versionId, mode, key: crypto.randomBytes(32).toString('base64url'),
      startedAt: Date.now(), best: 0, terminal: false, sequence: 0,
      nonceHash: this._hash(nonce),
      documentId,
      organizationId,
      userId: userId || null,
      actions: ['CENTER', 'BLINK', ...turns],
      expiresAt,
    });

    return {
      challengeId,
      nonce,
      actions: ['CENTER', 'BLINK', ...turns],
      durationSeconds: CHALLENGE_TTL_MS / 1000,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  inspect({ challengeId, nonce, documentId, organizationId, userId, versionId }, final = false) {
    const entry = this.pending.get(challengeId);
    if (!entry) return { ok: false, reasonCode: 'CHALLENGE_UNKNOWN_OR_USED' };
    if (entry.versionId !== versionId || entry.documentId !== documentId || entry.organizationId !== organizationId || entry.userId !== (userId || null)) {
      return { ok: false, reasonCode: 'CHALLENGE_CONTEXT_MISMATCH' };
    }
    if (!this._constantTimeHashEquals(entry.nonceHash, nonce)) {
      return { ok: false, reasonCode: 'CHALLENGE_NONCE_INVALID' };
    }
    const late = Date.now() - entry.expiresAt;
    // Grace is for saving an already terminal result or a timeout, never new frames.
    if (late >= (final ? 15000 : 0)) return { ok: false, reasonCode: 'CHALLENGE_EXPIRED' };
    return { ok: true, entry, expired: late >= 0 };
  }

  consume(context, final = false) {
    const result = this.inspect(context, final);
    if (result.ok) this.pending.delete(context.challengeId);
    else if (!final) this.close(context.challengeId);
    return result;
  }

  claimVideoSequence(videoBuffer) {
    this._expireEntries();
    const digest = this._hash(videoBuffer);
    if (this.seenSequences.has(digest)) return false;
    this.seenSequences.set(digest, Date.now() + REPLAY_TTL_MS);
    return true;
  }

  _hash(value) {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  _constantTimeHashEquals(expectedHash, candidate) {
    if (typeof candidate !== 'string' || !candidate) return false;
    const candidateHash = this._hash(candidate);
    const expected = Buffer.from(expectedHash, 'hex');
    const actual = Buffer.from(candidateHash, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  _expireEntries() {
    const now = Date.now();
    for (const [key, value] of this.pending) {
      if (value.expiresAt + 15000 <= now) this.pending.delete(key);
    }
    for (const [key, expiresAt] of this.seenSequences) {
      if (expiresAt <= now) this.seenSequences.delete(key);
    }
  }
}

export const livenessChallengeService = new LivenessChallengeService(entry => {
  if (entry.sequence) void aiClient.guided('cancel', entry).catch(() => {});
});

// MediaRecorder includes MIME parameters such as codecs=vp8 before the payload.
// Buffer.from tolerates non-base64 characters and stops at "=", so decoding
// the entire URL can produce the same short prefix for unrelated captures.
export function decodeChallengeVideo(value) {
  if (typeof value !== 'string') return Buffer.alloc(0);
  const payload = value.replace(/^data:video\/webm(?:;[^,;]+)*;base64,/i, '');
  if (payload.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return Buffer.alloc(0);
  const bytes = Buffer.from(payload, 'base64');
  return bytes.length > 4 && bytes.readUInt32BE(0) === 0x1a45dfa3 ? bytes : Buffer.alloc(0);
}
