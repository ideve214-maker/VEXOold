// Use ONLY inside the authenticated old app process, after old writer is frozen.
// readAuthenticatedRecord is the existing account-scoped AES-GCM/IDB decrypt path;
// its released schema was not provided. Do not scrape storage or guess its fields.
// Key is a fresh 32-byte migration secret from the authenticated OS handoff.
// Return ciphertext packet only. Do not persist or console.log the raw record.
export async function sealLegacyExport({accountId,deviceId,migrationKeyBase64,
    readAuthenticatedRecord,oldWriterStopped,authenticatedHandoff}) {
  if(!oldWriterStopped||!authenticatedHandoff)throw Error('LEGACY_HANDOFF_NOT_AUTHORIZED');
  if(typeof accountId!=='string'||!accountId||typeof deviceId!=='string'||!deviceId)throw Error('LEGACY_SCOPE_INVALID');
  const record=await readAuthenticatedRecord(accountId);
  if(!record||record.deviceId!==deviceId||typeof record.accountPickle!=='string'||
     !record.sessions||typeof record.sessions!=='object')throw Error('LEGACY_RECORD_INVALID');
  const keyBytes=Uint8Array.from(atob(migrationKeyBase64),c=>c.charCodeAt(0));
  if(keyBytes.length!==32)throw Error('LEGACY_HANDOFF_KEY_INVALID');
  try {
    const key=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt']);
    const nonce=crypto.getRandomValues(new Uint8Array(12));
    const enc=new TextEncoder();
    const aad=enc.encode(JSON.stringify(['vexo-legacy-handoff',1,accountId,deviceId]));
    const bytes=enc.encode(JSON.stringify(record));
    try {
      const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:aad,tagLength:128},key,bytes));
      const b64=array=>{
        // Avoid argument-count limit for large pickles.
        let binary='';for(let i=0;i<array.length;i+=8192)binary+=String.fromCharCode(...array.subarray(i,i+8192));
        return btoa(binary);
      };
      return {v:1,accountId,deviceId,nonce:b64(nonce),ciphertext:b64(ct)};
    }finally{bytes.fill(0);}
  }finally{keyBytes.fill(0);}
}
