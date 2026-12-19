import crypto from 'crypto';

const CHALLENGE_TTL_MS = 45_000;
const REPLAY_TTL_MS = 10 * 60_000;

export class LivenessChallengeService {
  constructor() {
    this.pending = new Map();
    this.seenSequences = new Map();
  }

  issue({ documentId, organizationId, userId }) {
    this._expireEntries();
    const challengeId = crypto.randomUUID();
    const nonce = crypto.randomBytes(32).toString('base64url');
    const turns = crypto.randomInt(0, 2) === 0
      ? ['TURN_LEFT', 'TURN_RIGHT']
      : ['TURN_RIGHT', 'TURN_LEFT'];
    const expiresAt = Date.now() + CHALLENGE_TTL_MS;
    this.pending.set(challengeId, {
      nonceHash: this._hash(nonce),
      documentId,
      organizationId,
      userId: userId || null,
      actions: ['CENTER', ...turns],
      expiresAt,
    });

    return {
      challengeId,
      nonce,
      actions: ['CENTER', ...turns],
      durationSeconds: 4,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  consume({ challengeId, nonce, documentId, organizationId, userId }) {
    const entry = this.pending.get(challengeId);
    if (!entry) return { ok: false, reasonCode: 'CHALLENGE_UNKNOWN_OR_USED' };

    // A submission consumes the challenge even when its proof is malformed.
    this.pending.delete(challengeId);
    this._expireEntries();

    if (entry.expiresAt < Date.now()) return { ok: false, reasonCode: 'CHALLENGE_EXPIRED' };
    if (entry.documentId !== documentId || entry.organizationId !== organizationId || entry.userId !== (userId || null)) {
      return { ok: false, reasonCode: 'CHALLENGE_CONTEXT_MISMATCH' };
    }
    if (!this._constantTimeHashEquals(entry.nonceHash, nonce)) {
      return { ok: false, reasonCode: 'CHALLENGE_NONCE_INVALID' };
    }
    return { ok: true, actions: entry.actions };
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
      if (value.expiresAt <= now) this.pending.delete(key);
    }
    for (const [key, expiresAt] of this.seenSequences) {
      if (expiresAt <= now) this.seenSequences.delete(key);
    }
  }
}

export const livenessChallengeService = new LivenessChallengeService();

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
