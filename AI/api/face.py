"""
DocShield AI Engine — Face Verification API routes.

Mounted under /api/v1/face by the main application.
Handles face detection, 1:1 verification, and liveness checking.

Routes call into face.service.FaceBiometricsService (internal library).
"""
from __future__ import annotations

import io
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status, Request, Depends

from core.logging import logger

router = APIRouter(tags=["Face Verification"])


def _get_service():
    """Lazy-load face biometrics service to avoid import-time model loading."""
    from face.service import get_service
    return get_service()


@router.post(
    "/detect",
    summary="Detect faces in an image",
    responses={
        400: {"description": "Invalid image"},
        500: {"description": "Face detection failed"},
    },
)
async def detect_faces(file: UploadFile = File(...)):
    """
    Upload an image and detect all faces present.

    Returns bounding boxes, confidence scores, and face count.
    """
    if not file or not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must have a valid filename.",
        )

    try:
        image_bytes = await file.read()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to read uploaded file: {str(e)}",
        )

    try:
        # Write to temp file (face module expects file paths)
        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
            tmp.write(image_bytes)
            tmp_path = tmp.name

        service = _get_service()
        result = service.detect_faces(tmp_path)
        return result
    except Exception as e:
        logger.error(f"Face detection failed: {type(e).__name__}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Face detection failed: {str(e)}",
        )
    finally:
        try:
            Path(tmp_path).unlink(missing_ok=True)
        except Exception:
            pass


@router.post(
    "/verify",
    summary="1:1 face verification",
    responses={
        400: {"description": "Invalid images"},
        500: {"description": "Verification failed"},
    },
)
async def verify_faces(
    doc_image: UploadFile = File(..., description="Document image containing a face"),
    live_image: UploadFile = File(..., description="Live capture image for comparison"),
    threshold: float | None = None,
):
    """
    Compare a document face against a live capture face (1:1 verification).

    Returns similarity score, match status, and confidence.
    """
    try:
        doc_bytes = await doc_image.read()
        live_bytes = await live_image.read()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to read uploaded files: {str(e)}",
        )

    tmp_doc = None
    tmp_live = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
            tmp.write(doc_bytes)
            tmp_doc = tmp.name

        with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as tmp:
            tmp.write(live_bytes)
            tmp_live = tmp.name

        service = _get_service()
        result = service.verify_faces(tmp_doc, tmp_live, threshold=threshold)
        return result
    except Exception as e:
        logger.error(f"Face verification failed: {type(e).__name__}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Face verification failed: {str(e)}",
        )
    finally:
        for p in (tmp_doc, tmp_live):
            if p:
                try:
                    Path(p).unlink(missing_ok=True)
                except Exception:
                    pass


@router.post(
    "/liveness",
    summary="Active liveness challenge check",
    responses={
        400: {"description": "Invalid video"},
        500: {"description": "Liveness check failed"},
    },
)
async def check_liveness(
    video: UploadFile = File(..., description="Video file for liveness challenge"),
    timeout: float = 10.0,
):
    """
    Run active liveness challenge verification on a video file.

    Returns liveness status (PASS/FAIL), confidence, and stages completed.
    """
    try:
        video_bytes = await video.read()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to read uploaded video: {str(e)}",
        )

    tmp_video = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
            tmp.write(video_bytes)
            tmp_video = tmp.name

        service = _get_service()
        result = service.verify_liveness(tmp_video, timeout_seconds=timeout)
        return result
    except Exception as e:
        logger.error(f"Liveness check failed: {type(e).__name__}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Liveness check failed: {str(e)}",
        )
    finally:
        if tmp_video:
            try:
                Path(tmp_video).unlink(missing_ok=True)
            except Exception:
                pass


@router.get("/liveness/readiness")
def liveness_readiness():
    from face.session import readiness
    return readiness(streaming=True)


