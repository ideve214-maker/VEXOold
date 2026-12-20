// Synthetic accounts exclusively. No production credentials or network.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {sealLegacyExport} from './legacy_export.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const bin=resolve(process.argv[2]||join(root,'../../rust/target/debug/olm_experiment'+(process.platform==='win32'?'.exe':'')));
const temp=mkdtempSync(join(tmpdir(),'vexo-olm-synthetic-'));
const archive=join(root,'vendor/kinsh-vodozemac-wasm-0.4.2.tgz');
const sha=b=>createHash('sha256').update(b).digest('hex');
let passed=0;
function check(name,fn) {fn();console.log('PASS '+name);passed++;}
function call(op,fields={},expected) {
  const r=spawnSync(bin,[],{input:JSON.stringify({op,...fields})+'\n',encoding:'utf8',maxBuffer:64*1024*1024});
  assert.equal(r.status,0,'native executable failed');
  const out=JSON.parse(r.stdout);
  if(expected){assert.equal(out.ok,false);assert.equal(out.error,expected);assert.equal(out.value,undefined);return;}
  assert.equal(out.ok,true,out.error);return out.value;
}
try {
 assert.equal(sha(readFileSync(archive)),'83dc6e4afd0317bfb7c1791562a16ca6eef507da5158fc8f3eb0d032aad06690');
 const ex=spawnSync('tar',['-xzf',archive,'-C',temp]);
 assert.equal(ex.status,0,'extract failed');
 const wasm=join(temp,'package/pkg-web/kinsh_vodozemac_wasm_bg.wasm');
 assert.equal(sha(readFileSync(wasm)),'b05699476752705a95100a9c54874be89b636bd361497b524b798944b401ba12');
 const W=await import(pathToFileURL(join(temp,'package/pkg-web/kinsh_vodozemac_wasm.js')));
 W.initSync({module:readFileSync(wasm)});
 console.log('WASM 0.4.2 browser package SHA256 '+sha(readFileSync(wasm)));
 const old=()=>{const a=new W.Account();a.generateOneTimeKeys(20);a.generateFallbackKey();return {a,id:JSON.parse(a.identityKeys()),s:null};};
 const nat=()=>{const k=call('create');const p=call('prepare',k);return {...p,id:p.identity,s:null};};
 const oldOtk=o=>Object.values(JSON.parse(o.a.oneTimeKeys()).curve25519)[0];
 const newOtk=n=>Object.values(n.oneTimeKeys.curve25519)[0];
 const encNew=(n,peer,otk,plaintext)=>{
   const r=call('encrypt',{accountPickle:n.accountPickle,sessionPickle:n.s,peerCurve:peer.curve25519,oneTimeKey:otk,plaintext});
   n.accountPickle=r.accountPickle;n.s=r.sessionPickle;
   return {...r.result,sessionId:r.sessionId};
 };
 const decNew=(n,peer,m,expected)=>{
   const r=call('decrypt',{accountPickle:n.accountPickle,sessionPickle:n.s,peerCurve:peer.curve25519,sessionId:m.sessionId,message:{type:m.type,body:m.body}});
   assert.equal(r.result,expected);n.accountPickle=r.accountPickle;n.s=r.sessionPickle;
 };
 const encOld=(o,peer,otk,plaintext)=>{
   if(!o.s)o.s=o.a.createOutboundSession(peer.curve25519,otk);
   return {...JSON.parse(o.s.encrypt(plaintext)),sessionId:o.s.sessionId()};
 };
 const decOld=(o,peer,m,expected)=>{
   if(!o.s){const r=o.a.createInboundSession(m.body);assert.equal(r.senderIdentityKey,peer.curve25519);assert.equal(r.plaintext,expected);o.s=r.takeSession();r.free();}
   else assert.equal(o.s.decrypt(m.type,m.body),expected);
   assert.equal(o.s.sessionId(),m.sessionId);
 };
 const text1=JSON.stringify({t:'text',text:'合成设备｜旧→新 🧪'});
 const text2=JSON.stringify({t:'text',text:'合成设备｜新→旧'});
 const text3=JSON.stringify({t:'text',text:'合成设备｜后续 ratchet'});
 const vectors={warning:'SYNTHETIC SECRET MATERIAL ONLY; never ship fixtures in app assets',wasmSha256:sha(readFileSync(wasm)),vectors:[]};
 let a=old(),b=nat();
 const initialB=b.accountPickle;
 const m=encOld(a,b.id,newOtk(b),text1);
 vectors.vectors.push({name:'old-to-new',receiverAccountPickle:initialB,senderIdentity:a.id,message:m,expected:text1});
 check('old->new prekey',()=>decNew(b,a.id,m,text1));
 check('new->old normal on same session',()=>decOld(a,b.id,encNew(b,a.id,null,text2),text2));
 check('old->new ratchet continuation',()=>decNew(b,a.id,encOld(a,b.id,null,text3),text3));
 check('replay rejected without new state',()=>call('decrypt',{accountPickle:b.accountPickle,sessionPickle:b.s,peerCurve:a.id.curve25519,sessionId:m.sessionId,message:m},'DECRYPT_FAILED'));
 a=old();b=nat();
 const initialA=a.a.pickle();
 const n=encNew(b,a.id,oldOtk(a),text2);
 vectors.vectors.push({name:'new-to-old',receiverAccountPickle:initialA,senderIdentity:b.id,message:n,expected:text2});
 check('new->old prekey',()=>decOld(a,b.id,n,text2));
 check('old->new reply',()=>decNew(b,a.id,encOld(a,b.id,null,text1),text1));
 const c=nat(),d=nat();
 const initialD=d.accountPickle;
 const nm=encNew(c,d.id,newOtk(d),text3);
 vectors.vectors.push({name:'new-to-new',receiverAccountPickle:initialD,senderIdentity:c.id,message:nm,expected:text3});
 check('new->new prekey',()=>decNew(d,c.id,nm,text3));
 check('new->new reply',()=>decNew(c,d.id,encNew(d,c.id,null,text2),text2));
 // Freeze old endpoint completely, then import both account/session and take ownership.
 const oldExport={deviceId:'synthetic-migrated',accountPickle:a.a.pickle(),sessions:{'synthetic-peer:synthetic-device':a.s.pickle()},verified:{},knownIdentities:{}};
 const before=a.id,oldSessionId=a.s.sessionId();
 a.s.free();a.a.free();a=null;
 let imported;
 check('import old account identity preserved',()=>{const p=call('inspect',{accountPickle:oldExport.accountPickle});assert.deepEqual(p.identity,before);imported={...p,id:p.identity};});
 check('import old session id preserved',()=>{const p=call('inspectSession',{sessionPickle:Object.values(oldExport.sessions)[0]});assert.equal(p.sessionId,oldSessionId);imported.s=p.sessionPickle;});
 const migrationStart={...imported};
 const afterMigration=encNew(b,imported.id,null,text3);
 vectors.vectors.push({name:'migrated-account-session',receiverAccountPickle:migrationStart.accountPickle,receiverSessionPickle:migrationStart.s,senderIdentity:b.id,message:afterMigration,expected:text3});
 check('old migrated ratchet receives new ciphertext',()=>decNew(imported,b.id,afterMigration,text3));
 check('migrated ratchet replies',()=>decNew(b,imported.id,encNew(imported,b.id,null,text2),text2));
 check('import invalid account fails closed',()=>call('inspect',{accountPickle:'broken'},'ACCOUNT_PICKLE_INVALID'));
 check('invalid session fails closed',()=>call('inspectSession',{sessionPickle:'{}'},'SESSION_PICKLE_INVALID'));
 check('wrong identity rejected',()=>call('decrypt',{accountPickle:initialD,peerCurve:b.id.curve25519,sessionId:nm.sessionId,message:nm},'SENDER_OR_SESSION_MISMATCH'));
 check('wrong session id rejected',()=>call('decrypt',{accountPickle:initialD,peerCurve:c.id.curve25519,sessionId:'wrong',message:nm},'SENDER_OR_SESSION_MISMATCH'));
 check('tampered ciphertext rejected',()=>{const x=Buffer.from(nm.body,'base64');x[x.length-1]^=1;const r=spawnSync(bin,[],{input:JSON.stringify({op:'decrypt',accountPickle:initialD,peerCurve:c.id.curve25519,sessionId:nm.sessionId,message:{type:nm.type,body:x.toString('base64').replace(/=+$/,'')}})+'\n',encoding:'utf8'});assert.equal(JSON.parse(r.stdout).ok,false);});
 check('legacy safety number matches SHA256 formula',()=>{const [x,y]=[c.id.ed25519,d.id.ed25519].sort();const hash=createHash('sha256').update(x+'|'+y).digest();const groups=Array.from({length:12},(_,i)=>String(hash.readUInt16BE(i*2)).padStart(5,'0')).join(' ');assert.equal(call('safety',{a:x,b:y}).number,groups);assert.equal(call('safety',{a:y,b:x}).number,groups);});
 check('file AEAD authentication and tamper',()=>{const aad='VEXO:test',bytes=Buffer.from('合成附件').toString('base64');const f=call('fileEncrypt',{bytes,aad});assert.equal(call('fileDecrypt',{...f,aad}).bytes,bytes);call('fileDecrypt',{...f,aad:'wrong'},'AEAD_AUTH_FAILED');});
 const handoffKey=call('randomKey').key;
 const packet=await sealLegacyExport({accountId:'synthetic-account',deviceId:oldExport.deviceId,
   migrationKeyBase64:handoffKey,readAuthenticatedRecord:async()=>oldExport,
   oldWriterStopped:true,authenticatedHandoff:true});
 const aad=JSON.stringify(['vexo-legacy-handoff',1,'synthetic-account',oldExport.deviceId]);
 check('old WebCrypto AES-GCM export opens in Rust',()=>assert.deepEqual(
   JSON.parse(call('localOpen',{key:handoffKey,aad,nonce:packet.nonce,ciphertext:packet.ciphertext}).plaintext),oldExport));
 check('migration wrong account AAD rejected',()=>call('localOpen',{key:handoffKey,aad:'wrong',nonce:packet.nonce,ciphertext:packet.ciphertext},'AEAD_AUTH_FAILED'));
 writeFileSync(join(root,'vectors/synthetic_handoff.json'),JSON.stringify({warning:'SYNTHETIC ONLY',key:handoffKey,packet},null,2)+'\n');
 writeFileSync(join(root,'vectors/synthetic_vectors.json'),JSON.stringify(vectors,null,2)+'\n');
 writeFileSync(join(root,'vectors/synthetic_legacy_export.json'),JSON.stringify(oldExport,null,2)+'\n');
 console.log('TOTAL '+passed+' PASS');
} finally {rmSync(temp,{recursive:true,force:true});}
