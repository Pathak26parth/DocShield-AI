import type { FaceVerification, BiometricReport } from '../../types';

function quality(q: BiometricReport['doc_quality']) {
  if (!q) return 'Not measured';
  return [q.count + ' face(s)', q.ok ? 'Suitable' : 'Retake', q.brightness != null && 'Light ' + q.brightness,
    q.sharpness != null && 'Sharpness ' + q.sharpness].filter(Boolean).join(' · ');
}

export function BiometricEvidence({result, portrait, preview}: {
  result: FaceVerification; portrait?: string; preview?: string | null;
}) {
  const bio = result.metadata?.biometric;
  if (!bio) return <p>{result.status} · No detailed session report available.</p>;
  const provisional = bio.reason_code === 'PROVISIONAL_SCORE' && bio.calibrated === false;
  const timedOut = bio.reason_code === 'LIVENESS_TIMEOUT';
  const adverse = ['SUSPECTED_SPOOF','FACE_MISMATCH'].includes(bio.outcome) || timedOut;
  const color = bio.outcome === 'VERIFIED' ? 'safe' : adverse ? 'threat' :
    bio.outcome === 'VERIFICATION_UNAVAILABLE' ? 'text-3' : 'warning';
  return <div className="space-y-3 text-xs">
    <strong className="font-mono" style={{color:'var(--'+color+')'}}>
      {timedOut ? 'LIVENESS NOT VERIFIED · TIME LIMIT EXCEEDED' : bio.outcome.replace(/_/g,' ')}
    </strong>
    {timedOut && (
      <div className="rounded-xl border border-[var(--threat)]/40 bg-[var(--threat)]/10 p-3 text-[var(--threat)] space-y-1">
        <p className="font-bold">Error: Liveness is not verified</p>
        <p>{bio.reason}</p>
        <p className="font-mono">
          Task score: {bio.task_score ?? 0} / 100 ({bio.completed_tasks ?? 0} / 4 tasks completed)
        </p>
      </div>
    )}
    {!timedOut && <p>{bio.reason}</p>}
    {preview && <div className="flex gap-6">
      {portrait && <figure><img className="h-28 rounded-lg" src={portrait} alt="Document portrait"/><figcaption>Document</figcaption></figure>}
      <figure><img className="h-28 max-w-full rounded-lg" src={preview} alt="Camera preview"/><figcaption>Camera preview</figcaption></figure>
    </div>}
    {bio.similarity != null && <div className="rounded-xl bg-[var(--surface-raised)] p-3">
      <strong className="text-lg font-mono">{bio.similarity.toFixed(4)}</strong> · {bio.calibrated ? '' : 'Provisional '}cosine similarity
      <p>Range −1 to 1. Higher values indicate more similar embeddings. This score is not an identity probability.</p>
    </div>}
    <dl className="divide-y divide-[var(--border)]">
      {Object.entries({
        'Liveness':provisional ? 'Checks passed · uncalibrated' : timedOut ? 'Not verified (timeout)' : bio.liveness,
        'Face comparison':provisional ? 'Compared · human review required' : bio.comparison,
        ...(bio.completed_tasks != null ? {'Tasks completed':`${bio.completed_tasks} / 4`} : {}),
        ...(bio.task_score != null ? {'Liveness task score':`${bio.task_score} / 100`} : {}),
        ...(bio.elapsed_ms != null ? {'Elapsed time':`${Math.round(bio.elapsed_ms / 1000)} s`} : {}),
        'Document':quality(bio.doc_quality),
        'Camera':quality(bio.live_quality), 'Passive check':bio.passive, 'Active challenge':bio.active,
        'Face continuity':bio.continuity, 'Clear frames analyzed':bio.sampled_face_frames,
        ...(bio.blurred_frames != null ? {'Blurred frames excluded':bio.blurred_frames} : {}),
        ...(bio.face_model === 'buffalo_s' ? {'Face model':'InsightFace Buffalo S · ArcFace'} : {}),
        'Frontal frames averaged':bio.aggregate_frames, 'Model profile':bio.engine, 'Calibration profile':bio.calibration_version,
        'Inference':bio.inference_ms != null ? bio.inference_ms+' ms' : null,
        'Server processing':result.processing_time_ms+' ms',
      }).map(([label,value])=><div key={label} className="flex justify-between gap-3 py-2">
        <dt className="text-[var(--text-3)]">{label}</dt><dd className="text-right">{value ?? 'Not measured'}</dd>
      </div>)}
    </dl>
    {bio.outcome !== 'VERIFIED' && <p>{adverse ? 'Escalate for human review before taking action.' : provisional ? 'Compare the traveler with the original document in person. Another recording cannot calibrate the model.' : 'Review the original document in person or retry with a clear capture.'}</p>}
  </div>;
}
