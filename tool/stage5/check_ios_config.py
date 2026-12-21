"""Check the iOS source configuration on any host after flutter pub get."""
from pathlib import Path
import plistlib
import re
import subprocess
import sys

ios = Path(__file__).resolve().parents[2] / 'ios'


def require(condition, message):
    if not condition:
        raise SystemExit(message)


project = (ios / 'Runner.xcodeproj/project.pbxproj').read_text()
podfile = (ios / 'Podfile').read_text()
info = plistlib.loads((ios / 'Runner/Info.plist').read_bytes())
framework = plistlib.loads((ios / 'Flutter/AppFrameworkInfo.plist').read_bytes())
require(re.findall(r'IPHONEOS_DEPLOYMENT_TARGET = ([^;]+);', project) == ['15.0'] * 3,
        'Review deployment targets for Debug, Profile and Release')
require(framework['MinimumOSVersion'] == '15.0' and "platform :ios, '15.0'" in podfile,
        'AppFrameworkInfo.plist or Podfile target mismatch')
require(project.count('PRODUCT_BUNDLE_IDENTIFIER = app.nova.client;') == 3,
        'Runner bundle ID changed')
require('flutter_install_all_ios_pods' in podfile and 'flutter_additional_ios_build_settings' in podfile,
        'Review Flutter pod integration')
require(info.get('FirebaseMessagingAutoInitEnabled') is False and
        'remote-notification' not in info.get('UIBackgroundModes', []) and
        'CODE_SIGN_ENTITLEMENTS' not in project, 'Review push capabilities before enabling')
require('path = Stage5PluginRegistrant.m;' in project and
        '[Sqlite3FlutterLibsPlugin registerWithRegistrar:' in
        (ios / 'Runner/Stage5PluginRegistrant.m').read_text(), 'Review iOS plugin registration')
subprocess.run([sys.executable, str(Path(__file__).with_name('ios_registrant.py')), '--check'],
               check=True)
for mode in ('Debug', 'Release'):
    config = (ios / f'Flutter/{mode}.xcconfig').read_text()
    require('../stage5/Enabled.xcconfig' in config and
            'OTHER_LDFLAGS = -framework SQLCipher $(inherited) $(VEXO_OLM_LDFLAGS)' in config,
            f'Review {mode} linker flags')
link = (ios / 'stage5/VexoOlmLink.xcconfig').read_text()
for sdk, archive in [('iphoneos', '../rust/target/aarch64-apple-ios/release'),
                     ('iphonesimulator', 'stage5/simulator')]:
    require(f'VEXO_OLM_LDFLAGS[sdk={sdk}*] = -force_load "$(SRCROOT)/{archive}/libvexo_olm_bridge.a" -Wl,-export_dynamic' in link,
            f'Review {sdk} FRB archive and exports')
print('PASS iOS source checks (no native build or signature verification)')
