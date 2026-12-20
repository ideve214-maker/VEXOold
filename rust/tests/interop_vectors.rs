// Tests operate only on synthetic fixture keys.
use serde_json::{json,Value};
use vexo_olm_bridge::core::call;
fn rpc(v:Value)->Value {serde_json::from_str(&call(&v.to_string())).unwrap()}
fn vector_file()->Value {
    let path=std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../experiments/p0_1/vectors/synthetic_vectors.json");
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}
#[test]
fn replay_wasm_to_native_and_migration_vectors(){
    let data=vector_file();
    for v in data["vectors"].as_array().unwrap(){
        let message=&v["message"];
        let r=rpc(json!({"op":"decrypt","accountPickle":v["receiverAccountPickle"],
            "sessionPickle":v["receiverSessionPickle"],"peerCurve":v["senderIdentity"]["curve25519"],
            "sessionId":message["sessionId"],"message":{"type":message["type"],"body":message["body"]}}));
        assert_eq!(r["ok"],true,"{}",v["name"]);
        assert_eq!(r["value"]["result"],v["expected"]);
    }
}
#[test]
fn account_pickle_corruption_never_creates_account(){
    let r=rpc(json!({"op":"inspect","accountPickle":"broken"}));
    assert_eq!(r,json!({"ok":false,"error":"ACCOUNT_PICKLE_INVALID"}));
}
#[test]
fn session_pickle_corruption_never_creates_session(){
    let r=rpc(json!({"op":"inspectSession","sessionPickle":"{}"}));
    assert_eq!(r,json!({"ok":false,"error":"SESSION_PICKLE_INVALID"}));
}
#[test]
fn authenticated_state_wrong_key_fails(){
    let k=rpc(json!({"op":"randomKey"}))["value"]["key"].clone();
    let wrong=rpc(json!({"op":"randomKey"}))["value"]["key"].clone();
    let sealed=rpc(json!({"op":"localSeal","key":k,"aad":"synthetic:A","plaintext":"synthetic"}));
    let r=rpc(json!({"op":"localOpen","key":wrong,"aad":"synthetic:A",
      "nonce":sealed["value"]["nonce"],"ciphertext":sealed["value"]["ciphertext"]}));
    assert_eq!(r,json!({"ok":false,"error":"AEAD_AUTH_FAILED"}));
}
#[test]
fn invalid_rpc_fails_without_state(){
    assert_eq!(serde_json::from_str::<Value>(&call("{")).unwrap(),json!({"ok":false,"error":"INVALID_JSON"}));
}
