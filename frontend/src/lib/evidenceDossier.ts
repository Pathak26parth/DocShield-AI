import { jsPDF } from 'jspdf';
import type { VaultDocument, DocumentVersion, DocumentScreening, DocumentExtraction, TamperingAnalysis, RiskScore, FaceVerification } from '../types';

export interface Dossier {
  doc: VaultDocument & { organization_name?: string };
  version: DocumentVersion;
  scan?: DocumentScreening | null;
  extraction?: DocumentExtraction | null;
  forensic?: TamperingAnalysis | null;
  risk?: RiskScore | null;
  face?: FaceVerification | null;
  preview?: string;
}

const fieldsFor = (type: string) => {
  const number = ({
    PASSPORT: 'passportNumber passport_number', VISA: 'visaNumber visa_number',
    NATIONAL_ID: 'idNumber id_number aadhaarNumber', DRIVING_LICENSE: 'licenseNumber license_number idNumber',
    PERMIT: 'permitNumber permit_number',
  } as Record<string, string>)[type] || '';
  const fields = [
    ['Document number', number + ' documentNumber document_number', 'docNumberCheck'],
    ['Holder full name', 'fullName full_name holderName holder_name name'],
    ['Date of birth', 'dateOfBirth date_of_birth dob', 'dobCheck'],
  ];
  if (type !== 'NATIONAL_ID') fields.push(['Date of expiry', 'dateOfExpiry date_of_expiry expiryDate expiry_date validUntil valid_until', 'expiryCheck']);
  if (type === 'PASSPORT' || type === 'VISA') {
    fields.push(['Nationality', 'nationality'], ['Machine-readable lines', 'mrzLines mrz_lines']);
  }
  return fields;
};

function present(value: unknown) {
  const text = String(value ?? '').trim();
  return /^(undefined|null|unknown|n\/a|not read|none|-)?$/i.test(text) ? '' : text;
}
function index(value: unknown) {
  return present(value) && Number.isFinite(Number(value)) ? String(Number(value)) : 'INCOMPLETE';
}

