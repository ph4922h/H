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
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.FOREGROUND_SERVICE_MICROPHONE",
    "android.permission.WAKE_LOCK",
]

OPTIONAL_FEATURES = [
    "android.hardware.camera",
    "android.hardware.camera.autofocus",
    "android.hardware.microphone",
]


REQUIRED_ACTIVITY_CONFIG_CHANGES = (
    "orientation|keyboardHidden|keyboard|screenSize|locale|"
    "smallestScreenSize|screenLayout|uiMode|navigation|density"
)


def configure_main_activity_pip(root: ET.Element, name_attr: str) -> list[str]:
    changes: list[str] = []
    app_el = root.find("application")
    if app_el is None:
        return changes

    supports_pip_attr = f"{{{ANDROID_NS}}}supportsPictureInPicture"
    resizeable_attr = f"{{{ANDROID_NS}}}resizeableActivity"
    launch_mode_attr = f"{{{ANDROID_NS}}}launchMode"
    config_changes_attr = f"{{{ANDROID_NS}}}configChanges"

    for activity in app_el.findall("activity"):
        act_name = activity.attrib.get(name_attr, "")
        if act_name == ".MainActivity" or act_name.endswith(".MainActivity"):
            if activity.attrib.get(supports_pip_attr) != "true":
                activity.attrib[supports_pip_attr] = "true"
                changes.append("supportsPictureInPicture=true")
            if activity.attrib.get(resizeable_attr) != "true":
                activity.attrib[resizeable_attr] = "true"
                changes.append("resizeableActivity=true")
            if activity.attrib.get(launch_mode_attr) != "singleTask":
                activity.attrib[launch_mode_attr] = "singleTask"
                changes.append("launchMode=singleTask")
            if activity.attrib.get(config_changes_attr) != REQUIRED_ACTIVITY_CONFIG_CHANGES:
                activity.attrib[config_changes_attr] = REQUIRED_ACTIVITY_CONFIG_CHANGES
                changes.append("configChanges")
    return changes


def configure_youtube_share_and_queries(root: ET.Element, name_attr: str) -> list[str]:
    changes: list[str] = []
    mime_attr = f"{{{ANDROID_NS}}}mimeType"

    # 1. Declarar <queries> para o app oficial do YouTube e CustomTabsService (Android 11+)
    queries_el = root.find("queries")
    if queries_el is None:
        queries_el = ET.Element("queries")
        root.append(queries_el)
        changes.append("queries")

    has_yt_pkg = any(
        pkg.attrib.get(name_attr) == "com.google.android.youtube"
        for pkg in queries_el.findall("package")
    )
    if not has_yt_pkg:
        queries_el.append(ET.Element("package", {name_attr: "com.google.android.youtube"}))
        changes.append("query:youtube")

    has_custom_tabs_query = any(
        any(act.attrib.get(name_attr) == "android.support.customtabs.action.CustomTabsService" for act in intent_el.findall("action"))
        for intent_el in queries_el.findall("intent")
    )
    if not has_custom_tabs_query:
        ct_intent = ET.Element("intent")
        ct_intent.append(ET.Element("action", {name_attr: "android.support.customtabs.action.CustomTabsService"}))
        queries_el.append(ct_intent)
        changes.append("query:customtabs")

    # 2. Registrar receptor oficial ACTION_SEND (text/plain) em MainActivity para compartilhar do app YouTube para o H
    app_el = root.find("application")
    if app_el is not None:
        for activity in app_el.findall("activity"):
            act_name = activity.attrib.get(name_attr, "")
            if act_name == ".MainActivity" or act_name.endswith(".MainActivity"):
                has_send_filter = any(
                    any(act.attrib.get(name_attr) == "android.intent.action.SEND" for act in flt.findall("action"))
                    for flt in activity.findall("intent-filter")
                )
                if not has_send_filter:
                    send_filter = ET.Element("intent-filter")
                    send_filter.append(ET.Element("action", {name_attr: "android.intent.action.SEND"}))
                    send_filter.append(ET.Element("category", {name_attr: "android.intent.category.DEFAULT"}))
                    send_filter.append(ET.Element("data", {mime_attr: "text/plain"}))
                    activity.append(send_filter)
                    changes.append("intent-filter:ACTION_SEND")
    return changes


def configure_audio_call_service(root: ET.Element, name_attr: str) -> list[str]:
    changes: list[str] = []
    app_el = root.find("application")
    if app_el is None:
        return changes

    exported_attr = f"{{{ANDROID_NS}}}exported"
    fgs_type_attr = f"{{{ANDROID_NS}}}foregroundServiceType"
    target_service_name = ".HeAudioCallService"
    target_fgs_type = "mediaPlayback|microphone"

    existing_service = None
    for service in app_el.findall("service"):
        svc_name = service.attrib.get(name_attr, "")
        if svc_name == target_service_name or svc_name.endswith(".HeAudioCallService"):
            existing_service = service
            break

    if existing_service is None:
        svc_el = ET.Element(
            "service",
            {
                name_attr: target_service_name,
                exported_attr: "false",
                fgs_type_attr: target_fgs_type,
            },
        )
        app_el.append(svc_el)
        changes.append("service:.HeAudioCallService")
    else:
        if existing_service.attrib.get(exported_attr) != "false":
            existing_service.attrib[exported_attr] = "false"
            changes.append("service:exported=false")
        if existing_service.attrib.get(fgs_type_attr) != target_fgs_type:
            existing_service.attrib[fgs_type_attr] = target_fgs_type
            changes.append("service:foregroundServiceType")
    return changes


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

    pip_changes = configure_main_activity_pip(root, name_attr)
    yt_manifest_changes = configure_youtube_share_and_queries(root, name_attr)
    service_changes = configure_audio_call_service(root, name_attr)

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

    if "android.permission.SYSTEM_ALERT_WINDOW" in verified_perms:
        print("::error::Forbidden SYSTEM_ALERT_WINDOW permission found.", file=sys.stderr)
        return 1

    print(
        f"AndroidManifest.xml verified. Added permissions: {added_perms or 'none'}. "
        f"Added optional features: {added_features or 'none'}. "
        f"MainActivity updates: {pip_changes or 'none'}. "
        f"YouTube manifest updates: {yt_manifest_changes or 'none'}. "
        f"Service updates: {service_changes or 'none'}."
    )

    he_native_script = Path(__file__).with_name("configure-he-native.py")
    if he_native_script.exists():
        import subprocess
        subprocess.run([sys.executable, str(he_native_script)], check=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
