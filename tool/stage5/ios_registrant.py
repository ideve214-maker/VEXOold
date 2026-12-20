"""Refresh the disabled-push registrant after flutter pub get, or verify with --check."""
import argparse
from pathlib import Path
import re

runner = Path(__file__).resolve().parents[2] / "ios" / "Runner"
source = runner / "GeneratedPluginRegistrant.m"
target = runner / "Stage5PluginRegistrant.m"


def filtered():
    text = source.read_text(encoding="utf-8")
    pattern = (r'(?m)^[ \t]*\[FLTFirebaseMessagingPlugin\s+registerWithRegistrar:'
               r'\s*\[registry\s+registrarForPlugin:@"FLTFirebaseMessagingPlugin"\]\];[ \t]*$')
    text, count = re.subn(pattern, "  // No automatic APNs registration in this build.", text)
    _, sep, body = text.partition("@implementation GeneratedPluginRegistrant")
    if not sep or count != 1 or "FLTFirebaseMessagingPlugin" in body:
        raise SystemExit("Review changed Flutter/Firebase registration before building iOS")
    return "// Derived locally from the current Flutter registrant. Push disabled.\n" + text


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    expected = filtered()
    if args.check:
        if target.read_text(encoding="utf-8") != expected:
            raise SystemExit("Run python3 tool/stage5/ios_registrant.py")
    else:
        target.write_text(expected, encoding="utf-8")
