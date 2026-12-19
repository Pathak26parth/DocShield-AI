import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, X } from 'lucide-react';
import { Badge, Button } from '../ui';
import {
  faceVerificationApi,
  type LivenessChallenge,
  type LivenessSampleProgress,
} from '../../lib/api/faceVerification.api';

export interface LivenessCapture {
  challengeId: string;
  nonce: string;
  versionId: string;
  portrait?: string;
  timedOut?: boolean;
  completedTasks?: number;
}

export interface CameraCaptureProps {
  onCapture: (preview: string, blob: Blob, capture: LivenessCapture) => void;
  onManualReviewRequired?: () => void;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  documentPreview?: string | null;
  isOpen?: boolean;
  documentId?: string;
}

type LivenessAction = LivenessChallenge['actions'][number];

const TASK_LABELS: Record<LivenessAction, { short: string; prompt: string }> = {
  CENTER: { short: 'Look ahead', prompt: 'Look straight ahead with both eyes open' },
  BLINK: { short: 'Blink eyes', prompt: 'Blink slowly with both eyes' },
  TURN_LEFT: { short: 'Move left', prompt: '← Slowly turn your head to the left' },
  TURN_RIGHT: { short: 'Move right', prompt: 'Slowly turn your head to the right →' },
};

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function captureFrame(video: HTMLVideoElement) {
  const canvas = document.createElement('canvas');
  const maxWidth = 960;
  const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function canvasToBoundedBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (blob && blob.size <= 256 * 1024) {
        resolve(blob);
        return;
      }
      canvas.toBlob((smaller) => resolve(smaller), 'image/jpeg', 0.55);
    }, 'image/jpeg', 0.78);
  });
}

