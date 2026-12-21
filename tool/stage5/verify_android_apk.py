"""Verify a universal or per-ABI APK, including the ABI of the engine, FRB and SQLCipher."""

import argparse
import struct
from zipfile import ZipFile

# (ELF class, e_machine)
ABIS = {"armeabi-v7a": (1, 40), "arm64-v8a": (2, 183), "x86_64": (2, 62)}
LIBRARIES = ("libflutter.so", "libvexo_olm_bridge.so", "libsqlcipher.so")


def verify(path, abi_filter=None):
    with ZipFile(path) as apk:
        names = apk.namelist()
        actual = {
            name.split("/")[1] for name in names
            if name.startswith("lib/") and name.endswith(".so")
        }
        if abi_filter and actual != {abi_filter}:
            raise ValueError(f"Expected only {abi_filter}, found {sorted(actual)}")
        for abi, expected in ABIS.items():
            if abi_filter and abi_filter != abi:
                continue
            for library in LIBRARIES:
                entry = f"lib/{abi}/{library}"
                if names.count(entry) != 1:
                    raise ValueError(f"Missing or duplicate APK entry {entry}")
                with apk.open(entry) as src:
                    binary = src.read(64)
                if len(binary) < 64 or binary[:4] != b"\x7fELF" or binary[5] != 1:
                    raise ValueError(f"Invalid ELF header in {entry}")
                kind, machine = struct.unpack_from("<HH", binary, 16)
                if kind != 3 or (binary[4], machine) != expected:
                    raise ValueError(f"Wrong native library architecture in {entry}")
                print(f"PASS {entry} ({apk.getinfo(entry).file_size} bytes)")
        corrupt = apk.testzip()
        if corrupt is not None:
            raise ValueError(f"Invalid APK entry {corrupt}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", nargs="?", default="build/app/outputs/flutter-apk/app-debug.apk")
    parser.add_argument("--abi", choices=ABIS, help="Check one split APK only")
    args = parser.parse_args()
    verify(args.apk, args.abi)
