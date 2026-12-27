"""Configure H's native Capacitor Android bridge, PiP lifecycle, and version metadata.

Runs safely and idempotently after `npx cap sync android` and before `configure-signing.py`.
Does NOT touch signingConfigs, keystore, google-services.json, or Secrets.
"""

from pathlib import Path
import re
import sys

PLUGIN_PATH = Path("android/app/src/main/java/br/familia/he/HeNativeBridgePlugin.java")
MAIN_ACTIVITY_PATH = Path("android/app/src/main/java/br/familia/he/MainActivity.java")
APP_BUILD_GRADLE_PATH = Path("android/app/build.gradle")

TARGET_VERSION_CODE = 2
TARGET_VERSION_NAME = "1.1.0"

HE_NATIVE_BRIDGE_JAVA = """package br.familia.he;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Rational;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;

@CapacitorPlugin(
    name = "HeNativeBridge",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class HeNativeBridgePlugin extends Plugin {

    private static final String NOTIF_CHANNEL_ID = "he_e_notifications";
    private static final String NOTIF_CHANNEL_NAME = "Notificações de E";

    private static volatile WeakReference<HeNativeBridgePlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean screenSharePipEnabled = false;
    private static volatile int pipAspectWidth = 9;
    private static volatile int pipAspectHeight = 16;

    @Override
    public void load() {
        activeInstance = new WeakReference<>(this);
        ensureNotificationChannel();
    }

    public static boolean isScreenSharePipEnabled() {
        return screenSharePipEnabled;
    }

    @NonNull
    public static PictureInPictureParams buildPipParams(boolean autoEnter) {
        int safeW = Math.max(1, pipAspectWidth);
        int safeH = Math.max(1, pipAspectHeight);
        double ratio = (double) safeW / (double) safeH;
        // Android exige proporção entre ~1:2.39 e 2.39:1
        double clamped = Math.max(0.45d, Math.min(2.35d, ratio));
        int scaledW = Math.max(45, (int) Math.round(clamped * 100.0d));
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(scaledW, 100));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(autoEnter);
        }
        return builder.build();
    }

    public static void notifyPipChanged(boolean isInPictureInPicture) {
        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = new JSObject();
        payload.put("isInPictureInPicture", isInPictureInPicture);
        instance.notifyListeners("pipModeChanged", payload, true);
    }

    public static void notifyAppResumed() {
        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = instance.buildPermissionStatesObject();
        instance.notifyListeners("appResumed", payload, false);
    }

    @PluginMethod
    public void getAppVersionInfo(PluginCall call) {
        JSObject res = new JSObject();
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info = pm.getPackageInfo(ctx.getPackageName(), 0);
            long versionCode = PackageInfoCompat.getLongVersionCode(info);
            res.put("packageName", ctx.getPackageName());
            res.put("versionCode", versionCode);
            res.put("versionName", info.versionName != null ? info.versionName : "1.0");
        } catch (Exception e) {
            res.put("packageName", "br.familia.he");
            res.put("versionCode", 1);
            res.put("versionName", "1.0");
        }
        call.resolve(res);
    }

    @PluginMethod
    public void getPermissionStates(PluginCall call) {
        call.resolve(buildPermissionStatesObject());
    }

    @PluginMethod
    public void requestSinglePermission(PluginCall call) {
        String alias = call.getString("permission");
        if (alias == null || (!"notifications".equals(alias) && !"camera".equals(alias) && !"microphone".equals(alias))) {
            call.reject("Permissão inválida. Use notifications, camera ou microphone.");
            return;
        }

        if ("notifications".equals(alias) && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            boolean enabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
            JSObject res = new JSObject();
            res.put("permission", "notifications");
            res.put("state", enabled ? "granted" : "denied");
            res.put("granted", enabled);
            res.put("permanentlyDenied", !enabled);
            call.resolve(res);
            return;
        }

        requestPermissionForAlias(alias, call, "onSinglePermissionResult");
    }

    @PermissionCallback
    private void onSinglePermissionResult(PluginCall call) {
        if (call == null) return;
        String alias = call.getString("permission");
        if (alias == null) {
            call.reject("Alias da permissão ausente.");
            return;
        }
        String stateStr = resolvePermissionStateForAlias(alias);
        boolean granted = "granted".equals(stateStr);
        JSObject res = new JSObject();
        res.put("permission", alias);
        res.put("state", stateStr);
        res.put("granted", granted);
        res.put("permanentlyDenied", "denied".equals(stateStr));
        call.resolve(res);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        String target = call.getString("target", "app");
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity indisponível.");
            return;
        }
        try {
            Intent intent;
            if ("notifications".equals(target) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
            } else {
                intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", activity.getPackageName(), null)
                );
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            call.resolve();
        } catch (Exception fallbackErr) {
            try {
                Intent fallback = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", activity.getPackageName(), null)
                );
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(fallback);
                call.resolve();
            } catch (Exception err) {
                call.reject("Não foi possível abrir as configurações do Android.", err);
            }
        }
    }

    @PluginMethod
    public void showLocalNotification(PluginCall call) {
        String title = call.getString("title", "Nova notificação em E");
        String body = call.getString("body", "");
        String tag = call.getString("tag", String.valueOf(System.currentTimeMillis()));

        Context ctx = getContext();
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        boolean osEnabled = nm.areNotificationsEnabled();
        if (!osEnabled) {
            JSObject skipped = new JSObject();
            skipped.put("shown", false);
            skipped.put("reason", "notifications_disabled");
            call.resolve(skipped);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            JSObject skipped = new JSObject();
            skipped.put("shown", false);
            skipped.put("reason", "permission_denied");
            call.resolve(skipped);
            return;
        }

        ensureNotificationChannel();

        Intent launchIntent = new Intent(ctx, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            ctx,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int iconRes = ctx.getApplicationInfo().icon != 0
            ? ctx.getApplicationInfo().icon
            : android.R.drawable.ic_dialog_info;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, NOTIF_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        int notifId = (tag != null ? tag.hashCode() : (int) System.currentTimeMillis()) & 0x7fffffff;
        nm.notify(notifId, builder.build());

        JSObject res = new JSObject();
        res.put("shown", true);
        call.resolve(res);
    }

    @PluginMethod
    public void setScreenSharePipState(PluginCall call) {
        Boolean activeVal = call.getBoolean("active", false);
        Integer wVal = call.getInt("aspectWidth", 9);
        Integer hVal = call.getInt("aspectHeight", 16);

        screenSharePipEnabled = Boolean.TRUE.equals(activeVal);
        if (wVal != null && wVal > 0) pipAspectWidth = wVal;
        if (hVal != null && hVal > 0) pipAspectHeight = hVal;

        Activity activity = getActivity();
        if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.runOnUiThread(() -> {
                try {
                    activity.setPictureInPictureParams(buildPipParams(screenSharePipEnabled));
                } catch (Exception ignored) {
                }
            });
        }

        JSObject res = new JSObject();
        res.put("supported", isPipSupported());
        res.put("screenSharePipActive", screenSharePipEnabled);
        call.resolve(res);
    }

    @PluginMethod
    public void enterPictureInPicture(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || !isPipSupported()) {
            JSObject res = new JSObject();
            res.put("entered", false);
            res.put("supported", false);
            res.put("isInPictureInPicture", false);
            call.resolve(res);
            return;
        }

        Integer wVal = call.getInt("aspectWidth", pipAspectWidth);
        Integer hVal = call.getInt("aspectHeight", pipAspectHeight);
        if (wVal != null && wVal > 0) pipAspectWidth = wVal;
        if (hVal != null && hVal > 0) pipAspectHeight = hVal;
        screenSharePipEnabled = true;

        activity.runOnUiThread(() -> {
            boolean entered = false;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    entered = activity.enterPictureInPictureMode(buildPipParams(true));
                }
            } catch (Exception ignored) {
                entered = false;
            }
            JSObject res = new JSObject();
            res.put("entered", entered);
            res.put("supported", true);
            res.put("isInPictureInPicture", activity.isInPictureInPictureMode());
            call.resolve(res);
        });
    }

    @PluginMethod
    public void getPipState(PluginCall call) {
        Activity activity = getActivity();
        boolean inPip = activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activity.isInPictureInPictureMode();
        JSObject res = new JSObject();
        res.put("supported", isPipSupported());
        res.put("isInPictureInPicture", inPip);
        res.put("screenSharePipActive", screenSharePipEnabled);
        call.resolve(res);
    }

    private boolean isPipSupported() {
        Activity activity = getActivity();
        if (activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return false;
        }
        return activity.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getContext().getSystemService(NotificationManager.class);
            if (manager != null && manager.getNotificationChannel(NOTIF_CHANNEL_ID) == null) {
                NotificationChannel channel = new NotificationChannel(
                    NOTIF_CHANNEL_ID,
                    NOTIF_CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Avisos recebidos em tempo real do aparelho E conectado");
                manager.createNotificationChannel(channel);
            }
        }
    }

    private String resolvePermissionStateForAlias(String alias) {
        Context ctx = getContext();
        if ("notifications".equals(alias)) {
            boolean osEnabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                return osEnabled ? "granted" : "denied";
            }
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
                return osEnabled ? "granted" : "denied";
            }
            PermissionState state = getPermissionState("notifications");
            return state != null ? state.toString() : "prompt";
        }
        String manifestPerm = "camera".equals(alias)
            ? Manifest.permission.CAMERA
            : Manifest.permission.RECORD_AUDIO;
        if (ContextCompat.checkSelfPermission(ctx, manifestPerm) == PackageManager.PERMISSION_GRANTED) {
            return "granted";
        }
        PermissionState state = getPermissionState(alias);
        return state != null ? state.toString() : "prompt";
    }

    private JSObject buildPermissionStatesObject() {
        JSObject res = new JSObject();
        res.put("notifications", resolvePermissionStateForAlias("notifications"));
        res.put("camera", resolvePermissionStateForAlias("camera"));
        res.put("microphone", resolvePermissionStateForAlias("microphone"));
        res.put("notificationsEnabledBySystem", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        res.put("sdkInt", Build.VERSION.SDK_INT);
        return res;
    }
}
"""