function Session({
  documentId,
  onClose,
  onCapture,
  onManualReviewRequired,
  title,
  documentPreview,
}: CameraCaptureProps) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [step, setStep] = useState<'consent' | 'loading' | 'checking' | 'error'>('consent');
  const [session, setSession] = useState<LivenessChallenge>();
  const [progress, setProgress] = useState<LivenessSampleProgress>();
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(150);
  const [aspect, setAspect] = useState(16 / 9);
  const [generation, setGeneration] = useState(0);
  const generationRef = useRef(0);
  const submitted = useRef(false);
  const sessionRef = useRef<LivenessChallenge | undefined>(undefined);
  const deadlineRef = useRef(0);
  const sequenceRef = useRef(0);
  const bestCompletedRef = useRef(0);

  function stop(cancelOnServer = false) {
    if (cancelOnServer && documentId && sessionRef.current && !submitted.current) {
      const active = sessionRef.current;
      sessionRef.current = undefined;
      void faceVerificationApi.cancel(documentId, active.challengeId, active.nonce).catch(() => {});
    }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }

  function fail(message: string) {
    stop(true);
    setError(message);
    setStep('error');
  }

  function begin() {
    stop(true);
    submitted.current = false;
    sequenceRef.current = 0;
    bestCompletedRef.current = 0;
    sessionRef.current = undefined;
    setSession(undefined);
    setProgress(undefined);
    setError('');
    setSecondsLeft(150);
    setStep('loading');
    setGeneration(++generationRef.current);
  }

  useEffect(() => {
    if (!generation || !documentId) return;
    let cancelled = false;

    async function open(id: string) {
      try {
        const challenge = await faceVerificationApi.createLivenessChallenge(id);
        if (cancelled) return;
        if (!('challengeId' in challenge) || !['ready', 'research'].includes(challenge.readiness)) {
          fail(('reason' in challenge && challenge.reason) || 'Server unavailable. Restart the AI service or request review.');
          return;
        }
        const remaining = Date.parse(challenge.expiresAt) - Date.now();
        if (!Number.isFinite(remaining) || remaining < 5000) {
          fail('Challenge expired. Please retry.');
          return;
        }
        sessionRef.current = challenge;
        setSession(challenge);

        if (!navigator.mediaDevices?.getUserMedia) {
          return fail('Camera access requires localhost or HTTPS.');
        }
        const media = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: 'user',
            width: { ideal: 960, max: 1280 },
            height: { ideal: 540, max: 720 },
            frameRate: { ideal: 24, max: 30 },
          },
        });
        if (cancelled || !video.current) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.current = media;
        const track = media.getVideoTracks()[0];
        if (!track || /virtual camera|obs virtual|manycam/i.test(track.label)) {
          return fail('Use a physical camera or request manual review.');
        }
        track.onended = () => {
          if (!cancelled && !submitted.current) {
            fail('Camera disconnected. Reconnect it and retry.');
          }
        };
        video.current.srcObject = media;
        await video.current.play();
        if (cancelled || !media.active) return;

        if (video.current.videoWidth && video.current.videoHeight) {
          setAspect(video.current.videoWidth / video.current.videoHeight);
        }
        const currentRemaining = Math.max(1000, Date.parse(challenge.expiresAt) - Date.now());
        deadlineRef.current = Date.now() + currentRemaining;
        setSecondsLeft(Math.max(0, Math.ceil(currentRemaining / 1000)));
        setStep('checking');
      } catch (e) {
        if (cancelled) return;
        fail(
          e instanceof Error && e.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access and retry.'
            : e instanceof Error
              ? e.message
              : 'Camera or server unavailable.',
        );
      }
    }

    void open(documentId);
    return () => {
      cancelled = true;
      stop(true);
    };
  }, [generation, documentId]);

  useEffect(() => {
    if (step !== 'checking' || !documentId || !session) return;
    const activeSession = session;
    const controller = new AbortController();
    let sampleTimer = 0;
    let consecutiveErrors = 0;

    async function completeWithSnapshot(timedOut: boolean, completedTasks: number) {
      if (submitted.current) return;
      submitted.current = true;
      controller.abort();
      window.clearTimeout(sampleTimer);
      window.clearInterval(countdownTimer);

      let preview = '';
      let blob = new Blob([], { type: 'image/jpeg' });
      if (video.current && video.current.videoWidth > 0) {
        const canvas = captureFrame(video.current);
        preview = canvas.toDataURL('image/jpeg', 0.9);
        const snap = await canvasToBoundedBlob(canvas);
        if (snap) blob = snap;
      }

      stop(false);
      onCapture(preview, blob, {
        challengeId: activeSession.challengeId,
        nonce: activeSession.nonce,
        versionId: activeSession.versionId,
        portrait: activeSession.document.portrait,
        timedOut,
        completedTasks,
      });
    }

    const countdownTimer = window.setInterval(() => {
      const msLeft = deadlineRef.current - Date.now();
      setSecondsLeft(Math.max(0, Math.ceil(msLeft / 1000)));
      if (Date.now() >= deadlineRef.current + 350 && !submitted.current) {
        void completeWithSnapshot(true, bestCompletedRef.current);
      }
    }, 250);

    async function sample() {
      if (controller.signal.aborted || submitted.current) return;
      if (Date.now() >= deadlineRef.current + 350) {
        await completeWithSnapshot(true, bestCompletedRef.current);
        return;
      }
      if (!video.current || !video.current.videoWidth) {
        sampleTimer = window.setTimeout(sample, 100);
        return;
      }

      const canvas = captureFrame(video.current);
      const blob = await canvasToBoundedBlob(canvas);
      if (controller.signal.aborted || submitted.current) return;
      if (!blob || blob.size > 256 * 1024) {
        return fail('Camera frame is too large or unavailable. Retry with a lower camera resolution.');
      }

      const seq = sequenceRef.current++;
      try {
        const result = await faceVerificationApi.sample(
          documentId!,
          activeSession.challengeId,
          activeSession.nonce,
          seq,
          blob,
          controller.signal,
        );
        if (controller.signal.aborted || submitted.current) return;
        consecutiveErrors = 0;
        bestCompletedRef.current = Math.max(bestCompletedRef.current, result.completed);
        setProgress(result);

        if (result.terminal) {
          await completeWithSnapshot(false, result.completed);
          return;
        }
        sampleTimer = window.setTimeout(sample, 80);
      } catch (err) {
        if (controller.signal.aborted || submitted.current) return;
        if (Date.now() >= deadlineRef.current) {
          if (Date.now() >= deadlineRef.current + 350) {
            await completeWithSnapshot(true, bestCompletedRef.current);
          } else {
            sampleTimer = window.setTimeout(sample, 150);
          }
          return;
        }
        const message = err instanceof Error ? err.message : 'Live liveness check failed.';
        const status = (err as { status?: number })?.status;
        if (status === 409 || /expired|no longer active|stale|repeated/i.test(message)) {
          fail(message);
          return;
        }
        consecutiveErrors += 1;
        if (consecutiveErrors > 3) {
          fail(message || 'Live liveness check failed. Retry or request review.');
          return;
        }
        sampleTimer = window.setTimeout(sample, 150);
      }
    }

    void sample();
    return () => {
      controller.abort();
      window.clearTimeout(sampleTimer);
      window.clearInterval(countdownTimer);
    };
  }, [step, documentId, session]);

  const portrait = session?.document.portrait || documentPreview;
  const completedCount = progress?.completed ?? 0;
  const actions = session?.actions ?? ['CENTER', 'BLINK', 'TURN_LEFT', 'TURN_RIGHT'];
  const currentAction = actions[Math.min(completedCount, actions.length - 1)];
  const isGreen = Boolean(progress?.correct);
  const totalDuration = session?.durationSeconds ?? 150;
  const elapsedRatio = Math.min(1, Math.max(0, (totalDuration - secondsLeft) / totalDuration));

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Verify identity"
        className="w-full max-w-3xl max-h-[94dvh] overflow-y-auto rounded-2xl border border-[var(--border-accent)] bg-[var(--bg)] text-[var(--text-1)] shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 p-5 border-b border-[var(--border)]">
          <h3 className="text-sm font-bold font-mono">{title}</h3>
          <div className="flex items-center gap-2">
            {step === 'checking' && (
              <Badge variant={secondsLeft <= 20 ? 'threat' : 'accent'}>
                Time left: {formatTime(secondsLeft)}
              </Badge>
            )}
            {session?.readiness === 'research' && <Badge variant="warning">Research · Review required</Badge>}
            <button
              aria-label="Close"
              onClick={() => {
                stop(true);
                onClose?.();
              }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        {step === 'consent' ? (
          <div className="p-6 space-y-4">
            <Camera className="text-[var(--accent)]" />
            <h4 className="font-bold">Allow live face verification</h4>
            <p className="text-sm leading-relaxed">
              With the traveler's consent, opening the camera immediately starts a live liveness check for up to 2 minutes 30 seconds — no recording button is needed. Live camera frames are evaluated on the server for face visibility, anti-spoofing, and 1:1 matching against this document.
            </p>
            <p className="text-sm text-[var(--text-2)]">
              Keep your face inside the oval guide (green when visible and following instructions, red otherwise) and perform each prompt: look straight ahead, blink both eyes, and turn left and right. If liveness passes, face matching runs automatically; if the time limit is exceeded, liveness fails and a score is recorded.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[1fr_3fr] gap-3 p-4">
              <div className="text-xs font-mono space-y-2">
                <p>{session ? 'Document Portrait' : 'Document'}</p>
                {portrait && (
                  <img src={portrait} alt="Document portrait" className="w-full max-h-48 rounded-lg object-contain" />
                )}
                {session && <span className="text-[var(--safe)] block">1 face detected</span>}
                {step === 'checking' && (
                  <div className="space-y-1.5 pt-2">
                    <p className="text-[10px] uppercase text-[var(--text-3)]">Tasks ({completedCount}/{actions.length})</p>
                    {actions.map((action, idx) => {
                      const done = idx < completedCount;
                      const active = idx === completedCount;
                      return (
                        <div
                          key={action}
                          className={`flex items-center gap-1.5 rounded px-2 py-1 text-[11px] border ${
                            done
                              ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400'
                              : active
                                ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text-1)] font-bold'
                                : 'border-[var(--border)] text-[var(--text-3)]'
                          }`}
                        >
                          <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${done ? 'text-emerald-400' : 'opacity-30'}`} />
                          <span>{TASK_LABELS[action].short}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="relative bg-black rounded-lg overflow-hidden self-center" style={{ aspectRatio: aspect }}>
                <video ref={video} muted playsInline autoPlay className="w-full h-full object-contain -scale-x-100" />
                <div
                  data-testid="face-guide-boundary"
                  data-aligned={step === 'checking' ? String(isGreen) : 'idle'}
                  className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[38%] h-[88%] rounded-[50%] border-4 transition-colors duration-150 ${
                    step === 'checking'
                      ? isGreen
                        ? 'border-emerald-400 shadow-[0_0_24px_rgba(52,211,153,0.65)]'
                        : 'border-red-500 shadow-[0_0_24px_rgba(239,68,68,0.6)]'
                      : 'border-[var(--accent)]/75'
                  }`}
                />
                {step === 'checking' && (
                  <div className="absolute top-3 left-3">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-bold backdrop-blur-sm ${
                        isGreen
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/60'
                          : 'bg-red-500/20 text-red-300 border border-red-400/60'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${isGreen ? 'bg-emerald-400' : 'bg-red-400'}`} />
                      {isGreen ? 'Face visible · Instruction followed' : 'Adjust face / follow prompt'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 pb-4 text-sm font-mono space-y-2" role="status" aria-live="polite">
              {step === 'loading' && 'Checking the portrait and opening the camera…'}
              {step === 'error' && <span className="text-[var(--threat)]">{error}</span>}
              {step === 'checking' && session && (
                <div className="space-y-2">
                  <strong className="block text-center text-lg">
                    Task {Math.min(completedCount + 1, actions.length)}/{actions.length} · {TASK_LABELS[currentAction].prompt}
                  </strong>
                  <p className={`text-center text-xs ${isGreen ? 'text-emerald-400' : 'text-red-400'}`}>
                    {progress?.hint || 'Center your face inside the oval guide.'}
                  </p>
                  <progress aria-label="Time limit progress" className="w-full accent-teal-500" max={1} value={elapsedRatio} />
                </div>
              )}
            </div>
          </>
        )}

        <footer className="p-4 flex flex-wrap justify-between gap-3 border-t border-[var(--border)]">
          <Button
            variant="outline"
            onClick={() => {
              stop(true);
              onManualReviewRequired?.();
            }}
          >
            Request manual review
          </Button>
          {step === 'consent' && <Button onClick={begin}>I consent · Open camera</Button>}
          {step === 'error' && <Button onClick={begin}>Retry verification</Button>}
          {step === 'checking' && (
            <Button variant="outline" onClick={begin}>
              Restart check
            </Button>
          )}
        </footer>
      </section>
    </div>
  );
}

export function CameraCapture(props: CameraCaptureProps) {
  return props.isOpen && props.documentId ? <Session key={props.documentId} {...props} /> : null;
}
