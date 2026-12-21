"""Verify a trusted local APK on a dedicated physical Android test phone."""
import argparse
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

from verify_android_apk import verify

ROOT = Path(__file__).resolve().parents[2]
APP = 'app.nova.client'
TARGETS = {'arm64-v8a': 'aarch64-linux-android', 'armeabi-v7a': 'armv7a-linux-androideabi',
           'x86_64': 'x86_64-linux-android'}
LIBS = ('libsqlcipher.so', 'libvexo_olm_bridge.so')


def run(*cmd, timeout=180):
    result = subprocess.run([str(a) for a in cmd], capture_output=True, text=True,
                            errors='replace', timeout=timeout)
    if result.returncode:
        # Never dump adb logs, user data or signed package details into reports.
        failure = re.search(r'INSTALL_FAILED_[A-Z_]+|FAIL native probe line [0-9]+',
                            result.stdout + result.stderr)
        raise SystemExit(failure[0] if failure else f'FAIL {Path(cmd[0]).name} {cmd[1]}')
    return result.stdout.strip()


def sdk_tool(name):
    if shutil.which(name):
        return shutil.which(name)
    sdk = Path(os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or '.')
    folders = [sdk / 'platform-tools', *sorted((sdk / 'build-tools').glob('*'), reverse=True)]
    for folder in folders:
        found = shutil.which(name, path=str(folder))
        if found:
            return found
    raise SystemExit(f'Missing Android SDK tool: {name}')


def inspect(apk):
    run(sdk_tool('apksigner'), 'verify', apk)
    aapt = sdk_tool('aapt')
    info = run(aapt, 'dump', 'badging', apk)
    if f"package: name='{APP}'" not in info:
        raise SystemExit('Unexpected applicationId')
    tree = run(aapt, 'dump', 'xmltree', apk, 'AndroidManifest.xml')
    off = r'\(0x[0-9a-f]+\)=\(type 0x12\)0x0\s*$'
    if not re.search('android:usesCleartextTraffic' + off, tree, re.M):
        raise SystemExit('Cleartext policy check failed')
    for flag in ('firebase_messaging_auto_init_enabled', 'firebase_analytics_collection_enabled'):
        if not re.search(f'"{flag}".*\n +A: android:value' + off, tree, re.M):
            raise SystemExit('Unexpected Firebase policy: ' + flag)
    print('PASS APK signature validity, package ID, cleartext and Firebase metadata')
    with ZipFile(apk) as z:
        abis = {n.split('/')[1] for n in z.namelist() if n.startswith('lib/') and n.endswith('.so')}
    if not abis or not abis <= TARGETS.keys():
        raise SystemExit('Missing or unsupported APK ABI')
    verify(apk, next(iter(abis)) if len(abis) == 1 else None)
    return abis


def prepare(apk, abi, folder):
    ndk = Path(os.environ.get('ANDROID_NDK_HOME', '.'))
    compilers = list(ndk.glob('toolchains/llvm/prebuilt/*/bin/clang' + ('.exe' if os.name == 'nt' else '')))
    if len(compilers) != 1:
        raise SystemExit('Set ANDROID_NDK_HOME to the host NDK')
    run(compilers[0], '--target=' + TARGETS[abi] + '24', '-std=c11', '-Wall', '-Wextra', '-Werror',
        '-fPIE', '-pie', '-Wl,-z,max-page-size=16384',
        Path(__file__).with_name('android_native_probe.c'), '-ldl', '-o', folder / 'probe')
    with ZipFile(apk) as z:
        for name in LIBS:
            (folder / name).write_bytes(z.read(f'lib/{abi}/{name}'))
    print('PASS probe compilation', abi)


def select(serial):
    adb = sdk_tool('adb')
    devices = [line.split()[0] for line in run(adb, 'devices').splitlines()
               if len(line.split()) >= 2 and line.split()[1] == 'device']
    if serial is None and len(devices) == 1:
        serial = devices[0]
    if not serial or serial not in devices:
        raise SystemExit('Attach one authorized test phone or specify --serial')
    return lambda *args: run(adb, '-s', serial, *args)


def probe(device, folder):
    bindings = ROOT / 'lib/features/chat/data/stage5/generated/frb_generated.dart'
    expected = re.search(r'rustContentHash => (-?\d+);', bindings.read_text(encoding='utf8'))
    if not expected:
        raise SystemExit('Review FRB generated bindings')
    remote = '/data/local/tmp/vexo-' + secrets.token_hex(12)
    device('shell', 'mkdir', '-m', '700', remote)
    try:
        for name in ('probe', *LIBS):
            device('push', folder / name, remote + '/' + name)
        device('shell', 'chmod', '700', remote + '/probe')
        result = device('shell', f'cd {remote} && ./probe {expected[1]}')
        for marker in ('FRB_LOAD_AND_HASH', 'SQLCIPHER_VERSION_AND_WRITE',
                       'WRONG_KEY_REJECTED_ORIGINAL_RECOVERED'):
            if 'PASS ' + marker not in result.splitlines():
                raise SystemExit('Missing probe result: ' + marker)
            print('PASS', marker)
    finally:
        files = ('probe', *LIBS, 'probe.db', 'probe.db-journal', 'probe.db-wal', 'probe.db-shm')
        device('shell', 'rm', '-f', *(remote + '/' + name for name in files))
        device('shell', 'rmdir', remote)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('apk', type=Path)
    parser.add_argument('--serial')
    parser.add_argument('--prepare-only', action='store_true', help='No ADB or installation')
    parser.add_argument('--automated-only', action='store_true', help='Leave user flows pending')
    args = parser.parse_args()
    apk = args.apk.resolve(strict=True)
    abis = inspect(apk)
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        if args.prepare_only:
            for abi in sorted(abis):
                prepare(apk, abi, folder)
            print('PENDING all device checks')
            return
        device = select(args.serial)
        if device('shell', 'getprop', 'ro.kernel.qemu') == '1':
            raise SystemExit('A physical Android device is required')
        if int(device('shell', 'getprop', 'ro.build.version.sdk')) < 24:
            raise SystemExit('Android API 24+ required')
        supported = device('shell', 'getprop', 'ro.product.cpu.abilist').split(',')
        abi = next((a for a in supported if a in abis), None)
        if not abi:
            raise SystemExit('Device ABI not in APK')
        prepare(apk, abi, folder)
        probe(device, folder)
        if 'Success' not in device('install', '-r', apk):
            raise SystemExit('Installation not confirmed')
        result = device('shell', 'am', 'start', '-W', '-S', '-n', APP + '/.MainActivity')
        if 'Status: ok' not in result or not device('shell', 'pidof', APP):
            raise SystemExit('App launch not confirmed')
        print('PASS installation and launch')
    if args.automated_only:
        print('PENDING login, feed and push review')
        return
    for step in ('测试账号登录与重启恢复', '四档信息流、暗色与返回位置',
                 '私聊关闭且无明文降级', '推送关闭、退出换号隔离'):
        if input(f'{step} 已按清单验收？[y/N] ').strip().lower() != 'y':
            raise SystemExit('PENDING ' + step)
        print('MANUAL PASS', step)
    print('PASS current disabled configuration. Live push remains unverified.')


if __name__ == '__main__':
    main()
