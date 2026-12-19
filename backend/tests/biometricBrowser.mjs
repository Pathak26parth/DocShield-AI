// Run explicitly with a local migrated MySQL schema, FastAPI and Vite.
// All relational fixtures are rolled back. No real webcam or cloud storage is used.
import assert from 'node:assert/strict';
import { randomUUID as id } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { livenessChallengeService as challenges } from '../src/services/faceVerification/livenessChallenge.service.js';
import { createApp } from '../src/app.js';
import { db } from '../src/database/db.js';
import { env } from '../src/config/env.js';
import { JwtUtil } from '../src/utils/jwt.js';
import { storageService } from '../src/services/storage.service.js';

const { chromium } = createRequire(import.meta.url)('playwright');
assert.ok(['localhost','127.0.0.1'].includes(env.DB_HOST));
assert.ok(['localhost','127.0.0.1'].includes(new URL(env.AI_SERVICE_URL).hostname));
const file = await readFile(new URL('../../AI/tests/sample_faces/person_a_doc.jpg',import.meta.url));
storageService.getDecryptedBuffer = async () => file;
const conn = await db.getPool().getConnection();
const server = createApp().listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try {
  await conn.beginTransaction();
  db.query = async (query,params) => (await conn.query(query,params))[0];
  db.execute = async (query,params) => (await conn.execute(query,params))[0];
  const u=id(), o=id(), d=id(), v=id();
  await db.execute("INSERT INTO users(id,name,email,password_hash) VALUES (?,'QA',?,'disabled')",[u,u+'@example.invalid']);
  await db.execute("INSERT INTO organizations(id,name,slug,created_by) VALUES (?,'QA',?,?)",[o,o,u]);
  await db.execute("INSERT INTO user_roles(user_id,role_id) SELECT ?,id FROM roles WHERE slug='screening_officer'",[u]);
  await db.execute("INSERT INTO organization_members(id,organization_id,user_id,role_id) SELECT ?,?,?,id FROM roles WHERE slug='screening_officer'",[id(),o,u]);
  await db.execute("INSERT INTO documents(id,organization_id,uploaded_by,name,original_filename,mime_type,file_size,storage_key) VALUES (?,?,?,'QA','QA.jpg','image/jpeg',?,'local')",[d,o,u,file.length]);
  await db.execute("INSERT INTO document_versions(id,document_id,version_number,storage_key,original_filename,mime_type,file_size,checksum,uploaded_by) VALUES (?,?,1,'local','QA.jpg','image/jpeg',?,'fixture',?)",[v,d,file.length,u]);
  await db.execute("INSERT INTO document_extractions(id,document_id,version_id,organization_id,status,confidence_score,extractor_name) VALUES (?,?,?,?,'COMPLETED',.97,'qa')",[id(),d,v,o]);
  await db.execute("INSERT INTO document_analyses(id,document_id,version_id,organization_id,status) VALUES (?,?,?,?,'COMPLETED')",[id(),d,v,o]);
  await db.execute("INSERT INTO tampering_analyses(id,document_id,version_id,organization_id,status,analysis_metadata) VALUES (?,?,?,?,'COMPLETED',?)",[id(),d,v,o,JSON.stringify({tamperingOutcome:'GENUINE'})]);
  const base = 'http://127.0.0.1:'+server.address().port+'/api/v1/documents';
  const headers = {Authorization:'Bearer '+JwtUtil.generateAccessToken({userId:u}),'x-organization-id':o};
  async function api(path,body) {
    const res=await fetch(base+path,{headers:{...headers,'Content-Type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)});
    assert.equal(res.status,200,path);
    return (await res.json()).data;
  }
  assert.equal((await api('/'+d)).document.screening_verdict,'REVIEW_REQUIRED');
  const manual=(await api('/'+d+'/face-verification',{manualReview:true})).faceVerification;
  assert.equal(manual.similarity_score,null);
  const initial=(await api('/'+d+'/screening/run',{faceVerificationId:manual.id})).screening;
  assert.equal(initial.verdict,'REVIEW_REQUIRED');
  assert.equal((await api('/'+d+'/screening')).screening.id,initial.id);
  browser=await chromium.launch({headless:true,channel:'chrome'});
  const page=await browser.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', e=>console.error(e.message));
  await page.route('http://localhost:5000/**',async route=>{
    const req=route.request();
    if (req.method()==='OPTIONS') return route.fulfill({status:204,headers:{'access-control-allow-origin':'http://localhost:5173','access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'}});
    const path=new URL(req.url()).pathname.split('/documents')[1];
    const res=await fetch(base+path,{method:req.method(),headers:{...headers,'Content-Type':req.headers()['content-type']},body:req.postDataBuffer()});
    await route.fulfill({status:res.status,body:await res.text(),contentType:'application/json',headers:{'access-control-allow-origin':'http://localhost:5173','access-control-allow-credentials':'true'}});
  });
  await page.route('http://localhost:5173/qa',route=>route.fulfill({contentType:'text/html',body:`<div id="root"></div><script type="module">
    import Refresh from '/@react-refresh'
    Refresh.injectIntoGlobalHook(window)
    window.$RefreshReg$=()=>{}
    window.$RefreshSig$=()=>type=>type
    window.__vite_plugin_react_preamble_installed__=true
    await import('/src/index.css')
    const React=(await import('/node_modules/.vite/deps/react.js')).default
    const {createRoot}=(await import('/node_modules/.vite/deps/react-dom_client.js')).default
    const {CameraCapture}=await import('/src/components/common/CameraCapture.tsx')
    const {faceVerificationApi}=await import('/src/lib/api/faceVerification.api.ts')
    const {screeningApi}=await import('/src/lib/api/screening.api.ts')
    const {BiometricEvidence}=await import('/src/components/common/BiometricEvidence.tsx')
    window.verify=async () => {
      const {challengeId,nonce}=window.capture
      const result=await faceVerificationApi.verifyFace('${d}',{livenessChallengeId:challengeId,livenessNonce:nonce})
      root.render(React.createElement(BiometricEvidence,{result}))
      return result
    }
    window.finish=id=>screeningApi.runScreening('${d}',{faceVerificationId:id})
    window.calls=0
    navigator.mediaDevices.getUserMedia=async()=>{
      window.calls++
      if(window.deny)throw new DOMException('Denied','NotAllowedError')
      const c=document.createElement('canvas')
      c.width=c.height=512
      const img=new Image()
      img.src='data:image/jpeg;base64,${file.toString('base64')}'
      await img.decode()
      const ctx=c.getContext('2d')
      const scaled=await createImageBitmap(img,{resizeWidth:512,resizeHeight:512})
      setInterval(()=>{
        ctx.drawImage(scaled,0,0)
      },50)
      window.stream=c.captureStream(20)
      return window.stream
    }
    const root=createRoot(document.getElementById('root'))
    root.render(React.createElement(CameraCapture,{isOpen:true,documentId:'${d}',onCapture:(_,__,data)=>window.capture=data}))
  </script>`}));
  await page.goto('http://localhost:5173/qa');
  await page.getByText('I consent',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>window.calls),0);
  await page.evaluate(()=>window.deny=true);
  await page.getByText('I consent',{exact:false}).click();
  await page.getByText(/Camera permission denied/).waitFor();
  console.log('Consent and permission denial passed');
  await page.evaluate(()=>window.deny=false);
  await page.getByText('Retry verification').click();
  await page.locator('[data-testid="face-guide-boundary"][data-aligned="true"]').waitFor();
  await page.evaluate(()=>window.stream.getVideoTracks()[0].dispatchEvent(new Event('ended')));
  await page.getByText(/Camera disconnected/).waitFor();
  console.log('Camera disconnect passed');
  await page.getByText('Retry verification').click();
  await page.locator('[data-testid="face-guide-boundary"][data-aligned="true"]').waitFor();
  assert.equal(await page.getByRole('button',{name:/record/i}).count(),0);
  await page.getByText(/Blink slowly with both eyes/).first().waitFor();
  await page.locator('[data-testid="face-guide-boundary"][data-aligned="false"]').waitFor();
  const [entry]=[...challenges.pending.values()].filter(value=>value.documentId===d);
  assert.ok(Math.abs(entry.expiresAt-entry.startedAt-150000)<100);
  assert.equal(entry.best,1);
  // Advance only this fixture's deadline and its isolated page clock.
  entry.expiresAt=Date.now()-500;
  await page.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+151000;});
  await page.waitForFunction(()=>window.capture);
  assert.equal(await page.evaluate(()=>window.capture.timedOut),true);
  assert.equal(await page.evaluate(()=>window.stream.active),false);
  const face=await page.evaluate(()=>window.verify());
  await page.getByText('LIVENESS NOT VERIFIED · TIME LIMIT EXCEEDED',{exact:true}).waitFor();
  await page.getByText(/Task score: 25 \/ 100/).waitFor();
  assert.equal((await api('/'+d+'/screening')).screening,null);
  const bio=face.metadata.biometric;
  assert.equal(bio.reason_code,'LIVENESS_TIMEOUT');
  assert.equal(bio.task_score,25);
  assert.equal(bio.completed_tasks,1);
  assert.equal(bio.active,'INCOMPLETE');
  assert.equal(bio.comparison,'NOT_RUN');
  assert.equal(bio.similarity,null);
  console.log('Automatic prompts, green/red boundary and scored timeout passed');
  const screening=await page.evaluate(id=>window.finish(id),face.id);
  assert.notEqual(screening.id,initial.id);
  assert.equal(screening.verdict,'REVIEW_REQUIRED');
  assert.equal(screening.metadata.faceVerificationId,face.id);
  const listed=(await api('')).find(row=>row.id===d);
  assert.equal(listed.biometric_outcome,bio.outcome);
  assert.equal(listed.screening_verdict,screening.verdict);
  assert.equal((await api('/'+d+'/face-verification')).faceVerification.id,face.id);
  console.log('Screening, Vault and Reports data passed');
} finally {
  await browser?.close();
  server.close();
  await conn.rollback();
  conn.release();
  await db.close();
}
