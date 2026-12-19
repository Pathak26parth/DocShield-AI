"""
DocShield AI — Phase 5: Active Liveness Detection Module
Head-Pose & Facial Landmark Tracking using MediaPipe Face Mesh & OpenCV.

Pipeline:
  Live Video Stream / Frame Sequence
             ↓
  MediaPipe Face Mesh (478 3D Canonical Landmarks + Transformation Matrix)
             ↓
  Head Pose Estimation (Yaw, Pitch, Roll in Degrees & Landmark Geometry)
             ↓
  Active Challenge State Machine (Center → Turn Left → Turn Right)
             ↓
  Smoothing & Temporal Debounce Verification
             ↓
  Standard Output: { "liveness": { "status": "PASS" | "FAIL", "confidence": float, ... } }
"""

from dataclasses import dataclass, field
from enum import Enum
from functools import lru_cache
import base64
import json
import logging
import math
import os
from pathlib import Path
import time
from typing import Any, Dict, Generator, Iterable, List, Optional, Tuple, Union
import urllib.request

import cv2
import numpy as np

logger = logging.getLogger("docshield.face.liveness")

# Default model download location and URL
DEFAULT_MODEL_URL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
MODEL_FILENAME = "face_landmarker.task"


class LivenessStatus(str, Enum):
    """Overall liveness evaluation outcome."""
    PASS = "PASS"
    FAIL = "FAIL"
    IN_PROGRESS = "IN_PROGRESS"


class LivenessStage(str, Enum):
    """Sequential stages of the active liveness challenge."""
    INITIALIZING = "INITIALIZING"
    CENTER = "CENTER"
    TURN_LEFT = "TURN_LEFT"
    TURN_RIGHT = "TURN_RIGHT"
    PASSED = "PASSED"
    FAILED = "FAILED"


# --- Custom Exception Classes ---

class LivenessError(Exception):
    """Base exception for liveness detection failures."""
    def __init__(self, message: str, error_code: str = "LIVENESS_FAILED", details: Optional[dict] = None):
        super().__init__(message)
        self.message = message
        self.error_code = error_code
        self.details = details or {}


class NoFaceInFrameError(LivenessError):
    """Raised when no face is found in input frames during liveness evaluation."""
    def __init__(self, message: str = "No face detected in video stream.", details: Optional[dict] = None):
        super().__init__(message, error_code="NO_FACE_DETECTED", details=details)


class MultipleFacesInFrameError(LivenessError):
    """Raised when multiple faces are detected in a scene."""
    def __init__(self, count: int, message: Optional[str] = None, details: Optional[dict] = None):
        msg = message or f"Multiple faces detected ({count}). Exactly one face required for liveness challenge."
        super().__init__(msg, error_code="MULTIPLE_FACES_DETECTED", details=details or {"count": count})


class LivenessChallengeTimeoutError(LivenessError):
    """Raised when the user fails to complete the challenge within the allowed time limit."""
    def __init__(self, message: str = "Liveness challenge timed out before required movements were completed.", details: Optional[dict] = None):
        super().__init__(message, error_code="CHALLENGE_TIMEOUT", details=details)


@dataclass
class HeadPose:
    """Estimated head orientation angles in degrees and landmark geometry."""
    pitch: float  # Up / Down angle (degrees)
    yaw: float    # Left / Right rotation (negative = Left, positive = Right)
    roll: float   # Lateral head tilt (degrees)
    nose_ratio: float = 1.0  # Horizontal landmark asymmetry ratio (left vs right cheek)
    face_center: Tuple[float, float] = (0.0, 0.0)  # Normalized (x, y)
    face_size: float = 0.0  # Normalized face bounding box diagonal
    has_3d_transform: bool = False

    def to_dict(self) -> Dict[str, float]:
        return {
            "pitch": round(float(self.pitch), 2),
            "yaw": round(float(self.yaw), 2),
            "roll": round(float(self.roll), 2),
            "nose_ratio": round(float(self.nose_ratio), 3),
        }


@dataclass
class LivenessResult:
    """
    Structured outcome of the active liveness detection verification.
    """
    status: str  # "PASS" or "FAIL"
    confidence: Optional[float]  # Only present when calibrated.
    reason: Optional[str] = None  # Rejection reason on failure
    stages_completed: List[str] = field(default_factory=list)
    total_frames_processed: int = 0
    elapsed_time_sec: float = 0.0
    details: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        """Convert result to a comprehensive dictionary."""
        res: Dict[str, Any] = {"status": self.status}
        if self.confidence is not None:
            res["confidence"] = round(float(self.confidence), 4)
        if self.reason:
            res["reason"] = self.reason
        res["stages_completed"] = self.stages_completed
        res["total_frames_processed"] = self.total_frames_processed
        res["elapsed_time_sec"] = round(float(self.elapsed_time_sec), 3)
        if self.details:
            res["details"] = self.details
        return res

    def to_standard_response(self) -> Dict[str, Any]:
        """
        Return standard JSON schema required by backend & specifications:
        Success: { "liveness": { "status": "PASS", "confidence": 0.94 } }
        Failure: { "liveness": { "status": "FAIL", "confidence": 0.20, "reason": "..." } }
        """
        data: Dict[str, Any] = {"status": self.status}
        if self.confidence is not None:
            data["confidence"] = round(float(self.confidence), 2)
        if self.reason:
            data["reason"] = self.reason
        for key in ("reason_code", "retake_hint", "calibration_status", "spoof_probability", "spoof_cues", "challenge_actions"):
            if key in self.details:
                data[key] = self.details[key]
        return {"liveness": data}


@dataclass
class FrameLivenessState:
    """State of a single video frame during real-time streaming feedback."""
    stage: LivenessStage
    instruction: str
    pose: Optional[HeadPose]
    faces_detected: int
    debounce_progress: float  # 0.0 to 1.0 (how close the current action is to completion)
    is_completed: bool
    is_failed: bool
    error_message: Optional[str] = None


