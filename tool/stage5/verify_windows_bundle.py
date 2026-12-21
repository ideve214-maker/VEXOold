"""Run with matching-architecture Python on a trusted local Windows build."""
import argparse
import ctypes as c
import filecmp
import os
from pathlib import Path
import struct


def machine(path):
    with path.open('rb') as stream:
        if stream.read(2) != b'MZ':
            raise ValueError(path)
        stream.seek(60)
        stream.seek(struct.unpack('<I', stream.read(4))[0])
        if stream.read(4) != b'PE\0\0':
            raise ValueError(path)
        return struct.unpack('<H', stream.read(2))[0]


def cipher_version(lib):
    db = c.c_void_p()
    stmt = c.c_void_p()
    if lib.sqlite3_open(b':memory:', c.byref(db)):
        raise RuntimeError('sqlite3_open failed')
    try:
        if lib.sqlite3_prepare_v2(db, b'PRAGMA cipher_version', -1, c.byref(stmt), None):
            raise RuntimeError('cipher_version query failed')
        if lib.sqlite3_step(stmt) != 100:  # SQLITE_ROW
            raise RuntimeError('SQLCIPHER_REQUIRED')
        lib.sqlite3_column_text.restype = c.c_char_p
        version = lib.sqlite3_column_text(stmt, 0)
        if not version:
            raise RuntimeError('SQLCIPHER_REQUIRED')
        return version.decode('ascii')
    finally:
        lib.sqlite3_finalize(stmt)
        lib.sqlite3_close(db)


def verify(bundle, arch):
    bridge = bundle / 'vexo_olm_bridge.dll'
    staged = Path(__file__).resolve().parents[2] / 'windows/stage5/native' / arch / bridge.name
    required = {'client.exe', 'flutter_windows.dll', 'sqlcipher_flutter_libs_plugin.dll',
                'sqlite3.dll', 'libmpv-2.dll', bridge.name}
    # A matching bridge alone is insufficient if a plugin ships x64-only binaries.
    for name in sorted(required | {p.name for p in bundle.glob('*.dll')}):
        if machine(bundle / name) != {'x64': 0x8664, 'arm64': 0xaa64}[arch]:
            raise ValueError(f'Wrong architecture: {name}')
    if not filecmp.cmp(staged, bridge, shallow=False):
        raise ValueError('Olm differs from staged build')
    with os.add_dll_directory(str(bundle)):
        olm = c.CDLL(str(bridge))
        for symbol in ('frb_get_rust_content_hash', 'frb_pde_ffi_dispatcher_primary'):
            getattr(olm, symbol)
        print(arch, 'FRB exports OK, SQLCipher', cipher_version(c.CDLL(str(bundle / 'sqlite3.dll'))))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundle', type=Path)
    parser.add_argument('arch', choices=['x64', 'arm64'])
    args = parser.parse_args()
    verify(args.bundle.resolve(strict=True), args.arch)