MAIN_ACTIVITY_JAVA = """package br.familia.he;

import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.annotation.NonNull;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HeNativeBridgePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().onResume();
            bridge.getWebView().resumeTimers();
        }
        HeNativeBridgePlugin.notifyAppResumed();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (HeNativeBridgePlugin.isScreenSharePipEnabled()
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !isInPictureInPictureMode()) {
            try {
                enterPictureInPictureMode(HeNativeBridgePlugin.buildPipParams(true));
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(
            boolean isInPictureInPictureMode,
            @NonNull Configuration newConfig
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().onResume();
            bridge.getWebView().resumeTimers();
        }
        HeNativeBridgePlugin.notifyPipChanged(isInPictureInPictureMode);
    }
}
"""


def update_app_build_gradle() -> str:
    if not APP_BUILD_GRADLE_PATH.exists():
        return "skipped (build.gradle missing)"
    content = APP_BUILD_GRADLE_PATH.read_text(encoding="utf-8")
    updated = re.sub(
        r"versionCode\s+\d+",
        f"versionCode {TARGET_VERSION_CODE}",
        content,
        count=1,
    )
    updated = re.sub(
        r'versionName\s+"[^"]+"',
        f'versionName "{TARGET_VERSION_NAME}"',
        updated,
        count=1,
    )
    if updated != content:
        APP_BUILD_GRADLE_PATH.write_text(updated, encoding="utf-8")
        return f"updated to versionCode={TARGET_VERSION_CODE}, versionName={TARGET_VERSION_NAME}"
    return f"already at versionCode={TARGET_VERSION_CODE}, versionName={TARGET_VERSION_NAME}"


def main() -> int:
    if not MAIN_ACTIVITY_PATH.parent.exists():
        print(
            f"::error::Android Java source folder not found: {MAIN_ACTIVITY_PATH.parent}",
            file=sys.stderr,
        )
        return 1

    PLUGIN_PATH.write_text(HE_NATIVE_BRIDGE_JAVA, encoding="utf-8")
    MAIN_ACTIVITY_PATH.write_text(MAIN_ACTIVITY_JAVA, encoding="utf-8")
    gradle_status = update_app_build_gradle()

    if "registerPlugin(HeNativeBridgePlugin.class)" not in MAIN_ACTIVITY_PATH.read_text(encoding="utf-8"):
        print("::error::MainActivity.java missing HeNativeBridgePlugin registration.", file=sys.stderr)
        return 1

    print(
        f"HeNativeBridgePlugin.java and MainActivity.java configured. "
        f"app/build.gradle: {gradle_status}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
