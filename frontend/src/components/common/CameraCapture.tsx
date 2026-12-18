// src/components/common/CameraCapture.tsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  CameraOff,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  Scan,
  ShieldCheck,
  RotateCcw,
  ArrowLeft,
  ArrowRight,
  Focus,
  Check,
  Sparkles,
  Zap,
} from 'lucide-react';
import { Button, Badge, Card, cn } from '../ui';
import { faceVerificationApi, LivenessChallenge } from '../../lib/api/faceVerification.api';

const actionTitle: Record<string, string> = {
  CENTER: 'Center face',
  TURN_LEFT: 'Turn left ←',
  TURN_RIGHT: 'Turn right →',
};

const actionInstruction: Record<string, string> = {
  CENTER: 'Look straight at the camera',
  TURN_LEFT: 'Turn your head slowly to the left',
  TURN_RIGHT: 'Turn your head slowly to the right',
};

export type LivenessStage = 'CENTER' | 'TURN_LEFT' | 'TURN_RIGHT' | 'CHALLENGE_RECORDED';

export interface LivenessCapture {
  challengeId: string;
  nonce: string;
  videoBase64: string;
}

export interface CameraCaptureProps {
  onCapture: (base64Image: string, blob: Blob, livenessCapture?: LivenessCapture) => void;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  isOpen?: boolean;
  documentId?: string;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({
  onCapture,
  onClose,
  title = 'Live Biometric Face Capture & Liveness',
  subtitle = 'Record the server-issued challenge; the server decides whether liveness passed.',
  isOpen = true,
  documentId,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);


  const streamRef = useRef<MediaStream | null>(null);
  const attemptRef = useRef(0);
  const [isStreaming, setIsStreaming] = useState(false);
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isShutterActive, setIsShutterActive] = useState(false);

  // Liveness Challenge States
  const [isLivenessMode, setIsLivenessMode] = useState(true);
  const [currentStage, setCurrentStage] = useState<LivenessStage>('CENTER');
  const [completedStages, setCompletedStages] = useState<string[]>([]);
  const [stageProgress, setStageProgress] = useState(0); // 0 to 100
  const [livenessError, setLivenessError] = useState<string | null>(null);
  const [serverChallenge, setServerChallenge] = useState<LivenessChallenge | null>(null);
  const [challengeLoading, setChallengeLoading] = useState(false);
  const [isRecordingChallenge, setIsRecordingChallenge] = useState(false);
  const [livenessCapture, setLivenessCapture] = useState<LivenessCapture | null>(null);
  const [challengeGeneration, setChallengeGeneration] = useState(0);