def _get_model_path() -> Path:
    """Locate or download the MediaPipe face_landmarker.task model file."""
    # Possible search paths
    search_dirs = [
        Path(__file__).resolve().parent / "models",
        Path(__file__).resolve().parent.parent / "face" / "models",
        Path(__file__).resolve().parent.parent / "AI" / "face" / "models",
        Path.home() / ".docshield" / "models",
    ]

    for d in search_dirs:
        candidate = d / MODEL_FILENAME
        if candidate.exists() and candidate.stat().st_size > 1000000:
            return candidate

    # If not found, download to the package's local models directory
    target_dir = Path(__file__).resolve().parent / "models"
    target_dir.mkdir(parents=True, exist_ok=True)
    target_path = target_dir / MODEL_FILENAME

    logger.info("Downloading MediaPipe face landmarker model to %s...", target_path)
    try:
        urllib.request.urlretrieve(DEFAULT_MODEL_URL, str(target_path))
        logger.info("Model downloaded successfully (%d bytes).", target_path.stat().st_size)
        return target_path
    except Exception as e:
        logger.error("Failed to download FaceLandmarker model: %s", e)
        raise RuntimeError(
            f"Failed to obtain MediaPipe Face Landmarker model asset. Please ensure internet access or place {MODEL_FILENAME} in {target_dir}."
        ) from e


class LivenessDetector:
    """
    Core MediaPipe Face Mesh & Landmark analysis engine.
    Extracts 478 3D landmarks and calculates 3D head pose angles (pitch, yaw, roll).
    """

    def __init__(self, model_path: Optional[Union[str, Path]] = None):
        """
        Initialize the MediaPipe Face Landmarker.
        """
        import mediapipe as mp
        from mediapipe.tasks import python
        from mediapipe.tasks.python import vision

        self.mp = mp
        self.vision = vision
        self.python = python

        if model_path is None:
            self.model_path = _get_model_path()
        else:
            self.model_path = Path(model_path)

        base_options = python.BaseOptions(model_asset_path=str(self.model_path.resolve()))
        options = vision.FaceLandmarkerOptions(
            base_options=base_options,
            output_face_blendshapes=False,
            output_facial_transformation_matrixes=True,
            num_faces=4,
            min_face_detection_confidence=0.40,
            min_face_presence_confidence=0.40,
            min_tracking_confidence=0.40,
        )
        self.landmarker = vision.FaceLandmarker.create_from_options(options)

    def extract_landmarks_and_pose(
        self, frame_bgr: np.ndarray
    ) -> Tuple[int, Optional[HeadPose], Optional[List[Any]]]:
        """
        Analyze a single BGR frame.

        Returns:
            Tuple: (faces_detected_count, primary_head_pose, raw_landmarks)
        """
        if frame_bgr is None or frame_bgr.size == 0:
            return 0, None, None

        h, w = frame_bgr.shape[:2]
        img_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        mp_image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=img_rgb)
        detection_result = self.landmarker.detect(mp_image)

        face_count = len(detection_result.face_landmarks)
        if face_count == 0:
            return 0, None, None

        landmarks = detection_result.face_landmarks[0]

        # 1. 3D Facial Transformation Matrix Euler angles
        pitch_mat, yaw_mat, roll_mat = 0.0, 0.0, 0.0
        matrix_available = False
        if detection_result.facial_transformation_matrixes:
            mat = detection_result.facial_transformation_matrixes[0]
            if mat is not None and mat.shape == (4, 4):
                rot = mat[:3, :3]
                sy = np.sqrt(rot[0, 0] * rot[0, 0] + rot[1, 0] * rot[1, 0])
                if sy > 1e-6:
                    x = np.arctan2(rot[2, 1], rot[2, 2])
                    y = np.arctan2(-rot[2, 0], sy)
                    z = np.arctan2(rot[1, 0], rot[0, 0])
                else:
                    x = np.arctan2(-rot[1, 2], rot[1, 1])
                    y = np.arctan2(-rot[2, 0], sy)
                    z = 0.0
                pitch_mat = float(np.degrees(x))
                yaw_mat = float(np.degrees(y))
                roll_mat = float(np.degrees(z))
                matrix_available = True

        # 2. Geometric Landmarks Calculation
        nose_pt = landmarks[1] if len(landmarks) > 1 else landmarks[0]
        left_cheek = landmarks[234] if len(landmarks) > 234 else landmarks[0]
        right_cheek = landmarks[454] if len(landmarks) > 454 else landmarks[-1]
        forehead = landmarks[10] if len(landmarks) > 10 else landmarks[0]
        chin = landmarks[152] if len(landmarks) > 152 else landmarks[-1]

        # Horizontal face width and midpoint
        face_w_norm = max(1e-5, abs(right_cheek.x - left_cheek.x))
        mid_x = (left_cheek.x + right_cheek.x) / 2.0
        offset_x = nose_pt.x - mid_x
        norm_offset = offset_x / (face_w_norm / 2.0)
        geom_yaw = float(np.arcsin(np.clip(norm_offset, -1.0, 1.0)) * 180.0 / np.pi)

        # Left vs right cheek distances from nose
        d_left = abs(nose_pt.x - left_cheek.x)
        d_right = abs(right_cheek.x - nose_pt.x)
        ratio = (d_left / max(d_right, 1e-5)) if d_right > 1e-5 else 1.0

        # Vertical face height and pitch
        face_h_norm = max(1e-5, abs(chin.y - forehead.y))
        mid_y = (forehead.y + chin.y) / 2.0
        offset_y = nose_pt.y - mid_y
        norm_pitch = offset_y / (face_h_norm / 2.0)
        geom_pitch = float(np.arcsin(np.clip(norm_pitch, -1.0, 1.0)) * 180.0 / np.pi)

        # Estimate face size & center
        face_size = np.sqrt(face_w_norm * face_w_norm + face_h_norm * face_h_norm)
        face_center = (float(nose_pt.x), float(nose_pt.y))

        # Keep one coordinate system throughout the turn, including near zero.
        yaw = yaw_mat if matrix_available else geom_yaw * 1.5
        pitch = pitch_mat if matrix_available else geom_pitch
        roll = roll_mat

        pose = HeadPose(
            pitch=pitch,
            yaw=yaw,
            roll=roll,
            nose_ratio=float(ratio),
            face_center=face_center,
            face_size=float(face_size),
            has_3d_transform=matrix_available,
        )
        return face_count, pose, landmarks


