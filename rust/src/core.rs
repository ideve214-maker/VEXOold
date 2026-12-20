// SPDX-License-Identifier: Apache-2.0
// All state transitions are explicit. Never mint an account on import failure.
use aes_gcm::{aead::{Aead, KeyInit, Payload}, Aes256Gcm, Nonce};
use base64::{engine::general_purpose::STANDARD, Engine};
use rand::{rngs::OsRng, RngCore};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use vodozemac::{olm::{Account, AccountPickle, OlmMessage, Session, SessionConfig, SessionPickle}, Curve25519PublicKey, Ed25519PublicKey};

type R<T> = Result<T, &'static str>;
const MAX: usize = 32 * 1024 * 1024;
fn str_at<'a>(v: &'a Value, key: &str) -> R<&'a str> {
    v.get(key).and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("INVALID_INPUT")
}
fn account(v: &Value) -> R<Account> {
    let p: AccountPickle = serde_json::from_str(str_at(v, "accountPickle")?).map_err(|_| "ACCOUNT_PICKLE_INVALID")?;
    Ok(Account::from_pickle(p))
}
fn session(s: &str) -> R<Session> {
    let p: SessionPickle = serde_json::from_str(s).map_err(|_| "SESSION_PICKLE_INVALID")?;
    Ok(Session::from_pickle(p))
}
fn pick_account(a: &Account) -> R<String> { serde_json::to_string(&a.pickle()).map_err(|_| "SERIALIZATION_FAILED") }
fn pick_session(s: &Session) -> R<String> { serde_json::to_string(&s.pickle()).map_err(|_| "SERIALIZATION_FAILED") }
fn curve(s: &str) -> R<Curve25519PublicKey> { Curve25519PublicKey::from_base64(s).map_err(|_| "INVALID_CURVE_KEY") }
fn ed(s: &str) -> R<Ed25519PublicKey> { Ed25519PublicKey::from_base64(s).map_err(|_| "INVALID_ED_KEY") }
fn public(a: &Account) -> Value {
    json!({"curve25519":a.curve25519_key().to_base64(),"ed25519":a.ed25519_key().to_base64()})
}
fn transition(a: &Account, s: &Session, extra: Value) -> R<Value> {
    Ok(json!({"accountPickle":pick_account(a)?,"sessionPickle":pick_session(s)?,"sessionId":s.session_id(),"result":extra}))
}
fn decode(s: &str) -> R<Vec<u8>> { STANDARD.decode(s).map_err(|_| "BASE64_INVALID") }
fn dispatch(v: &Value) -> R<Value> {
    match str_at(v,"op")? {
        "create" => {
            let a=Account::new();
            Ok(json!({"accountPickle":pick_account(&a)?,"identity":public(&a)}))
        }
        "inspect" => {
            let a=account(v)?;
            Ok(json!({"identity":public(&a),"accountPickle":pick_account(&a)?}))
        }
        "inspectSession" => {
            let s=session(str_at(v,"sessionPickle")?)?;
            Ok(json!({"sessionId":s.session_id(),"sessionPickle":pick_session(&s)?,"initiatorCurve":s.session_keys().identity_key.to_base64(),"oneTimeKey":s.session_keys().one_time_key.to_base64()}))
        }
        "validateIdentity" => {
            let c=curve(str_at(v,"curve25519")?)?;
            let e=ed(str_at(v,"ed25519")?)?;
            Ok(json!({"curve25519":c.to_base64(),"ed25519":e.to_base64()}))
        }
        "prepare" => {
            let mut a=account(v)?;
            if a.one_time_keys().len()<8 { a.generate_one_time_keys(20); }
            if a.fallback_key().is_empty() { a.generate_fallback_key(); }
            let one_time: std::collections::BTreeMap<String,String>=a.one_time_keys().into_iter().map(|(k,p)|(k.to_base64(),p.to_base64())).collect();
            let fb=a.fallback_key().into_iter().next().map(|(k,p)|json!({"keyId":k.to_base64(),"key":p.to_base64()}));
            Ok(json!({"accountPickle":pick_account(&a)?,"identity":public(&a),"oneTimeKeys":{"curve25519":one_time},"fallbackKey":fb}))
        }
        "publish" => {
            let mut a=account(v)?;
            a.mark_keys_as_published();
            Ok(json!({"accountPickle":pick_account(&a)?}))
        }
        "encrypt" => {
            let a=account(v)?;
            let mut s=if let Some(p)=v.get("sessionPickle").and_then(Value::as_str) {
                session(p)?
            } else {
                let their=curve(str_at(v,"peerCurve")?)?;
                let otk=curve(str_at(v,"oneTimeKey")?)?;
                // version_1 is libolm-compatible. Interop harness verifies against exact npm 0.4.2.
                a.create_outbound_session(SessionConfig::version_1(),their,otk)
            };
            let plaintext=str_at(v,"plaintext")?;
            let message=s.encrypt(plaintext.as_bytes());
            transition(&a,&s,json!(message))
        }
        "decrypt" => {
            let mut a=account(v)?;
            let their=curve(str_at(v,"peerCurve")?)?;
            let expected=str_at(v,"sessionId")?;
            let m: OlmMessage=serde_json::from_value(v.get("message").ok_or("INVALID_MESSAGE")?.clone()).map_err(|_| "INVALID_MESSAGE")?;
            if let OlmMessage::PreKey(p)=&m {
                if p.identity_key()!=their || p.session_id()!=expected {return Err("SENDER_OR_SESSION_MISMATCH");}
            }
            let (s,plain)=if let Some(p)=v.get("sessionPickle").and_then(Value::as_str) {
                let mut s=session(p)?;
                if s.session_id()!=expected {return Err("SESSION_MISMATCH");}
                let plain=s.decrypt(&m).map_err(|_| "DECRYPT_FAILED")?;
                (s,plain)
            } else if let OlmMessage::PreKey(p)=&m {
                let r=a.create_inbound_session(their,p).map_err(|_| "INBOUND_FAILED")?;
                (r.session,r.plaintext)
            } else { return Err("SESSION_REQUIRED"); };
            if s.session_id()!=expected {return Err("SESSION_MISMATCH");}
            transition(&a,&s,json!(String::from_utf8(plain).map_err(|_|"INVALID_UTF8")?))
        }
        "inspectPrekey" => {
            let m: OlmMessage=serde_json::from_value(v.get("message").ok_or("INVALID_MESSAGE")?.clone()).map_err(|_|"INVALID_MESSAGE")?;
            if let OlmMessage::PreKey(p)=m {
                Ok(json!({"curve25519":p.identity_key().to_base64(),"sessionId":p.session_id()}))
            } else {Err("PREKEY_REQUIRED")}
        }
        "randomKey" => {
            let mut key=[0u8;32];
            OsRng.try_fill_bytes(&mut key).map_err(|_|"RNG_FAILED")?;
            Ok(json!({"key":STANDARD.encode(key)}))
        }
        "hash" => Ok(json!({"hash":STANDARD.encode(Sha256::digest(str_at(v,"input")?.as_bytes()))})),
        "localSeal" => {
            let key=decode(str_at(v,"key")?)?;
            let aad=str_at(v,"aad")?;
            let bytes=str_at(v,"plaintext")?.as_bytes();
            if bytes.len()>16*1024*1024 {return Err("STATE_TOO_LARGE");}
            let mut nonce=[0u8;12];
            OsRng.try_fill_bytes(&mut nonce).map_err(|_|"RNG_FAILED")?;
            let cipher=Aes256Gcm::new_from_slice(&key).map_err(|_|"AEAD_INVALID_KEY")?;
            let ct=cipher.encrypt(Nonce::from_slice(&nonce),Payload{msg:bytes,aad:aad.as_bytes()}).map_err(|_|"AEAD_FAILED")?;
            Ok(json!({"nonce":STANDARD.encode(nonce),"ciphertext":STANDARD.encode(ct)}))
        }
        "localOpen" => {
            let key=decode(str_at(v,"key")?)?;
            let nonce=decode(str_at(v,"nonce")?)?;
            let bytes=decode(str_at(v,"ciphertext")?)?;
            if nonce.len()!=12||bytes.len()>16*1024*1024+16 {return Err("AEAD_INVALID_INPUT");}
            let cipher=Aes256Gcm::new_from_slice(&key).map_err(|_|"AEAD_INVALID_KEY")?;
            let pt=cipher.decrypt(Nonce::from_slice(&nonce),Payload{msg:&bytes,aad:str_at(v,"aad")?.as_bytes()}).map_err(|_|"AEAD_AUTH_FAILED")?;
            Ok(json!({"plaintext":String::from_utf8(pt).map_err(|_|"INVALID_UTF8")?}))
        }
        "safety" => {
            let a=str_at(v,"a")?;let b=str_at(v,"b")?;
            ed(a)?;ed(b)?;
            let (a,b)=if a<b {(a,b)}else{(b,a)};
            let hash=Sha256::digest(format!("{a}|{b}").as_bytes());
            let groups=hash[..24].chunks_exact(2).map(|c|format!("{:05}",u16::from_be_bytes([c[0],c[1]]))).collect::<Vec<_>>();
            Ok(json!({"number":groups.join(" ")}))
        }
        "fileEncrypt" => {
            let bytes=decode(str_at(v,"bytes")?)?;
            if bytes.len()>16*1024*1024 {return Err("FILE_TOO_LARGE");}
            let aad=str_at(v,"aad")?;
            let mut key=[0u8;32];let mut nonce=[0u8;12];
            OsRng.try_fill_bytes(&mut key).map_err(|_|"RNG_FAILED")?;
            OsRng.try_fill_bytes(&mut nonce).map_err(|_|"RNG_FAILED")?;
            let cipher=Aes256Gcm::new_from_slice(&key).map_err(|_|"AEAD_FAILED")?;
            let ct=cipher.encrypt(Nonce::from_slice(&nonce),Payload{msg:&bytes,aad:aad.as_bytes()}).map_err(|_|"AEAD_FAILED")?;
            Ok(json!({"key":STANDARD.encode(key),"nonce":STANDARD.encode(nonce),"ciphertext":STANDARD.encode(ct)}))
        }
        "fileDecrypt" => {
            let bytes=decode(str_at(v,"ciphertext")?)?;
            if bytes.len()>16*1024*1024+16 {return Err("FILE_TOO_LARGE");}
            let key=decode(str_at(v,"key")?)?;let nonce=decode(str_at(v,"nonce")?)?;
            if key.len()!=32||nonce.len()!=12 {return Err("AEAD_INVALID_KEY");}
            let cipher=Aes256Gcm::new_from_slice(&key).map_err(|_|"AEAD_FAILED")?;
            let pt=cipher.decrypt(Nonce::from_slice(&nonce),Payload{msg:&bytes,aad:str_at(v,"aad")?.as_bytes()}).map_err(|_|"AEAD_AUTH_FAILED")?;
            Ok(json!({"bytes":STANDARD.encode(pt)}))
        }
        _=>Err("UNSUPPORTED_OPERATION")
    }
}
/// Single JSON RPC boundary. Errors contain only constant codes, never secrets.
pub fn call(request: &str) -> String {
    if request.len()>MAX {return json!({"ok":false,"error":"INPUT_TOO_LARGE"}).to_string();}
    let r=std::panic::catch_unwind(|| -> R<Value> {
        let v:Value=serde_json::from_str(request).map_err(|_|"INVALID_JSON")?;
        dispatch(&v)
    });
    match r {
        Ok(Ok(result))=>json!({"ok":true,"value":result}),
        Ok(Err(code))=>json!({"ok":false,"error":code}),
        Err(_)=>json!({"ok":false,"error":"NATIVE_FAILURE"})
    }.to_string()
}
