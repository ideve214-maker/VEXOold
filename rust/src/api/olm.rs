/// No Dart implementation of Olm: all cryptographic operations go through Rust.
pub fn olm_call(request: String) -> String {
    crate::core::call(&request)
}