export function buildEvidenceDossier(input: Dossier) {
  const {doc, version, scan, extraction, forensic, risk, face, preview} = input;
  if (!version.id || version.document_id !== doc.id || version.version_number !== doc.current_version ||
      [scan, extraction, forensic, risk, face].some(r => r && (r.document_id !== doc.id ||
        r.version_id !== version.id || r.organization_id !== doc.organization_id))) {
    throw new Error('The evidence does not match the selected version. Refresh the Vault and retry.');
  }
  const meta = scan?.metadata;
  const analysis = forensic?.analysis_metadata;
  const scores = risk?.score_breakdown;
  const data = extraction?.extracted_fields || {};
  const mrz = data.mrzValidation?.value ?? data.mrz_validation?.value;
  const missing: string[] = [];
  const fieldRows = fieldsFor(doc.document_type).map(([label, keys, check]) => {
    const field = keys.split(' ').filter(Boolean).map(k => data[k]).find(f => present(f?.value ?? f) && f?.value !== null);
    const raw = field?.value ?? field;
    const value = Array.isArray(raw) ? raw.map(present).filter(Boolean).join(' ') :
      typeof raw === 'object' ? '' : present(raw);
    if (!value) missing.push(label);
    const confidence = value && present(field?.confidence) && Number(field?.confidence) > 0 && Number(field?.confidence) <= 1
      ? Math.round(Number(field.confidence) * 100) + '%' : 'NOT READ';
    const valid = value && check && mrz?.[check]?.valid;
    return [label, value || 'NOT READ', confidence, valid === true ? 'Digit matches' : valid === false ? 'Digit mismatch' : 'Not compared',
      !value ? 'Inspect original or recapture' : valid === false ? 'Check MRZ against original' : 'Read by OCR'];
  });
  const complete = scan?.status === 'COMPLETED';
  const outcome = forensic && forensic.status !== 'COMPLETED' || analysis?.forensicStatus === 'UNRELIABLE' ?
    'INCONCLUSIVE' : forensic?.outcome || (analysis as {tamperingOutcome?: string} | undefined)?.tamperingOutcome || meta?.tamperingOutcome || scores?.tamperingOutcome || 'INCONCLUSIVE';
  const bio = face?.metadata?.biometric;
  const faceStatus = face?.status || present(meta?.faceStatus) || 'NOT READ';
  const review = missing.length || outcome !== 'GENUINE' || faceStatus !== 'MATCH' || bio?.outcome !== 'VERIFIED' ||
    meta?.validationStatus !== 'PASSED' || meta?.watchlistStatus !== 'CLEAR' ||
    fieldRows.some(row => row[3] === 'Digit mismatch');
  const verdict = !complete ? (['QUEUED','PROCESSING'].includes(doc.processing_status) ? 'PROCESSING' : 'INCOMPLETE') :
    scan?.verdict === 'PASSED' && review ? 'REVIEW_REQUIRED' : scan?.verdict || 'INCOMPLETE';
  const pdf = new jsPDF({ unit:'mm', format:'a4', compress:true });
  const scanId = scan?.id || 'NOT RECORDED';
  let y = 0;
  const text = (v: unknown) => (present(v) || 'NOT READ').replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\xFF]+/g, '[see original]');
  function page() {
    if (y) pdf.addPage();
    pdf.setFillColor(15, 29, 50).rect(0, 0, 210, 24, 'F');
    pdf.setFillColor(38, 194, 173).rect(0, 24, 210, 1, 'F');
    pdf.setFont('helvetica','bold').setFontSize(15).setTextColor(255)
      .text('DocShield AI', 14, 15);
    pdf.setFontSize(11).setTextColor(188, 246, 237).text('Per-document evidence & audit dossier',196,15,{align:'right'});
    pdf.setFont('helvetica','normal').setFontSize(8).setTextColor(85, 102, 123);
    pdf.setDrawColor(213, 224, 233).line(14, 280, 196, 280);
    pdf.text('DocShield AI    /    Scan ' + scanId, 14, 286);
    pdf.text('Page ' + pdf.getNumberOfPages(),196,286,{align:'right'});
    y = 34;
  }
  const room = (h:number) => { if (y+h > 276) page(); };
  function section(label: string, reserve = 21) {
    room(reserve + 10);
    pdf.setFont('helvetica','bold').setFontSize(11).setTextColor(18, 51, 72).text(label,14,y+4);
    y += 8;
  }
  function paragraph(value:string) {
    pdf.setFont('helvetica','normal').setFontSize(9);
    for (const line of pdf.splitTextToSize(text(value),180)) {
      room(5);
      pdf.setFontSize(9).setTextColor(47, 64, 83).text(line,14,y+3);
      y += 4.4;
    }
    y += 3;
  }
  function table(labels:string[], widths:number[], rows:string[][]) {
    function header() {
      pdf.setFillColor(26, 46, 70).rect(14,y,182,8,'F');
      pdf.setTextColor(255).setFont('helvetica','bold').setFontSize(8);
      let x = 16;
      labels.forEach((label,i) => {pdf.text(label,x,y+5.3); x+=widths[i];});
      y+=8;
    }
    room(20);
    header();
    rows.forEach((row,i) => {
      pdf.setFont('helvetica','normal').setFontSize(8);
      const lines:string[][] = row.map((cell,j) => pdf.splitTextToSize(text(cell), widths[j]-5));
      const count = Math.max(...lines.map(a=>a.length));
      let offset=0;
      while (offset<count) {
        if (y+Math.min(count-offset,10)*4+4>276) {page();header();}
        const n=Math.min(count-offset,Math.floor((276-y-4)/4));
        const h=n*4+4;
        let x=14;
        lines.forEach((cell,j)=>{
          const shade=i%2 ? 248 : 255;
          pdf.setDrawColor(210,220,230).setFillColor(shade,shade,255).rect(x,y,widths[j],h,'FD');
          pdf.setFont('helvetica','normal').setFontSize(8).setTextColor(31,47,66);
          if (row[j]==='REVIEW_REQUIRED' || row[j]==='INCONCLUSIVE') pdf.setTextColor(159,74,0);
          if (row[j]==='REJECTED') pdf.setTextColor(164,32,43);
          cell.slice(offset,offset+n).forEach((line,k)=>pdf.text(line,x+2,y+5+4*k));
          x+=widths[j];
        });
        y+=h;
        offset+=n;
      }
    });
    y+=4;
  }
  page();
  paragraph('Organization: '+(doc.organization_name || doc.organization_id)+'    /    Document: '+doc.name+'    /    Version '+version.version_number);
  table(['Case','Recorded value','Screening','Recorded value'],[29,73,35,45],[
    ['Scan ID',scanId,'Document type',doc.document_type],
    ['Uploaded by',doc.uploader_name || doc.uploaded_by,'Officer decision',meta?.officerDecision || 'NOT RECORDED'],
    ['Screened at',scan?.created_at || 'NOT RECORDED','System verdict',verdict],
    ['Checkpoint',meta?.checkpoint || 'NOT RECORDED','Verification status',scan?.status || 'INCOMPLETE'],
  ]);
  paragraph('SHA-256 checksum: '+(/^[a-f0-9]{64}$/i.test(version.checksum || '') ? version.checksum : 'NOT READ'));
  section('Officer summary');
  paragraph([
    'Screening outcome: '+verdict+'.',
    missing.length ? 'Unread fields: '+missing.join(', ')+'.' : 'The listed identity fields were read.',
    'Forensics: '+outcome+'. Face comparison: '+faceStatus+'.',
    verdict==='REVIEW_REQUIRED' ? 'Inspect unresolved evidence and request a clearer capture where necessary.' :
    verdict==='REJECTED' ? 'Inspect the recorded findings before taking action.' :
    verdict==='PASSED' ? 'Refer to the checks below.' : 'Complete the screening before making a decision.',
  ].join(' '));
  section('Score breakdown');
  table(['Component','Index / outcome','Notes'],[49,48,85],[
    ['Overall screening risk',complete && risk ? index(risk.risk_score):'INCOMPLETE',scores?.calibrationStatus || 'Calibration not recorded'],
    ['Tampering forensics',outcome,outcome==='INCONCLUSIVE' ? 'Insufficient evidence' : 'Uncalibrated index: '+index(scores?.tamperingScore)],
    ['Validation and watchlist',meta?.validationStatus || 'INCOMPLETE','Local watchlist: '+(meta?.watchlistStatus || 'NOT READ')],
    ['Biometric verification',faceStatus,'No live capture included'],
    ['OCR extraction',fieldRows.some(r=>r[1]!=='NOT READ') ? index(extraction?.confidence_score) : 'NOT READ',missing.length+' unread fields in this table'],
  ]);
  const duration = (ms?:number) => ms != null && Number(ms)>0 ? ms+' ms' : 'NOT RECORDED';
  section('Biometric evidence');
  paragraph((bio?.outcome || 'NOT_STARTED') + ' / ' + (bio?.reason || 'No evidence recorded.'));
  if (bio) {
    paragraph('Liveness ' + bio.liveness + ' / Comparison ' + bio.comparison + ' / Active ' + (bio.active || 'Not run') + ' / Passive ' + (bio.passive || 'Not run'));
    if (bio.face_model) paragraph('Face model ' + bio.face_model + ' / Excluded for blur ' + (bio.blurred_frames ?? 'unavailable') +
      ' / Frontal frames averaged ' + (bio.aggregate_frames ?? 'unavailable'));
    paragraph('Frames ' + (bio.sampled_face_frames ?? 'unavailable') + ' / Cosine [-1, 1] ' + (bio.similarity?.toFixed(4) ?? 'unavailable') + (bio.calibrated ? '' : ' / uncalibrated'));
    for (const [label, q] of [['Document', bio.doc_quality], ['Camera', bio.live_quality]] as const) {
      paragraph(label + (q ? ' / Faces ' + q.count + ' / ' + (q.ok ? 'Suitable' : 'Retake') +
        ' / Light ' + (q.brightness ?? 'unavailable') + ' / Sharpness ' + (q.sharpness ?? 'unavailable') : ' / Not measured'));
    }
    paragraph('Profile ' + (bio.calibration_version || 'unavailable') + ' / Continuity ' + (bio.continuity || 'Not run'));
    paragraph((bio.engine || 'Engine unavailable') + ' / ' + duration(face?.processing_time_ms) + ' / ' + (bio.outcome === 'VERIFIED' ? 'Check remaining findings.' : 'Review identity in person.'));
  }
  const overlay=analysis?.heatmapOverlayBase64;
  const image=overlay ? (overlay.startsWith('data:') ? overlay : 'data:image/png;base64,'+overlay) : preview;
  section('Document image and forensic findings',image ? 68 : 10);
  if (image) {
    const props=pdf.getImageProperties(image);
    const scale=Math.min(178/props.width,55/props.height);
    const w=props.width*scale, h=props.height*scale;
    pdf.addImage(image,props.fileType,(210-w)/2,y,w,h);
    y+=h+2;
    paragraph(overlay ? 'Forensic overlay from the document analysis.' : 'Original document preview. No forensic overlay available.');
  } else paragraph('No renderable document preview or forensic overlay available.');
  section('Per-field verification');
  table(['Field','OCR value','Confidence','MRZ check','Reason / action'],[34,45,24,30,49],fieldRows);
  section('Evidence blocks');
  const blocks = [
    ...(scan?.factors || []).map(f=>[f.title,f.severity,f.description]),
    ...(scores?.evidenceBlocks || []).map(b=>[b.name,b.outcome || 'Recorded',b.reason]),
    ...(analysis?.semanticTamperSignals || []).map(s=>[s.code,s.severity,s.evidence || s.field || 'Field inconsistency']),
    ...(analysis?.pdfForensics || []).map(f=>[f.code,f.severity,f.message]),
    ...(analysis?.explanations || []).map(note=>['Forensics',outcome,note]),
  ];
  if (blocks.length) table(['Finding','Severity / outcome','Recorded evidence'],[45,35,102],blocks);
  else paragraph('No evidence blocks recorded for this version.');
  section('Stage timeline');

  table(['Stage','Recorded status','Duration'],[54,69,59],[
    ['Upload','Version '+version.version_number+' stored','NOT RECORDED'],
    ['OCR',extraction ? (missing.length ? 'INCOMPLETE' : 'READ') : 'NOT READ','NOT RECORDED'],
    ['Validation',meta?.validationStatus || 'INCOMPLETE','NOT RECORDED'],
    ['Tampering',outcome,duration(analysis?.durationMs)],
    ['Face comparison',faceStatus,duration(face?.processing_time_ms)],
    ['Risk',risk ? 'Recorded' : 'INCOMPLETE','NOT RECORDED'],
    ['Verdict',verdict,'NOT RECORDED'],
  ]);
  section('Limitations and handling',17);
  paragraph('Decision support only. Evidence reflects the latest available checks for this version. Indices are not fraud probabilities. Unrecorded durations are not estimated. The watchlist is local. Protect this PDF as an identity document.');
  return pdf;
}