@router.post(
    "/liveness/challenge",
    summary="Verify a server-issued liveness challenge sequence",
    responses={
        400: {"description": "Invalid challenge video or action sequence"},
        500: {"description": "Liveness analysis failed"},
    },
)
async def check_liveness_challenge(
    video: UploadFile = File(..., description="Short video sequence captured for the server-issued challenge"),
    challenge_actions_json: str = Form(...),
):
    """Analyze a short frame sequence; the Node service validates nonce ownership/use."""
    import json

    try:
        actions = json.loads(challenge_actions_json)
        if not isinstance(actions, list) or not all(isinstance(action, str) for action in actions):
            raise ValueError("challenge actions must be a JSON string array")
        video_bytes = await video.read()
        if not video_bytes:
            raise ValueError("empty video sequence")
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid liveness challenge upload: {exc}")

    tmp_video = None
    suffix = Path(video.filename or "capture.webm").suffix.lower()
    if suffix not in {".webm", ".mp4", ".mov"}:
        suffix = ".webm"
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(video_bytes)
            tmp_video = tmp.name
        result = _get_service().verify_liveness_challenge(tmp_video, actions)
        return result
    except Exception as exc:
        logger.error(f"Liveness challenge verification failed: {type(exc).__name__}")
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Liveness challenge analysis failed")
    finally:
        if tmp_video:
            try:
                Path(tmp_video).unlink(missing_ok=True)
            except Exception:
                pass

def _bounded(upload, maximum):
    data = upload.file.read(maximum + 1)
    if not data or len(data) > maximum:
        raise HTTPException(413, "Empty or oversized biometric input.")
    return data


def _internal_request(request: Request):
    # Keep browser clients on the authenticated Node routes. Deploy on loopback.
    if "origin" in request.headers or "sec-fetch-site" in request.headers:
        raise HTTPException(403, "Use the authenticated document service.")


@router.post("/quality", dependencies=[Depends(_internal_request)])
def quality_check(file: UploadFile = File(...), document: bool = False):
    from face.session import initialize, quality, decode_image, LOCK
    svc, _, error = initialize()
    if error:
        raise HTTPException(503, error)
    data = _bounded(file, 10*1024**2 if document else 256*1024)
    try:
        with LOCK:
            return quality(decode_image(data), svc, document=document, preview=True)[0]
    except (ValueError, OSError, IndexError):
        raise HTTPException(422, "Could not decode the image.")


@router.post("/session", dependencies=[Depends(_internal_request)])
def run_session(doc_image: UploadFile = File(...), video: UploadFile = File(...),
                challenge_actions_json: str = Form(...)):
    import json
    from face.session import analyze, LOCK
    document = _bounded(doc_image, 10*1024**2)
    clip = _bounded(video, 6*1024**2)
    if not clip.startswith(b"\x1a\x45\xdf\xa3"):
        raise HTTPException(422, "Expected a WebM video.")
    try:
        actions = json.loads(challenge_actions_json)
        with tempfile.NamedTemporaryFile(suffix=".webm") as tmp, LOCK:
            tmp.write(clip)
            tmp.flush()
            return analyze(document, tmp.name, actions)
    except Exception as exc:
        logger.error("Biometric session failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Biometric inference could not complete.")


@router.post("/guided", dependencies=[Depends(_internal_request)])
def guided_check(operation: str = Form(...), key: str = Form(..., min_length=43, max_length=43),
                 actions: str = Form("[]"), file: UploadFile | None = File(None)):
    import json
    from face import guided
    try:
        if operation == "cancel":
            guided.discard(key)
            return {"closed": True}
        if file is not None and operation == "sample":
            return guided.sample(key, json.loads(actions), _bounded(file, 256 * 1024))
        if file is not None and operation == "finish":
            return guided.finish(key, _bounded(file, 10 * 1024 ** 2))
        raise HTTPException(400, "Invalid guided operation.")
    except (KeyError, ValueError, OSError):
        raise HTTPException(422, "Invalid frame or inactive session.")
    except RuntimeError:
        raise HTTPException(503, "Live analysis unavailable.")