class LivenessChallenge:
    """
    Active Liveness State Machine.
    
    Verifies that a live subject follows the sequential head turn challenge:
      1. Center (stable baseline)
      2. Turn head LEFT
      3. Turn head RIGHT
    
    Includes temporal smoothing, debounce buffers, multi-face rejection,
    and anti-spoof static frame detection.
    """

    def __init__(
        self,
        detector: Optional[LivenessDetector] = None,
        yaw_threshold_left: float = -10.0,   # Degrees (negative is Left)
        yaw_threshold_right: float = 10.0,   # Degrees (positive is Right)
        min_consecutive_frames: int = 3,    # Frames required to satisfy debounce
        timeout_seconds: float = 10.0,       # Maximum allowed duration
        max_frames: int = 300,              # Maximum frame count
        smoothing_window: int = 4,          # Moving average window
    ):
        self.detector = detector or get_liveness_detector()
        self.yaw_threshold_left = yaw_threshold_left
        self.yaw_threshold_right = yaw_threshold_right
        self.min_consecutive_frames = min_consecutive_frames
        self.timeout_seconds = timeout_seconds
        self.max_frames = max_frames
        self.smoothing_window = smoothing_window

        self.reset()

    def reset(self):
        """Reset the challenge state machine for a new verification session."""
        self.current_stage = LivenessStage.CENTER
        self.stages_completed: List[str] = []
        self.stage_frame_count = 0
        self.total_frames = 0
        self.start_time: Optional[float] = None
        self.last_frame_time: Optional[float] = None
        self.is_passed = False
        self.is_failed = False
        self.failure_reason: Optional[str] = None
        self.confidence = 0.0

        # Debounce and smoothing histories
        self.recent_yaws: List[float] = []
        self.recent_pitches: List[float] = []
        self.landmark_snapshots: List[np.ndarray] = []
        self.turn_left_hold_frames = 0
        self.turn_right_hold_frames = 0
        self.center_hold_frames = 0
        self.consecutive_no_face_frames = 0

    def process_frame(
        self, frame_bgr: Optional[np.ndarray], timestamp_sec: Optional[float] = None
    ) -> FrameLivenessState:
        """
        Process a single video frame through landmark extraction and pose state machine.
        """
        if frame_bgr is None or frame_bgr.size == 0:
            return self.process_pose(None, face_count=0, timestamp_sec=timestamp_sec)

        face_count, raw_pose, landmarks = self.detector.extract_landmarks_and_pose(frame_bgr)
        return self.process_pose(
            raw_pose,
            face_count=face_count,
            timestamp_sec=timestamp_sec,
            landmarks=landmarks,
        )

    def process_pose(
        self,
        raw_pose: Optional[HeadPose],
        face_count: int = 1,
        timestamp_sec: Optional[float] = None,
        landmarks: Optional[List[Any]] = None,
    ) -> FrameLivenessState:
        """
        Process extracted head pose through the active liveness state machine.
        """
        now = timestamp_sec if timestamp_sec is not None else time.time()
        if self.start_time is None:
            self.start_time = now
        self.last_frame_time = now
        self.total_frames += 1

        elapsed = now - self.start_time

        # Check if already completed or failed
        if self.is_passed:
            return FrameLivenessState(
                stage=LivenessStage.PASSED,
                instruction="Liveness challenge completed successfully.",
                pose=raw_pose,
                faces_detected=1,
                debounce_progress=1.0,
                is_completed=True,
                is_failed=False,
            )

        if self.is_failed:
            return FrameLivenessState(
                stage=LivenessStage.FAILED,
                instruction=f"Challenge failed: {self.failure_reason}",
                pose=raw_pose,
                faces_detected=face_count,
                debounce_progress=0.0,
                is_completed=False,
                is_failed=True,
                error_message=self.failure_reason,
            )

        # 1. Timeout Check
        if elapsed > self.timeout_seconds or self.total_frames > self.max_frames:
            self.is_failed = True
            self.failure_reason = "Liveness challenge not completed within timeout."
            self.confidence = 0.20
            return FrameLivenessState(
                stage=LivenessStage.FAILED,
                instruction=f"Challenge failed: {self.failure_reason}",
                pose=raw_pose,
                faces_detected=face_count,
                debounce_progress=0.0,
                is_completed=False,
                is_failed=True,
                error_message=self.failure_reason,
            )

        # 2. Rejection: No face detected
        if face_count == 0 or raw_pose is None:
            self.consecutive_no_face_frames += 1
            if self.consecutive_no_face_frames > 15:
                self.is_failed = True
                self.failure_reason = "No face detected in video stream."
                self.confidence = 0.10
                return FrameLivenessState(
                    stage=LivenessStage.FAILED,
                    instruction="Failed: No face detected.",
                    pose=None,
                    faces_detected=0,
                    debounce_progress=0.0,
                    is_completed=False,
                    is_failed=True,
                    error_message=self.failure_reason,
                )
            return FrameLivenessState(
                stage=self.current_stage,
                instruction="Please align your face inside the camera view.",
                pose=None,
                faces_detected=0,
                debounce_progress=0.0,
                is_completed=False,
                is_failed=False,
            )

        self.consecutive_no_face_frames = 0

        # Rejection: Multiple faces detected
        if face_count > 1:
            self.is_failed = True
            self.failure_reason = f"Multiple faces detected ({face_count}). Exactly one face required."
            self.confidence = 0.15
            return FrameLivenessState(
                stage=LivenessStage.FAILED,
                instruction="Failed: Multiple faces detected.",
                pose=raw_pose,
                faces_detected=face_count,
                debounce_progress=0.0,
                is_completed=False,
                is_failed=True,
                error_message=self.failure_reason,
            )

        # Anti-static photo replay detection (record variance)
        if landmarks:
            lm_array = np.array([[lm.x, lm.y, lm.z] for lm in landmarks[:10]], dtype=np.float32)
            self.landmark_snapshots.append(lm_array)
            if len(self.landmark_snapshots) > 30:
                self.landmark_snapshots.pop(0)

        # 3. Apply Moving Average Smoothing on Yaw/Pitch
        self.recent_yaws.append(raw_pose.yaw)
        self.recent_pitches.append(raw_pose.pitch)
        if len(self.recent_yaws) > self.smoothing_window:
            self.recent_yaws.pop(0)
            self.recent_pitches.pop(0)

        smoothed_yaw = float(np.mean(self.recent_yaws))
        smoothed_pitch = float(np.mean(self.recent_pitches))
        smoothed_pose = HeadPose(
            pitch=smoothed_pitch,
            yaw=smoothed_yaw,
            roll=raw_pose.roll,
            nose_ratio=raw_pose.nose_ratio,
            face_center=raw_pose.face_center,
            face_size=raw_pose.face_size,
            has_3d_transform=raw_pose.has_3d_transform,
        )

        # 4. State Machine Stage Transitions
        debounce_progress = 0.0
        instruction = ""

        # --- Stage 1: CENTER (Initial alignment) ---
        if self.current_stage == LivenessStage.CENTER:
            instruction = "Look straight at the camera."
            is_centered = abs(smoothed_yaw) < 10.0 and abs(smoothed_pitch) < 18.0
            if is_centered:
                self.center_hold_frames += 1
            else:
                self.center_hold_frames = max(0, self.center_hold_frames - 1)

            debounce_progress = min(1.0, self.center_hold_frames / self.min_consecutive_frames)
            if self.center_hold_frames >= self.min_consecutive_frames:
                self.stages_completed.append("CENTER")
                self.current_stage = LivenessStage.TURN_LEFT
                self.stage_frame_count = 0

        # --- Stage 2: TURN_LEFT ---
        elif self.current_stage == LivenessStage.TURN_LEFT:
            instruction = "Turn your head to the LEFT."
            is_turning_left = (
                smoothed_yaw <= self.yaw_threshold_left
                or smoothed_pose.nose_ratio < 0.78
            )

            if is_turning_left:
                self.turn_left_hold_frames += 1
            else:
                self.turn_left_hold_frames = max(0, self.turn_left_hold_frames - 1)

            debounce_progress = min(1.0, self.turn_left_hold_frames / self.min_consecutive_frames)
            if self.turn_left_hold_frames >= self.min_consecutive_frames:
                self.stages_completed.append("TURN_LEFT")
                self.current_stage = LivenessStage.TURN_RIGHT
                self.stage_frame_count = 0

        # --- Stage 3: TURN_RIGHT ---
        elif self.current_stage == LivenessStage.TURN_RIGHT:
            instruction = "Turn your head to the RIGHT."
            is_turning_right = (
                smoothed_yaw >= self.yaw_threshold_right
                or smoothed_pose.nose_ratio > 1.28
            )

            if is_turning_right:
                self.turn_right_hold_frames += 1
            else:
                self.turn_right_hold_frames = max(0, self.turn_right_hold_frames - 1)

            debounce_progress = min(1.0, self.turn_right_hold_frames / self.min_consecutive_frames)
            if self.turn_right_hold_frames >= self.min_consecutive_frames:
                self.stages_completed.append("TURN_RIGHT")
                self.current_stage = LivenessStage.PASSED
                self.is_passed = True
                instruction = "Liveness challenge completed successfully."
                debounce_progress = 1.0

                # Compute confidence score
                motion_variance = 0.0
                if len(self.landmark_snapshots) >= 5:
                    motion_variance = float(np.var(np.array(self.landmark_snapshots)))

                if len(self.landmark_snapshots) >= 15 and motion_variance < 1e-7:
                    self.is_passed = False
                    self.is_failed = True
                    self.failure_reason = "Static spoof detected. No dynamic biological motion."
                    self.confidence = 0.15
                    return FrameLivenessState(
                        stage=LivenessStage.FAILED,
                        instruction="Failed: Static spoof detected.",
                        pose=smoothed_pose,
                        faces_detected=1,
                        debounce_progress=0.0,
                        is_completed=False,
                        is_failed=True,
                        error_message=self.failure_reason,
                    )

                self.confidence = round(float(np.clip(0.92 + min(0.06, motion_variance * 50), 0.90, 0.98)), 2)

        return FrameLivenessState(
            stage=self.current_stage,
            instruction=instruction,
            pose=smoothed_pose,
            faces_detected=face_count,
            debounce_progress=debounce_progress,
            is_completed=self.is_passed,
            is_failed=self.is_failed,
            error_message=self.failure_reason,
        )

    def get_result(self) -> LivenessResult:
        """
        Return the final LivenessResult summary.
        """
        elapsed = (self.last_frame_time - self.start_time) if (self.start_time and self.last_frame_time) else 0.0

        if self.is_passed:
            return LivenessResult(
                status=LivenessStatus.PASS.value,
                confidence=self.confidence or 0.94,
                stages_completed=self.stages_completed,
                total_frames_processed=self.total_frames,
                elapsed_time_sec=elapsed,
                details={
                    "stages": self.stages_completed,
                    "thresholds": {
                        "yaw_left": self.yaw_threshold_left,
                        "yaw_right": self.yaw_threshold_right,
                    },
                },
            )

        return LivenessResult(
            status=LivenessStatus.FAIL.value,
            confidence=self.confidence or 0.20,
            reason=self.failure_reason or "Liveness challenge not completed",
            stages_completed=self.stages_completed,
            total_frames_processed=self.total_frames,
            elapsed_time_sec=elapsed,
            details={
                "stages_completed": self.stages_completed,
                "consecutive_no_face": self.consecutive_no_face_frames,
            },
        )


