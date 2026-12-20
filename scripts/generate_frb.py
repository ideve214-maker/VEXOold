#!/usr/bin/env python3
"""Run from merged project root. Requires pinned real tools; no SDK API fakes."""
import os,pathlib,re,shutil,subprocess,sys
root=pathlib.Path(__file__).resolve().parent.parent
os.chdir(root)
def run(args):
    subprocess.run(args,check=True)
def output(args):
    return subprocess.check_output(args,text=True).strip()
assert '2.11.1' in output(['flutter_rust_bridge_codegen','--version']), 'FRB_VERSION_REQUIRED_2.11.1'
assert '1.0.118' in output(['cargo','expand','--version']), 'CARGO_EXPAND_VERSION_REQUIRED_1.0.118'
if not (root/'pubspec.yaml').exists():
    raise SystemExit('Run in merged vexo_native (pubspec.yaml required).')
os.environ['RUST_LOG']='info'
run(['flutter_rust_bridge_codegen','generate',
     '--rust-input','crate::api::olm','--rust-root','rust',
     '--rust-output','rust/src/frb_generated.rs',
     '--dart-output','lib/features/chat/data/stage5/generated',
     '--dart-entrypoint-class-name','VexoRustLib','--dart-root','.',
     '--no-web','--no-build-runner','--no-auto-upgrade-dependency',
     '--no-deps-check','--no-dart-fix','--stop-on-error'])
native=root/'rust/src/frb_generated.rs'
dart=root/'lib/features/chat/data/stage5/generated/frb_generated.dart'
api=root/'lib/features/chat/data/stage5/generated/api/olm.dart'
if not all(p.is_file() for p in (native,dart,api)):
    raise SystemExit('FRB_GENERATED_FILES_MISSING')
if not re.search(r'^\s*(?:pub\s+)?mod frb_generated\s*;', (root/'rust/src/lib.rs').read_text(), re.M):
    raise SystemExit('FRB_RUST_MODULE_MISSING')
# FRB --no-web 2.11.1 may leave an unreachable web import with no file.
# Native-only app: remove exactly this conditional clause, never fake a web binding.
text=dart.read_text()
text=re.sub(r"\s+if \(dart\.library\.js_interop\) 'frb_generated\.web\.dart'",'',text)
dart.write_text(text)
run(['cargo','build','--locked','--manifest-path','rust/Cargo.toml'])
shutil.copyfile(root/'scripts/frb_templates/frb_olm_loader.dart.in',
                root/'lib/features/chat/data/stage5/frb_olm_loader.dart')
print('Generated API. Keep production OlmActivation.disabled until target smoke and all release gates pass.')
