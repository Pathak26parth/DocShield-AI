import test from 'node:test';
import assert from 'node:assert/strict';
import { LivenessChallengeService } from '../src/services/faceVerification/livenessChallenge.service.js';

test('challenge is bound to owner, tenant, and document and can be consumed once', () => {
  const service = new LivenessChallengeService();
  const challenge = service.issue({ documentId: 'doc-a', organizationId: 'org-a', userId: 'user-a' });
  assert.deepEqual(challenge.actions[0], 'CENTER');
  assert.equal(challenge.actions.length, 3);
  assert.ok(['TURN_LEFT', 'TURN_RIGHT'].includes(challenge.actions[1]));
  assert.notEqual(challenge.actions[1], challenge.actions[2]);

  assert.equal(service.consume({
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    documentId: 'doc-b',
    organizationId: 'org-a',
    userId: 'user-a',
  }).reasonCode, 'CHALLENGE_CONTEXT_MISMATCH');
  assert.equal(service.consume({
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    documentId: 'doc-a',
    organizationId: 'org-a',
    userId: 'user-a',
  }).reasonCode, 'CHALLENGE_UNKNOWN_OR_USED');
});

test('challenge nonce is single-use and video bytes cannot be replayed', () => {
  const service = new LivenessChallengeService();
  const challenge = service.issue({ documentId: 'doc-a', organizationId: 'org-a', userId: 'user-a' });
  assert.equal(service.consume({
    challengeId: challenge.challengeId,
    nonce: 'x'.repeat(43),
    documentId: 'doc-a',
    organizationId: 'org-a',
    userId: 'user-a',
  }).reasonCode, 'CHALLENGE_NONCE_INVALID');

  const video = Buffer.from('test video bytes');
  assert.equal(service.claimVideoSequence(video), true);
  assert.equal(service.claimVideoSequence(video), false);
});