  // Audio / Chime synthesis for feedback
  const playFeedbackChime = (type: 'stage' | 'success' | 'fail') => {
    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'stage') {
        osc.frequency.setValueAtTime(587.33, audioCtx.currentTime); // D5
        osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.15); // A5
        gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.18);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.18);
      } else if (type === 'success') {
        osc.frequency.setValueAtTime(523.25, audioCtx.currentTime); // C5
        osc.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.1); // E5
        osc.frequency.setValueAtTime(783.99, audioCtx.currentTime + 0.2); // G5
        osc.frequency.setValueAtTime(1046.5, audioCtx.currentTime + 0.3); // C6
        gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.45);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.45);
      } else if (type === 'fail') {
        osc.frequency.setValueAtTime(220, audioCtx.currentTime);
        osc.frequency.setValueAtTime(180, audioCtx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);
      }
    } catch {}
  };

  // Initialize camera stream
  const startCamera = useCallback(async () => {
    setCameraError(null);
    setLivenessError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Webcam capture is not supported in this browser or requires an HTTPS / localhost connection.');
      }

      const attempt = ++attemptRef.current;
      streamRef.current?.getTracks().forEach(track => track.stop());

      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (attempt !== attemptRef.current || !videoRef.current) {
        mediaStream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = mediaStream;
      if (videoRef.current) {
        videoRef.current.srcObject = mediaStream;
        await videoRef.current.play();
        if (attempt === attemptRef.current) setIsStreaming(true);
      }
    } catch (err: any) {
      console.error('Camera initialization error:', err);
      let errorMsg = 'Failed to access camera.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        errorMsg = 'Camera permission was denied. Please allow camera access in your browser address bar.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        errorMsg = 'No camera device detected on your hardware.';
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        errorMsg = 'Camera is currently locked or in use by another application.';
      } else if (err.message) {
        errorMsg = err.message;
      }
      setCameraError(errorMsg);
      setIsStreaming(false);
    }
  }, []);

  // Clean up camera on unmount or close
  const stopCamera = useCallback(() => {
    if (stageTimerRef.current !== null) {
      window.clearInterval(stageTimerRef.current);
      stageTimerRef.current = null;
    }
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    recorderRef.current = null;
    ++attemptRef.current;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setIsRecordingChallenge(false);
    setCountdown(null);
    setCapturedPreview(null);
    setCapturedBlob(null);
    setLivenessCapture(null);
    setServerChallenge(null);
    setIsStreaming(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      setIsLivenessMode(Boolean(documentId));
      setCurrentStage('CENTER');
      setCompletedStages([]);
      setStageProgress(0);
      setCameraError(null);
      if (!documentId) startCamera();
    } else {
      stopCamera();
    }

    return () => {
      stopCamera();
    };
  }, [isOpen, documentId]);

  // Reset Liveness State Machine
  const resetLivenessChallenge = () => {
    setCurrentStage('CENTER');
    setCompletedStages([]);
    setStageProgress(0);
    setLivenessError(null);
    setLivenessCapture(null);
    setServerChallenge(null);
    setChallengeGeneration((value) => value + 1);
  };

  // Obtain a fresh challenge for every capture attempt. Browser motion heuristics never decide liveness.
  useEffect(() => {
    if (!isOpen || !isLivenessMode || !documentId) return;
    let cancelled = false;
    setChallengeLoading(true);
    setCameraError(null);
    setServerChallenge(null);
    setLivenessError(null);
    faceVerificationApi.createLivenessChallenge(documentId)
      .then((challenge) => {
        if (!cancelled) {
          if (challenge.readiness !== 'ready') {
            stopCamera();
            setCameraError(challenge.readiness === 'uncalibrated'
              ? 'Face comparison is paused until the server has validated liveness settings. Retaking a selfie will not help. Request manual review.'
              : 'Cannot confirm server readiness. Check the AI service and retry.');
            return;
          }
          if (!streamRef.current?.active) startCamera();
          setServerChallenge(challenge);
          setCurrentStage(challenge.actions[0] || 'CENTER');
        }
      })
      .catch((error: any) => {
        if (!cancelled) { stopCamera(); setCameraError(error?.message || 'Could not obtain a liveness challenge from the server.'); }
      })
      .finally(() => {
        if (!cancelled) setChallengeLoading(false);
      });
    return () => { cancelled = true; };
  }, [isOpen, isLivenessMode, documentId, challengeGeneration, startCamera, stopCamera]);

  // Capture frame to canvas
  const handleSnapFrame = useCallback(() => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;

    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Flash shutter animation
    setIsShutterActive(true);
    setTimeout(() => setIsShutterActive(false), 200);

    // Draw mirrored video frame to canvas
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, width, height);

    const base64 = canvas.toDataURL('image/jpeg', 0.95);
    setCapturedPreview(base64);

    canvas.toBlob(
      (blob) => {
        if (blob) {
          setCapturedBlob(blob);
        }
      },
      'image/jpeg',
      0.95
    );
  }, []);

  const handleStartChallenge = () => {
    if (!serverChallenge || !videoRef.current?.srcObject) {
      setLivenessError('Wait for the server challenge and camera feed before starting.');
      return;
    }
    const video = videoRef.current;
    const sample = document.createElement('canvas');
    sample.width = 64;
    sample.height = 48;
    const ctx = sample.getContext('2d');
    if (video.readyState < 2 || !ctx) {
      setLivenessError('Wait for the live camera preview before recording.');
      return;
    }
    ctx.drawImage(video, 0, 0, sample.width, sample.height);
    const pixels = ctx.getImageData(0, 0, sample.width, sample.height).data;
    let sum = 0, squared = 0;
    const count = pixels.length / 4;
    for (let i = 0; i < pixels.length; i += 4) {
      const light = 0.299 * pixels[i] + 0.587 * pixels[i+1] + 0.114 * pixels[i+2];
      sum += light;
      squared += light * light;
    }
    if (sum / count < 22 || squared / count - (sum / count) ** 2 < 36) {
      setLivenessError('Camera is dark or covered. Uncover the lens and light your face from the front.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setLivenessError('This browser cannot record the challenge video. Use a supported browser or request manual review.');
      return;
    }

    const mimeType = ['video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setLivenessError('This browser cannot record the required video format. Use a supported browser or request manual review.');
      return;
    }

    try {
      const recorder = new MediaRecorder(videoRef.current.srcObject as MediaStream, {
        mimeType,
        videoBitsPerSecond: 400_000,
      });
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      setLivenessCapture(null);
      setCapturedPreview(null);
      setCapturedBlob(null);
      setLivenessError(null);
      setIsRecordingChallenge(true);
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        if (recorderRef.current !== recorder) return;
        setIsRecordingChallenge(false);
        if (stageTimerRef.current !== null) {
          window.clearInterval(stageTimerRef.current);
          stageTimerRef.current = null;
        }
        const videoBlob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          if (recorderRef.current !== recorder) return;
          const videoBase64 = String(reader.result || '');
          if (!videoBase64.startsWith('data:video/')) {
            setLivenessError('The recorded sequence could not be prepared for server verification.');
            return;
          }
          setLivenessCapture({
            challengeId: serverChallenge.challengeId,
            nonce: serverChallenge.nonce,
            videoBase64: 'data:video/webm;base64,' + videoBase64.slice(videoBase64.indexOf(',') + 1),
          });
          setCurrentStage('CHALLENGE_RECORDED');
          setCompletedStages(serverChallenge.actions);
          setStageProgress(100);
          setCountdown(null);
          handleSnapFrame();
        };
        reader.onerror = () => setLivenessError('The recorded sequence could not be read. Please retry.');
        reader.readAsDataURL(videoBlob);
      };

      recorder.start(100);
      const durationMs = serverChallenge.durationSeconds * 1000;
      const perActionMs = durationMs / serverChallenge.actions.length;
      const startedAt = Date.now();
      setCountdown(serverChallenge.durationSeconds);
      stageTimerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedAt;
        const stageIndex = Math.min(serverChallenge.actions.length - 1, Math.floor(elapsed / perActionMs));
        setCurrentStage(serverChallenge.actions[stageIndex]);
        setCompletedStages(serverChallenge.actions.slice(0, stageIndex));
        setStageProgress(Math.min(100, Math.round(((elapsed % perActionMs) / perActionMs) * 100)));
        setCountdown(Math.max(0, Math.ceil((durationMs - elapsed) / 1000)));
        if (elapsed >= durationMs && recorder.state === 'recording') recorder.stop();
      }, 100);
    } catch (error: any) {
      setIsRecordingChallenge(false);
      setLivenessError(error?.message || 'Could not start challenge recording.');
    }
  };

  // Trigger 3-second countdown snapshot
  const handleStartCountdown = () => {
    setCountdown(3);
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          handleSnapFrame();
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  // Retake photo
  const handleRetake = () => {
    setCapturedPreview(null);
    setCapturedBlob(null);
    resetLivenessChallenge();
    if (!isStreaming && !documentId) startCamera();
  };

  // Confirm and send
  const handleConfirm = () => {
    if (!capturedPreview || !capturedBlob || (documentId && !recorderRef.current)) return;
    if ((documentId || isLivenessMode) && !livenessCapture) {
      setLivenessError('Record the server-issued challenge before submitting a face match.');
      return;
    }
    stopCamera();
    onCapture(capturedPreview, capturedBlob, livenessCapture || undefined);
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-accent)] bg-[var(--bg)] shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-muted)] text-[var(--accent)]">
                <Scan className="h-5 w-5 animate-pulse" />
              </div>
              <div>
                <h3 className="text-sm font-bold tracking-tight text-[var(--text-1)] font-mono flex items-center gap-2">
                  {title}
                  <Badge variant={serverChallenge ? 'accent' : 'warning'} size="sm">
                    {serverChallenge ? 'Server Challenge Issued' : cameraError ? 'Unavailable' : 'Checking server'}
                  </Badge>
                </h3>
                <p className="text-[11px] text-[var(--text-3)] font-mono">{subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!documentId && <button
                onClick={() => setIsLivenessMode(!isLivenessMode)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold transition-all border flex items-center gap-1',
                  isLivenessMode
                    ? 'border-[var(--safe)]/50 bg-[var(--safe)]/10 text-[var(--safe)]'
                    : 'border-[var(--border)] bg-[var(--surface-raised)] text-[var(--text-3)]'
                )}
              >
                <Zap className="w-3 h-3" />
                {isLivenessMode ? 'Server Challenge' : 'Quick Snapshot · No Match'}
              </button>}

              <button
                onClick={() => {
                  stopCamera();
                  onClose?.();
                }}
                className="rounded-lg p-1.5 text-[var(--text-3)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-1)] transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Liveness Challenge Stage Progress Bar */}
          {isLivenessMode && !capturedPreview && (
            <div className="bg-[var(--surface)] border-b border-[var(--border)] px-5 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-3 w-full">
                {(serverChallenge?.actions || []).map((action, index) => (
                  <div
                    key={`${action}-${index}`}
                    className={cn(
                      'flex-1 flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-mono transition-all',
                      completedStages.includes(action) && currentStage !== 'CHALLENGE_RECORDED'
                        ? 'border-[var(--safe)]/50 bg-[var(--safe)]/10 text-[var(--safe)]'
                        : currentStage === action
                          ? 'border-[var(--accent)] bg-[var(--accent-muted)] text-[var(--text-1)] shadow-sm'
                          : 'border-[var(--border)] bg-[var(--surface-raised)] text-[var(--text-3)]'
                    )}
                  >
                    <span className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold border border-current">{index + 1}</span>
                    <span className="truncate font-bold">{index + 1}. {actionTitle[action]}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Camera Viewport */}
          <div className="relative aspect-video w-full overflow-hidden bg-black flex items-center justify-center">
            {/* Shutter flash */}
            {isShutterActive && (
              <div className="absolute inset-0 z-30 bg-white opacity-80 transition-opacity duration-200" />
            )}

            {/* Error state */}
            {cameraError ? (
              <div className="flex flex-col items-center justify-center p-8 text-center max-w-md">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--threat)]/20 text-[var(--threat)]">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <h4 className="text-sm font-bold text-[var(--text-1)] mb-1">{documentId && !serverChallenge ? 'Live verification unavailable' : 'Camera stream unavailable'}</h4>
                <p className="text-xs text-[var(--threat)] font-mono mb-4">{cameraError}</p>
                <Button size="sm" variant="outline" onClick={documentId ? resetLivenessChallenge : startCamera} icon={<RefreshCw className="w-3.5 h-3.5" />}>
                  Retry connection
                </Button>
              </div>
            ) : capturedPreview ? (
              /* Captured snapshot view */
              <div className="relative h-full w-full">
                <img
                  src={capturedPreview}
                  alt="Captured Biometric Face"
                  className="h-full w-full object-cover"
                />
                <div className="absolute top-3 left-3 z-20 flex items-center gap-2">
                  <Badge variant="warning" size="sm" dot>Snapshot prepared</Badge>
                  {livenessCapture && <Badge variant="accent" size="sm">Awaiting server verdict</Badge>}
                </div>
              </div>
            ) : (
              /* Live video stream with active biometric guide */
              <div className="relative h-full w-full flex items-center justify-center">
                <video
                  ref={(video) => {
                    videoRef.current = video;
                    if (video && streamRef.current && !video.srcObject) video.srcObject = streamRef.current;
                  }}
                  autoPlay
                  playsInline
                  muted
                  style={{ transform: 'scaleX(-1)' }}
                  className="h-full w-full object-cover"
                />

                {/* Biometric Oval Face Guide Overlay with Active Liveness Directions */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  {/* Oval framing aperture */}
                  <div
                    className={cn(
                      'relative h-64 w-48 rounded-[50%] border-2 transition-all duration-300 flex items-center justify-center shadow-[0_0_30px_rgba(0,0,0,0.5)]',
                      currentStage === 'CHALLENGE_RECORDED'
                        ? 'border-[var(--warning)] shadow-[0_0_35px_rgba(234,179,8,0.25)]'
                        : stageProgress > 40
                        ? 'border-[var(--safe)]/80 shadow-[0_0_25px_rgba(34,197,94,0.3)]'
                        : 'border-dashed border-[var(--accent)]/70 shadow-[0_0_25px_rgba(34,197,94,0.2)]'
                    )}
                  >
                    {/* SVG Circular Progress Ring */}
                    {isLivenessMode && (
                      <svg className="absolute inset-0 -m-1 h-[264px] w-[200px] pointer-events-none" viewBox="0 0 200 264">
                        <ellipse
                          cx="100"
                          cy="132"
                          rx="96"
                          ry="128"
                          fill="none"
                          stroke="rgba(34, 197, 94, 0.15)"
                          strokeWidth="4"
                        />
                        <ellipse
                          cx="100"
                          cy="132"
                          rx="96"
                          ry="128"
                          fill="none"
                          stroke="var(--safe)"
                          strokeWidth="5"
                          strokeDasharray="704"
                          strokeDashoffset={704 - (704 * stageProgress) / 100}
                          strokeLinecap="round"
                          className="transition-all duration-150"
                        />
                      </svg>
                    )}

                    {/* Crosshairs */}
                    <div className="absolute -top-3 left-1/2 h-6 w-[1px] -translate-x-1/2 bg-[var(--accent)]" />
                    <div className="absolute -bottom-3 left-1/2 h-6 w-[1px] -translate-x-1/2 bg-[var(--accent)]" />
                    <div className="absolute top-1/2 -left-3 h-[1px] w-6 -translate-y-1/2 bg-[var(--accent)]" />
                    <div className="absolute top-1/2 -right-3 h-[1px] w-6 -translate-y-1/2 bg-[var(--accent)]" />

                    {/* Stage Visual Icons */}
                    {isLivenessMode && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        {currentStage === 'CENTER' && (
                          <motion.div
                            initial={{ scale: 0.8, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            className="flex flex-col items-center gap-1 text-[var(--accent)]"
                          >
                            <Focus className="w-8 h-8 animate-pulse text-[var(--accent)] drop-shadow" />
                          </motion.div>
                        )}

                        {currentStage === 'TURN_LEFT' && (
                          <motion.div
                            initial={{ x: 20, opacity: 0 }}
                            animate={{ x: [-10, -25, -10], opacity: 1 }}
                            transition={{ repeat: Infinity, duration: 1.5 }}
                            className="flex flex-col items-center gap-1 text-[var(--safe)] drop-shadow-md"
                          >
                            <ArrowLeft className="w-12 h-12 stroke-[3]" />
                            <span className="text-[10px] font-bold font-mono bg-black/70 px-2 py-0.5 rounded text-white">TURN LEFT</span>
                          </motion.div>
                        )}

                        {currentStage === 'TURN_RIGHT' && (
                          <motion.div
                            initial={{ x: -20, opacity: 0 }}
                            animate={{ x: [10, 25, 10], opacity: 1 }}
                            transition={{ repeat: Infinity, duration: 1.5 }}
                            className="flex flex-col items-center gap-1 text-[var(--safe)] drop-shadow-md"
                          >
                            <ArrowRight className="w-12 h-12 stroke-[3]" />
                            <span className="text-[10px] font-bold font-mono bg-black/70 px-2 py-0.5 rounded text-white">TURN RIGHT</span>
                          </motion.div>
                        )}

                        {currentStage === 'CHALLENGE_RECORDED' && (
                          <motion.div
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1.1, opacity: 1 }}
                            className="flex flex-col items-center gap-1 text-[var(--warning)]"
                          >
                            <div className="w-12 h-12 rounded-full bg-[var(--warning)] text-black flex items-center justify-center shadow-lg">
                              <AlertCircle className="w-8 h-8 stroke-[3]" />
                            </div>
                          </motion.div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Dynamic Instruction Pill */}
                  <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/75 backdrop-blur-md px-4 py-1.5 text-xs font-mono font-bold text-white border border-[var(--border-accent)] shadow-xl flex items-center gap-2">
                    {isLivenessMode ? (
                      <>
                        {currentStage === 'CENTER' && (
                          <>
                            <span className="w-2 h-2 rounded-full bg-[var(--accent)] animate-ping" />
                            <span>{actionInstruction.CENTER.toUpperCase()}{isRecordingChallenge ? ` · ${countdown ?? 0}s` : ''}</span>
                          </>
                        )}
                        {currentStage === 'TURN_LEFT' && (
                          <>
                            <span className="w-2 h-2 rounded-full bg-[var(--safe)] animate-pulse" />
                            <span className="text-[var(--safe)]">{actionInstruction.TURN_LEFT.toUpperCase()}{isRecordingChallenge ? ` · ${countdown ?? 0}s` : ''}</span>
                          </>
                        )}
                        {currentStage === 'TURN_RIGHT' && (
                          <>
                            <span className="w-2 h-2 rounded-full bg-[var(--safe)] animate-pulse" />
                            <span className="text-[var(--safe)]">{actionInstruction.TURN_RIGHT.toUpperCase()}{isRecordingChallenge ? ` · ${countdown ?? 0}s` : ''}</span>
                          </>
                        )}
                        {currentStage === 'CHALLENGE_RECORDED' && (
                          <>
                            <AlertCircle className="w-4 h-4 text-[var(--warning)]" />
                            <span className="text-[var(--warning)]">CHALLENGE RECORDED · AWAITING SERVER</span>
                          </>
                        )}
                      </>
                    ) : (
                      <span>ALIGN FACE INSIDE RETICLE</span>
                    )}
                  </div>
                </div>

                {/* Countdown overlay */}
                {livenessError && (
                  <div className="absolute top-3 left-3 right-3 z-30 rounded-lg border border-[var(--threat)]/50 bg-black/80 px-3 py-2 text-xs font-mono text-[var(--threat)]">
                    {livenessError}
                  </div>
                )}
                {countdown !== null && (
                  <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 backdrop-blur-sm">
                    <motion.div
                      key={countdown}
                      initial={{ scale: 1.8, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.5, opacity: 0 }}
                      className="text-7xl font-bold font-mono text-[var(--accent)]"
                    >
                      {countdown}
                    </motion.div>
                  </div>
                )}
              </div>
            )}

            {/* Hidden canvas for image extraction */}
            <canvas ref={canvasRef} className="hidden" />
          </div>

          {/* Footer Controls */}
          <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--surface)] px-5 py-3.5">
            <div className="flex items-center gap-2">
              {isStreaming && !capturedPreview && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={stopCamera}
                  icon={<CameraOff className="w-3.5 h-3.5 text-[var(--text-3)]" />}
                >
                  Pause Feed
                </Button>
              )}
              {!documentId && !isStreaming && !capturedPreview && !cameraError && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={startCamera}
                  icon={<Camera className="w-3.5 h-3.5" />}
                >
                  Resume Feed
                </Button>
              )}
              {isLivenessMode && !capturedPreview && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={resetLivenessChallenge}
                  icon={<RotateCcw className="w-3.5 h-3.5 text-[var(--text-3)]" />}
                >
                  Restart Challenge
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {capturedPreview ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleRetake}
                    icon={<RotateCcw className="w-3.5 h-3.5" />}
                  >
                    Retake Photo
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleConfirm}
                    icon={<ShieldCheck className="w-4 h-4" />}
                  >
                    Confirm & Verify Face
                  </Button>
                </>
              ) : (
                <>
                  {isLivenessMode ? (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={handleStartChallenge}
                      disabled={!isStreaming || !serverChallenge || challengeLoading || isRecordingChallenge || countdown !== null}
                      icon={<ShieldCheck className="w-4 h-4" />}
                    >
                      {challengeLoading ? 'Requesting Challenge…' : isRecordingChallenge ? 'Recording Challenge…' : 'Start Server Challenge'}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => handleSnapFrame()}
                      disabled={!isStreaming || countdown !== null}
                      icon={<Camera className="w-4 h-4" />}
                    >
                      Quick Snapshot · Manual Review
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
