# Third-party pinned dependencies and evidence
- Vodozemac Rust 0.9.0, Apache-2.0, crates.io: https://crates.io/crates/vodozemac/0.9.0
- flutter_rust_bridge Rust + Dart + codegen 2.11.1: https://pub.dev/packages/flutter_rust_bridge/versions/2.11.1 ; https://github.com/fzyzcjy/flutter_rust_bridge
- @kinsh/vodozemac-wasm 0.4.2, Apache-2.0, public npm release included unchanged for offline synthetic test ONLY.
  SHA256 tarball: 83dc6e4afd0317bfb7c1791562a16ca6eef507da5158fc8f3eb0d032aad06690.
  pkg-web and pkg-node WASM SHA256: b05699476752705a95100a9c54874be89b636bd361497b524b798944b401ba12;
  public package registry metadata integrity SHA512 verified before extraction; LICENSE within archive.
  Source: https://www.npmjs.com/package/@kinsh/vodozemac-wasm/v/0.4.2
- juggle_im 0.10.72: https://pub.dev/packages/juggle_im/versions/0.10.72 (MIT; pub.dev marks uploader unverified; vendor SDK origin and native redistribution separately verify).
- firebase_core 4.1.1, firebase_messaging 16.0.1: public package archives and SDK constraints verified.
  https://pub.dev/packages/firebase_core/versions/4.1.1 ; https://pub.dev/packages/firebase_messaging/versions/16.0.1
- flutter_local_notifications 19.4.2: https://pub.dev/packages/flutter_local_notifications/versions/19.4.2 .
- Official integration references: https://firebase.google.com/docs/cloud-messaging/flutter/get-started ;
  https://learn.microsoft.com/en-us/windows/apps/develop/notifications/push-notifications/raw-notification-overview
- Cargo.lock fixes transitive Rust dependencies with registry checksums. Dependencies are not vendored
  (except the public old WASM experiment archive); resolve against trusted registries, retain third-party
  notices and audit CVEs/licenses before release. Not using AGPL flutter_vodozemac.

No live VEXO backend request; network activity limited to public package/toolchain downloads
and package documentation. No real user keys, credentials or chat data in vectors.
