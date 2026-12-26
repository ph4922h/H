"""Ensure H's Capacitor AndroidManifest.xml declares required runtime permissions.

Runs safely and idempotently after `npx cap sync android`.
Does NOT touch signingConfigs, keystore, google-services.json, or Secrets.
"""

from pathlib import Path
import sys
import xml.etree.ElementTree as ET

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ET.register_namespace("android", ANDROID_NS)

MANIFEST_PATH = Path("android/app/src/main/AndroidManifest.xml")

REQUIRED_PERMISSIONS = [
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.CAMERA",
    "android.permission.RECORD_AUDIO",
    "android.permission.MODIFY_AUDIO_SETTINGS",
    "android.permission.POST_NOTIFICATIONS",
]

OPTIONAL_FEATURES = [
    "android.hardware.camera",
    "android.hardware.camera.autofocus",
    "android.hardware.microphone",
]


def main() -> int:
    if not MANIFEST_PATH.exists():
        print(f"::error::{MANIFEST_PATH} not found.", file=sys.stderr)
        return 1

    try:
        tree = ET.parse(MANIFEST_PATH)
        root = tree.getroot()
    except ET.ParseError as exc:
        print(f"::error::Failed parsing {MANIFEST_PATH}: {exc}", file=sys.stderr)
        return 1

    name_attr = f"{{{ANDROID_NS}}}name"
    req_attr = f"{{{ANDROID_NS}}}required"

    existing_perms = {
        el.attrib.get(name_attr)
        for el in root.findall("uses-permission")
        if el.attrib.get(name_attr)
    }

    existing_features = {
        el.attrib.get(name_attr)
        for el in root.findall("uses-feature")
        if el.attrib.get(name_attr)
    }

    added_perms = []
    added_features = []

    for perm in REQUIRED_PERMISSIONS:
        if perm not in existing_perms:
            el = ET.Element("uses-permission", {name_attr: perm})
            root.insert(0, el)
            existing_perms.add(perm)
            added_perms.append(perm)

    for feat in OPTIONAL_FEATURES:
        if feat not in existing_features:
            el = ET.Element("uses-feature", {name_attr: feat, req_attr: "false"})
            insert_idx = len(root.findall("uses-permission"))
            root.insert(insert_idx, el)
            existing_features.add(feat)
            added_features.append(feat)

    ET.indent(tree, space="    ")
    tree.write(MANIFEST_PATH, encoding="utf-8", xml_declaration=True)

    # Verification pass
    verify_root = ET.parse(MANIFEST_PATH).getroot()
    verified_perms = {
        el.attrib.get(name_attr)
        for el in verify_root.findall("uses-permission")
    }
    missing = [p for p in REQUIRED_PERMISSIONS if p not in verified_perms]
    if missing:
        print(
            f"::error::Missing required permissions after patch: {missing}",
            file=sys.stderr,
        )
        return 1

    print(
        f"AndroidManifest.xml verified. Added permissions: {added_perms or 'none'}. "
        f"Added optional features: {added_features or 'none'}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
