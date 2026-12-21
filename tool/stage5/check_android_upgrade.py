"""Conservative direct-APK preflight. Supply the published app signer and version floor."""
import argparse
from pathlib import Path
import re
import subprocess


def inspect(path):
    apk = str(path.resolve(strict=True))
    info = subprocess.check_output(['aapt', 'dump', 'badging', apk], text=True)
    package = re.search(r"^package: name='([^']+)' versionCode='(\d+)'", info, re.M)
    if not package or package[1] != 'app.nova.client':
        raise SystemExit('Expected app.nova.client')
    certs = subprocess.check_output(['apksigner', 'verify', '--print-certs', apk], text=True)
    digests = re.findall(r'^Signer #\d+ certificate SHA-256 digest: ([0-9a-fA-F]{64})$', certs, re.M)
    if len(digests) != 1:
        raise SystemExit('Review signer set manually')
    debug = 'application-debuggable' in info or 'CN=Android Debug' in certs
    return int(package[2]), digests[0].lower(), debug


def verify(old, candidate, maximum, fingerprint):
    old_code, old_signer, old_debug = old
    new_code, new_signer, new_debug = candidate
    if old_debug or new_debug:
        raise SystemExit('Debug APK or debug signer cannot qualify a release')
    if not 0 < old_code <= maximum < new_code <= 2100000000:
        raise SystemExit('Check published maximum and release versionCode')
    if old_signer != new_signer or new_signer != fingerprint.replace(':', '').lower():
        raise SystemExit('Signer mismatch. Review signing lineage and distribution channel')
    print(f'PASS app.nova.client {old_code} -> {new_code}, matching app signer. Device test required.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('old', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('--maximum', required=True, type=int)
    parser.add_argument('--sha256', required=True, help='Trusted app signing certificate SHA-256')
    args = parser.parse_args()
    verify(inspect(args.old), inspect(args.candidate), args.maximum, args.sha256)