# Shared singleton detector instance
_shared_liveness_detector: Optional[LivenessDetector] = None


def get_liveness_detector() -> LivenessDetector:
    """Return a shared singleton instance of LivenessDetector."""
    global _shared_liveness_detector
    if _shared_liveness_detector is None:
        _shared_liveness_detector = LivenessDetector()
    return _shared_liveness_detector


def check_liveness(
    video_frames: Union[List[np.ndarray], Iterable[np.ndarray], str, Path, cv2.VideoCapture],
    detector: Optional[LivenessDetector] = None,
    yaw_threshold_left: float = -10.0,
    yaw_threshold_right: float = 10.0,
    min_consecutive_frames: int = 3,
    timeout_seconds: float = 10.0,
) -> Dict[str, Any]:
    """
    Evaluate active liveness challenge on a sequence of video frames or video stream.

    Args:
        video_frames: List of BGR frames, video file path, or open cv2.VideoCapture.
        detector: Optional pre-initialized LivenessDetector instance.
        yaw_threshold_left: Target yaw angle for turning left (default -10°).
        yaw_threshold_right: Target yaw angle for turning right (default +10°).
        min_consecutive_frames: Number of consecutive debounced frames required.
        timeout_seconds: Max allowable time for completion.

    Returns:
        Dict matching standard JSON response:
            {
                "liveness": {
                    "status": "PASS" | "FAIL",
                    "confidence": float,
                    "reason": str (on failure)
                }
            }
    """
    challenge = LivenessChallenge(
        detector=detector,
        yaw_threshold_left=yaw_threshold_left,
        yaw_threshold_right=yaw_threshold_right,
        min_consecutive_frames=min_consecutive_frames,
        timeout_seconds=timeout_seconds,
    )

    # 1. If input is a video path or camera index
    if isinstance(video_frames, (str, Path)):
        cap = cv2.VideoCapture(str(video_frames))
        try:
            while cap.isOpened():
                ret, frame = cap.read()
                if not ret or frame is None:
                    break
                state = challenge.process_frame(frame)
                if state.is_completed or state.is_failed:
                    break
        finally:
            cap.release()

    elif isinstance(video_frames, cv2.VideoCapture):
        while video_frames.isOpened():
            ret, frame = video_frames.read()
            if not ret or frame is None:
                break
            state = challenge.process_frame(frame)
            if state.is_completed or state.is_failed:
                break

    # 2. If input is a list / iterable of frames
    elif isinstance(video_frames, (list, tuple, Generator, Iterable)):
        frame_list = list(video_frames)
        if len(frame_list) == 0:
            return {
                "liveness": {
                    "status": "FAIL",
                    "confidence": 0.10,
                    "reason": "No video frames provided for liveness analysis.",
                }
            }

        sim_time = time.time()
        for idx, frame in enumerate(frame_list):
            state = challenge.process_frame(frame, timestamp_sec=sim_time + (idx * 0.033))
            if state.is_completed or state.is_failed:
                break

    else:
        return {
            "liveness": {
                "status": "FAIL",
                "confidence": 0.10,
                "reason": f"Unsupported video frames input type: {type(video_frames)}",
            }
        }

    res = challenge.get_result()
    if res.status == LivenessStatus.PASS.value:
        # The legacy unbound video endpoint has no server nonce, challenge
        # order, or calibrated PAD gate and must not authorize face matching.
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "This legacy endpoint cannot bind the recording to a server-issued challenge.",
            "reason_code": "SERVER_CHALLENGE_REQUIRED",
            "retake_hint": "Request a server challenge and submit its complete frame sequence.",
            "calibration_status": _load_liveness_calibration().get("status", "unavailable"),
        }}
    return res.to_standard_response()


