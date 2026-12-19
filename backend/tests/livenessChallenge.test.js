import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeChallengeVideo, LivenessChallengeService } from '../src/services/faceVerification/livenessChallenge.service.js';

test('challenge is bound to owner, tenant, and document and can be consumed once', () => {
  const service = new LivenessChallengeService();
  const challenge = service.issue({ documentId: 'doc-a', organizationId: 'org-a', userId: 'user-a' });
  assert.deepEqual(challenge.actions[0], 'CENTER');
  assert.deepEqual(challenge.actions[1], 'BLINK');
  assert.equal(challenge.actions.length, 4);
  assert.ok(challenge.durationSeconds > 120);
  assert.ok(['TURN_LEFT', 'TURN_RIGHT'].includes(challenge.actions[2]));
  assert.notEqual(challenge.actions[2], challenge.actions[3]);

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

test('codec-qualified browser captures hash the WebM bytes, not the shared MIME header', () => {
  const service = new LivenessChallengeService();
  const first = Buffer.from('1a45dfa301020304', 'hex');
  const second = Buffer.from('1a45dfa301020305', 'hex');
  const uri = bytes => 'data:video/webm;codecs=vp8;base64,' + bytes.toString('base64');
  assert.deepEqual(decodeChallengeVideo(uri(first)), first);
  assert.equal(service.claimVideoSequence(decodeChallengeVideo(uri(first))), true);
  assert.equal(service.claimVideoSequence(decodeChallengeVideo(uri(second))), true);
  assert.equal(service.claimVideoSequence(decodeChallengeVideo(first.toString('base64'))), false);
  assert.equal(decodeChallengeVideo('data:video/webm;codecs=vp8;base64,broken').length, 0);
  assert.equal(decodeChallengeVideo('data:image/jpeg;base64,AAAA').length, 0);
});