LIVENESS_CALIBRATION_PATH = Path(__file__).resolve().parent / "calibration" / "liveness_v1.json"
LIVENESS_MODEL_PATH = Path(__file__).resolve().parent / "models" / "MiniFASNetV2.onnx"
_REQUIRED_LIVENESS_THRESHOLDS = (
    "center_yaw_abs_max",
    "minimum_yaw_transition_degrees",
    "maximum_spoof_probability",
    "maximum_screen_periodicity",
    "maximum_glare_fraction",
    "minimum_face_texture_variance",
    "maximum_flat_color_fraction",
    "maximum_screen_border_score",
)


def liveness_calibrated(calibration: Dict[str, Any]) -> bool:
    limits = calibration.get("thresholds")
    if calibration.get("status") != "calibrated" or not isinstance(limits, dict):
        return False
    for key in _REQUIRED_LIVENESS_THRESHOLDS:
        value = limits.get(key)
        if type(value) not in (float, int) or not math.isfinite(value) or value < 0:
            return False
        if ("fraction" in key or "probability" in key) and value > 1:
            return False
    return limits["minimum_yaw_transition_degrees"] > 0


@lru_cache(maxsize=1)
def _load_liveness_calibration() -> Dict[str, Any]:
    """Read the versioned PAD/action thresholds once per process."""
    try:
        profile = Path(os.environ.get("DOCSHIELD_LIVENESS_CALIBRATION", LIVENESS_CALIBRATION_PATH))
        data = json.loads(profile.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


@lru_cache(maxsize=1)
def _get_pad_session():
    """Load MiniFASNet once, preferring CUDA when available. Model weights are kept out of git."""
    model_path = Path(os.environ.get("DOCSHIELD_LIVENESS_MODEL", str(LIVENESS_MODEL_PATH)))
    if not model_path.is_file():
        return None
    try:
        import onnxruntime as ort
        return ort.InferenceSession(str(model_path), providers=[p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in ort.get_available_providers()])
    except Exception as exc:
        logger.warning("Could not load MiniFASNet liveness model: %s", exc)
        return None


def _face_model_input(image: np.ndarray, bbox: List[int], input_size: int, scale: float) -> Optional[np.ndarray]:
    height, width = image.shape[:2]
    x1, y1, x2, y2 = (int(value) for value in bbox)
    box_w = max(1, x2 - x1)
    box_h = max(1, y2 - y1)
    scale = min((height - 1) / box_h, (width - 1) / box_w, float(scale))
    center_x = x1 + box_w / 2.0
    center_y = y1 + box_h / 2.0
    left = max(0, int(center_x - box_w * scale / 2.0))
    top = max(0, int(center_y - box_h * scale / 2.0))
    right = min(width - 1, int(center_x + box_w * scale / 2.0))
    bottom = min(height - 1, int(center_y + box_h * scale / 2.0))
    crop = image[top:bottom + 1, left:right + 1]
    if crop.size == 0:
        return None
    resized = cv2.resize(crop, (input_size, input_size)).astype(np.float32)
    return np.transpose(resized, (2, 0, 1))[None, ...]


def _presentation_attack_score(image: np.ndarray, bbox: List[int], calibration: Dict[str, Any]) -> Optional[float]:
    session = _get_pad_session()
    if session is None:
        return None
    model = calibration.get("model", {})
    size = int(model.get("input_size", 80))
    crop_scale = float(model.get("crop_scale", 2.7))
    tensor = _face_model_input(image, bbox, size, crop_scale)
    if tensor is None:
        return None
    try:
        inputs = session.get_inputs()
        outputs = session.run(None, {inputs[0].name: tensor})[0]
        logits = outputs.astype(np.float64)
        shifted = logits - np.max(logits, axis=1, keepdims=True)
        probabilities = np.exp(shifted) / np.exp(shifted).sum(axis=1, keepdims=True)
        real_class = int(model.get("real_class_index", 1))
        if probabilities.shape[1] <= real_class:
            return None
        return float(np.clip(1.0 - probabilities[0, real_class], 0.0, 1.0))
    except Exception as exc:
        logger.warning("MiniFASNet inference failed: %s", exc)
        return None


def _recapture_features(frame: np.ndarray, bbox: List[int]) -> Dict[str, float]:
    """Extract non-decisional presentation cues; thresholds are learned separately."""
    height, width = frame.shape[:2]
    x1, y1, x2, y2 = (int(v) for v in bbox)
    x1, x2 = max(0, x1), min(width, x2)
    y1, y2 = max(0, y1), min(height, y2)
    crop = frame[y1:y2, x1:x2]
    if crop.size == 0:
        return {}

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    laplacian_variance = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    glare_fraction = float(np.mean(gray >= 245))

    cell_h = max(1, gray.shape[0] // 8)
    cell_w = max(1, gray.shape[1] // 8)
    local_variances = []
    for top in range(0, gray.shape[0] - cell_h + 1, cell_h):
        for left in range(0, gray.shape[1] - cell_w + 1, cell_w):
            local_variances.append(float(np.var(gray[top:top + cell_h, left:left + cell_w])))
    flat_color_fraction = float(np.mean(np.asarray(local_variances) < 4.0)) if local_variances else 1.0

    spectrum = np.abs(np.fft.fftshift(np.fft.fft2(gray.astype(np.float32))))
    center_y, center_x = spectrum.shape[0] // 2, spectrum.shape[1] // 2
    radius_y, radius_x = max(1, spectrum.shape[0] // 8), max(1, spectrum.shape[1] // 8)
    spectrum[center_y - radius_y:center_y + radius_y + 1, center_x - radius_x:center_x + radius_x + 1] = 0
    spectral_median = float(np.median(spectrum))
    screen_periodicity = float(np.max(spectrum) / max(spectral_median, 1e-6)) if spectrum.size else 0.0

    edge = cv2.Canny(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), 60, 160)
    contours, _ = cv2.findContours(edge, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    face_center_x, face_center_y = (x1 + x2) // 2, (y1 + y2) // 2
    face_area = max(1, (x2 - x1) * (y2 - y1))
    screen_border_score = 0.0
    for contour in contours:
        area = float(cv2.contourArea(contour))
        if area < face_area * 1.2:
            continue
        perimeter = cv2.arcLength(contour, True)
        polygon = cv2.approxPolyDP(contour, 0.02 * perimeter, True)
        if len(polygon) != 4 or not cv2.isContourConvex(polygon):
            continue
        bx, by, bw, bh = cv2.boundingRect(polygon)
        if bw <= 0 or bh <= 0 or bw / bh < 0.45 or bw / bh > 2.2:
            continue
        if bx <= face_center_x <= bx + bw and by <= face_center_y <= by + bh:
            screen_border_score = max(screen_border_score, min(1.0, area / float(width * height)))

    return {
        "screen_periodicity": screen_periodicity,
        "screen_border_score": screen_border_score,
        "glare_fraction": glare_fraction,
        "flat_color_fraction": flat_color_fraction,
        "face_texture_variance": laplacian_variance,
    }


def _capture_issue(frame, physical):
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    if gray.mean() < physical.get("minimum_mean_light", 22):
        return "CAMERA_DARK"
    if gray.std() < physical.get("minimum_contrast", 6):
        return "CAMERA_OBSTRUCTED"
    return None


def _presentation_issue(frames, physical):
    # Conservative vetoes only. Passing these checks never establishes liveness.
    borders = [f["cues"].get("screen_border_score") or 0 for f in frames]
    if borders and np.mean(np.asarray(borders) >= physical.get("minimum_screen_area", .08)) >= physical.get("screen_persistence", .65):
        return "POSSIBLE_SCREEN", "A persistent rectangular border surrounds the face. Remove any display or print and retry."
    turns = [f["yaw"] for f in frames if f["yaw"] is not None]
    if turns and np.ptp(turns) < physical.get("minimum_pose_range", 4):
        return "STATIC_FACE", "No clear head turn was observed. Keep the camera still and turn your head as instructed."
    return None


def verify_liveness_challenge(
    video_path: Union[str, Path],
    challenge_actions: List[str],
    detector: Optional[LivenessDetector] = None,
) -> Dict[str, Any]:
    """Verify an uploaded, server-bound challenge sequence using calibrated PAD.

    If the versioned threshold file is absent or uncalibrated, the result is
    deliberately INCONCLUSIVE. Raw feature values are returned for calibration,
    but they can never authorize a face match.
    """
    calibration = _load_liveness_calibration()
    physical = calibration.get("physical_parameters", {})
    video = cv2.VideoCapture(str(video_path))
    if not video.isOpened():
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "The captured frame sequence could not be decoded.",
            "reason_code": "VIDEO_DECODE_FAILED",
            "retake_hint": "Keep your face visible and record the full challenge again.",
            "calibration_status": calibration.get("status", "unavailable"),
        }}

    fps = float(video.get(cv2.CAP_PROP_FPS) or 0.0)
    # Streaming WebM from MediaRecorder frequently has no frame-count metadata.
    # Measure actual frames and timestamps with bounded decoding before sampling.
    limit = int(physical.get("maximum_decode_frames", 360))
    timestamps = []
    try:
        while len(timestamps) <= limit and video.grab():
            timestamps.append(video.get(cv2.CAP_PROP_POS_MSEC) / 1000)
            if len(timestamps) == 1:
                ok, first = video.retrieve()
                issue = _capture_issue(first, physical) if ok else "VIDEO_DECODE_FAILED"
                if issue:
                    return {"liveness": {
                        "status": "LIVENESS_INCONCLUSIVE", "reason_code": issue,
                        "reason": "The camera is dark, covered or unreadable.",
                        "retake_hint": "Uncover the lens and illuminate your face from the front.",
                    }}
    finally:
        video.release()
    frame_total = len(timestamps)
    video = cv2.VideoCapture(str(video_path))
    if not math.isfinite(fps) or fps <= 0:
        fps = 30.0
    if frame_total > 1 and timestamps[-1] > timestamps[0]:
        fps = (frame_total - 1) / (timestamps[-1] - timestamps[0])
    duration = frame_total / fps if frame_total > 0 else 0.0
    sample_fps = max(1, int(physical.get("sampling_fps", 10)))
    stride = max(1, int(round(fps / sample_fps)))
    minimum_duration = float(physical.get("minimum_duration_seconds", 2))
    maximum_duration = float(physical.get("maximum_duration_seconds", 4))
    minimum_frames = int(physical.get("minimum_sampled_frames", 20))
    maximum_frames = int(physical.get("maximum_sampled_frames", 60))

    if challenge_actions not in (["CENTER", "TURN_LEFT", "TURN_RIGHT"], ["CENTER", "TURN_RIGHT", "TURN_LEFT"]):
        video.release()
        return {"liveness": {
            "status": "LIVENESS_FAILED",
            "reason": "The server challenge was invalid or incomplete.",
            "reason_code": "INVALID_CHALLENGE_SEQUENCE",
            "retake_hint": "Request a new liveness challenge and follow its instructions.",
            "calibration_status": calibration.get("status", "unavailable"),
        }}

    if duration < minimum_duration or duration > maximum_duration or frame_total <= 0 or frame_total > limit:
        video.release()
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "The captured sequence is too short, too long, or has no usable frames.",
            "reason_code": "CAPTURE_DURATION_INVALID",
            "retake_hint": "Record the entire challenge without pausing or leaving the camera view.",
            "calibration_status": calibration.get("status", "unavailable"),
        }}

    try:
        from face.detector import get_detector
        face_detector = get_detector()
        landmark_detector = detector or get_liveness_detector()
    except Exception as exc:
        video.release()
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "The face analysis models are unavailable.",
            "reason_code": "LIVENESS_MODEL_UNAVAILABLE",
            "retake_hint": "Retry after the liveness service is available.",
            "calibration_status": calibration.get("status", "unavailable"),
            "details": {"error_type": type(exc).__name__},
        }}

    frames = []
    verified_face_crop = None
    frame_index = 0
    multiple_faces = False
    try:
        while len(frames) < maximum_frames and frame_index < frame_total:
            ok, frame = video.read()
            if not ok:
                break
            if frame_index % stride == 0:
                if _capture_issue(frame, physical):
                    return {"liveness": {"status": "LIVENESS_INCONCLUSIVE", "reason_code": "CAMERA_OBSTRUCTED",
                                         "reason": "The camera became dark or covered during the challenge.",
                                         "retake_hint": "Keep the lens clear and your face lit throughout the recording."}}
                face_count, pose, landmarks = landmark_detector.extract_landmarks_and_pose(frame)
                if face_count > 1:
                    multiple_faces = True
                    break
                detected = face_detector.detect(frame, crop_faces=False) if face_count == 1 else []
                if len(detected) > 1:
                    multiple_faces = True
                    break
                if face_count == 1 and detected:
                    bbox = detected[0].bbox
                    timestamp = frame_index / fps
                    if timestamp < duration / len(challenge_actions):
                        x1, y1, x2, y2 = (int(value) for value in bbox)
                        box_width = max(1, x2 - x1)
                        box_height = max(1, y2 - y1)
                        center_x = x1 + box_width / 2
                        center_y = y1 + box_height / 2
                        crop_scale = float(calibration.get("model", {}).get("crop_scale", 2.7))
                        crop_size = max(box_width, box_height) * crop_scale
                        left = max(0, int(center_x - crop_size / 2))
                        top = max(0, int(center_y - crop_size / 2))
                        right = min(frame.shape[1], int(center_x + crop_size / 2))
                        bottom = min(frame.shape[0], int(center_y + crop_size / 2))
                        if right > left and bottom > top:
                            verified_face_crop = frame[top:bottom, left:right].copy()
                    pad_score = _presentation_attack_score(frame, bbox, calibration)
                    cues = _recapture_features(frame, bbox)
                    frames.append({
                        "time": timestamp,
                        "yaw": float(pose.yaw) if pose else None,
                        "pitch": float(pose.pitch) if pose else None,
                        "roll": float(pose.roll) if pose else None,
                        "has_3d_transform": bool(pose and pose.has_3d_transform),
                        "face_center": list(pose.face_center) if pose else None,
                        "face_size": float(pose.face_size) if pose else None,
                        "spoof_probability": pad_score,
                        "cues": cues,
                    })
            frame_index += 1
    finally:
        video.release()

    if multiple_faces:
        return {"liveness": {
            "status": "LIVENESS_FAILED",
            "reason": "More than one face appeared during the challenge.",
            "reason_code": "MULTIPLE_FACES_DETECTED",
            "retake_hint": "Have only the person being verified in the camera view.",
            "calibration_status": calibration.get("status", "unavailable"),
        }}

    if len(frames) < minimum_frames:
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "Too few clear face frames were available to judge liveness.",
            "reason_code": "INSUFFICIENT_FACE_FRAMES",
            "retake_hint": "Move to even lighting, keep the full face in view, and retry.",
            "calibration_status": calibration.get("status", "unavailable"),
            "details": {"sampled_face_frames": len(frames), "required_frames": minimum_frames},
        }}

    spoof_values = [frame["spoof_probability"] for frame in frames if frame["spoof_probability"] is not None]
    cue_names = ("screen_periodicity", "screen_border_score", "glare_fraction", "flat_color_fraction", "face_texture_variance")
    cue_summary = {}
    for cue_name in cue_names:
        values = [frame["cues"].get(cue_name) for frame in frames if frame["cues"].get(cue_name) is not None]
        cue_summary[cue_name] = round(float(np.median(values)), 6) if values else None

    details = {
        "sampled_face_frames": len(frames),
        "video_duration_seconds": round(duration, 3),
        "spoof_probability": round(float(np.percentile(spoof_values, 90)), 6) if spoof_values else None,
        "spoof_cues": cue_summary,
        "challenge_actions": challenge_actions,
        "calibration_status": calibration.get("status", "unavailable"),
    }

    yaw_values = [frame["yaw"] for frame in frames]
    pose_available = all(frame["has_3d_transform"] for frame in frames) and all(value is not None for value in yaw_values)
    action_yaws = []
    segment_duration = duration / len(challenge_actions)
    for index, _action in enumerate(challenge_actions):
        left, right = index * segment_duration, (index + 1) * segment_duration
        segment = [frame["yaw"] for frame in frames if left <= frame["time"] < right]
        usable = [v for v in segment if v is not None and math.isfinite(v)]
        action_yaws.append(float(np.median(usable)) if len(usable) >= physical.get("minimum_action_samples", 3) else None)
    details["challenge_yaw_medians"] = action_yaws
    details["three_dimensional_pose_available"] = pose_available

    issue = _presentation_issue(frames, physical)
    if issue:
        return {"liveness": {"status": "LIVENESS_INCONCLUSIVE", "reason_code": issue[0],
                             "reason": issue[1], "retake_hint": "Use the camera directly without a photo.", **details}}

    thresholds = calibration.get("thresholds", {})
    if not liveness_calibrated(calibration):
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "Liveness thresholds have not been fitted and validated on genuine live and spoof recordings.",
            "reason_code": "LIVENESS_CALIBRATION_UNAVAILABLE",
            "retake_hint": "Use a supported capture for manual review; do not treat this result as a face match.",
            **details,
        }}

    if len(spoof_values) != len(frames) or not all(math.isfinite(v) and 0 <= v <= 1 for v in spoof_values):
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "The presentation-attack model did not score every usable face frame.",
            "reason_code": "PAD_MODEL_UNAVAILABLE",
            "retake_hint": "Retry after the liveness model is available.",
            **details,
        }}

    if not pose_available or any(v is None for v in action_yaws) or any(v is None or not math.isfinite(v) for v in cue_summary.values()):
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "The camera sequence did not provide reliable 3D face pose landmarks.",
            "reason_code": "THREE_DIMENSIONAL_POSE_UNAVAILABLE",
            "retake_hint": "Hold the camera steady and turn your head slowly as instructed.",
            **details,
        }}

    min_transition = float(thresholds["minimum_yaw_transition_degrees"])
    center_max = float(thresholds["center_yaw_abs_max"])
    challenge_ok = action_yaws[0] is not None and abs(action_yaws[0]) <= center_max
    for index, action in enumerate(challenge_actions[1:], start=1):
        if action_yaws[index] is None:
            challenge_ok = False
        elif action == "TURN_LEFT":
            challenge_ok = challenge_ok and action_yaws[index] <= action_yaws[0] - min_transition
        elif action == "TURN_RIGHT":
            challenge_ok = challenge_ok and action_yaws[index] >= action_yaws[0] + min_transition
        else:
            challenge_ok = False
    rejection = None
    if not challenge_ok:
        rejection = ("CHALLENGE_NOT_COMPLETED", "The requested head-turn sequence was not demonstrated by the 3D face landmarks.")
    elif details["spoof_probability"] > float(thresholds["maximum_spoof_probability"]):
        rejection = ("PRESENTATION_ATTACK_DETECTED", "The presentation-attack model detected a likely print, screen, or artificial face.")
    elif cue_summary["screen_periodicity"] is not None and cue_summary["screen_periodicity"] > float(thresholds["maximum_screen_periodicity"]):
        rejection = ("SCREEN_PERIODICITY_DETECTED", "Screen pixel or moire periodicity was detected in the face region.")
    elif cue_summary["glare_fraction"] is not None and cue_summary["glare_fraction"] > float(thresholds["maximum_glare_fraction"]):
        rejection = ("RECAPTURE_GLARE_DETECTED", "Strong display or print glare obscured the face region.")
    elif cue_summary["face_texture_variance"] is not None and cue_summary["face_texture_variance"] < float(thresholds["minimum_face_texture_variance"]):
        rejection = ("LOW_FACE_TEXTURE", "The face region lacks sufficient natural skin texture for a live capture.")
    elif cue_summary["flat_color_fraction"] is not None and cue_summary["flat_color_fraction"] > float(thresholds["maximum_flat_color_fraction"]):
        rejection = ("FLAT_FACE_TEXTURE", "The face region contains abnormal flat color areas.")
    elif cue_summary["screen_border_score"] is not None and cue_summary["screen_border_score"] > float(thresholds["maximum_screen_border_score"]):
        rejection = ("SCREEN_BORDER_DETECTED", "A rectangular display or print boundary surrounds the face.")

    if rejection:
        return {"liveness": {
            "status": "LIVENESS_FAILED",
            "reason_code": rejection[0],
            "reason": rejection[1],
            "retake_hint": "Use the live camera directly, remove printed or displayed faces, and retry.",
            **details,
        }}

    if verified_face_crop is None:
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "No usable face image from the verified challenge sequence was available for identity comparison.",
            "reason_code": "VERIFIED_FACE_FRAME_MISSING",
            "retake_hint": "Keep your face clearly visible from the beginning of the challenge and retry.",
            **details,
        }}

    encoded, image_bytes = cv2.imencode(".jpg", verified_face_crop)
    if not encoded:
        return {"liveness": {
            "status": "LIVENESS_INCONCLUSIVE",
            "reason": "The verified face frame could not be prepared for identity comparison.",
            "reason_code": "VERIFIED_FACE_FRAME_ENCODING_FAILED",
            "retake_hint": "Retry the camera challenge.",
            **details,
        }}

    return {"liveness": {
        "status": "PASS",
        "reason_code": "SERVER_VERIFIED",
        "reason": None,
        "calibrated": True,
        # This internal field is consumed by the Node service and stripped
        # before persistence or returning the public API response.
        "verified_face_crop_base64": base64.b64encode(image_bytes.tobytes()).decode("ascii"),
        **details,
    }}
