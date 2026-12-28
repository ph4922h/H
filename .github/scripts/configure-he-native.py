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

TARGET_VERSION_CODE = 15
TARGET_VERSION_NAME = "1.3.2"

HE_NATIVE_BRIDGE_JAVA = """package br.familia.he;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.util.Log;
import android.util.Rational;
import android.app.Dialog;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.Window;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.app.NotificationCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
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
import java.io.UnsupportedEncodingException;
import java.lang.ref.WeakReference;
import java.net.URLEncoder;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "HeNativeBridge",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS }),
        @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }),
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class HeNativeBridgePlugin extends Plugin {

    private static final String TAG_YT_DIAG = "HeYouTubeDiag";
    private static final String NOTIF_CHANNEL_ID = "he_e_notifications";
    private static final String NOTIF_CHANNEL_NAME = "Notificações do aparelho";
    private static final int MAX_DIAG_CONSOLE_ITEMS = 12;
    private static final int MAX_DIAG_HTTP_ERROR_ITEMS = 8;
    private static final int MAX_DIAG_WEB_ERROR_ITEMS = 6;
    private static final int MAX_DIAG_REFERER_ITEMS = 8;

    private static volatile WeakReference<HeNativeBridgePlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean screenSharePipEnabled = false;
    private static volatile boolean youtubeSessionActive = false;
    private static volatile boolean youtubePipActive = false;
    private static volatile int pipAspectWidth = 9;
    private static volatile int pipAspectHeight = 16;
    private static volatile JSObject pendingSharedYouTubeVideo = null;
    private static volatile long sharedYouTubeSeq = 0L;
    private Dialog youtubeDialog = null;
    private WebView youtubeWebView = null;
    private boolean youtubeVideoEmitted = false;
    private FrameLayout youtubePlayerContainer = null;
    private WebView youtubePlayerWebView = null;
    private long activePlayerInstanceSeq = 0L;
    private boolean youtubeFullscreenActive = false;
    private final Object ytDiagLock = new Object();
    private volatile String lastVerifiedYouTubeReferer = null;
    private volatile String lastVerifiedYouTubeRefererStatus = "not_observed";
    private volatile String lastVerifiedYouTubeHost = null;
    private volatile String lastVerifiedYouTubePath = null;
    private volatile String lastEmbedReferer = null;
    private volatile String lastEmbedRefererStatus = "not_observed";
    private volatile String lastPlayerUserAgent = null;
    private volatile String lastPlayerPageDiag = null;
    private volatile Integer lastIframeErrorCode = null;
    private final Deque<String> ytRefererEvents = new ArrayDeque<>();
    private final Deque<String> ytHttpErrors = new ArrayDeque<>();
    private final Deque<String> ytWebErrors = new ArrayDeque<>();
    private final Deque<String> ytConsoleMessages = new ArrayDeque<>();

    private static final String DEFAULT_YOUTUBE_APP_HOST = "br.familia.he";
    private static final String YOUTUBE_PLAYER_PAGE_PATH = "/youtube-player.html";
    private static final String YOUTUBE_LOAD_METHOD = "loadDataWithBaseURL";
    private static final String REFERRER_POLICY_VALUE = "strict-origin-when-cross-origin";
    private static final String YOUTUBE_JS_BRIDGE_NAME = "HeYouTubeBridge";
    private static final Pattern SAFE_PARAM_REGEX = Pattern.compile("[^a-zA-Z0-9_]");
    private static final Pattern VALID_APP_HOST_REGEX = Pattern.compile("^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$");
    private static final Set<String> ALLOWED_EMBED_SUBFRAME_HOSTS = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
        "www.youtube.com",
        "youtube.com",
        "m.youtube.com",
        "www.youtube-nocookie.com",
        "youtube-nocookie.com",
        "consent.youtube.com",
        "consent.google.com",
        "accounts.youtube.com",
        "accounts.google.com"
    )));

    private static final Pattern YT_VIDEO_ID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{11}$");

    @Override
    public void load() {
        activeInstance = new WeakReference<>(this);
        ensureNotificationChannel();
    }

    public static boolean isScreenSharePipEnabled() {
        return screenSharePipEnabled && !youtubeSessionActive;
    }

    public static boolean isYouTubeSessionActive() {
        return youtubeSessionActive;
    }

    public static void clearScreenSharePipState() {
        screenSharePipEnabled = false;
    }

    @NonNull
    public static PictureInPictureParams buildPipParams(boolean autoEnter) {
        int safeW = Math.max(1, pipAspectWidth);
        int safeH = Math.max(1, pipAspectHeight);
        double ratio = (double) safeW / (double) safeH;
        // Android exige proporção entre ~1:2.39 e 2.39:1
        double clamped = Math.max(0.42d, Math.min(2.39d, ratio));
        int scaledW = Math.max(420, (int) Math.round(clamped * 1000.0d));
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(scaledW, 1000));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(autoEnter);
            builder.setSeamlessResizeEnabled(true);
        }
        return builder.build();
    }

    @NonNull
    public static PictureInPictureParams buildYouTubePipParams() {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(false);
            builder.setSeamlessResizeEnabled(true);
        }
        return builder.build();
    }

    public static void applyPipVisualMode(Activity activity, WebView webView, boolean inPip) {
        if (activity == null) return;
        try {
            View content = activity.findViewById(android.R.id.content);
            if (content != null) {
                if (inPip) {
                    content.setPadding(0, 0, 0, 0);
                    content.setBackgroundColor(Color.BLACK);
                } else {
                    ViewCompat.requestApplyInsets(content);
                }
                content.requestLayout();
            }
            if (inPip && activity.getWindow() != null) {
                activity.getWindow().getDecorView().setBackgroundColor(Color.BLACK);
            }
            HeNativeBridgePlugin inst = activeInstance.get();
            if (inst != null && inst.youtubePlayerContainer != null) {
                FrameLayout ytContainer = inst.youtubePlayerContainer;
                if (inPip && youtubePipActive) {
                    applyCornerOutline(ytContainer, activity, 0.0d);
                    FrameLayout.LayoutParams fullLp = new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    );
                    fullLp.gravity = Gravity.TOP | Gravity.START;
                    fullLp.leftMargin = 0;
                    fullLp.topMargin = 0;
                    ytContainer.setLayoutParams(fullLp);
                    ytContainer.setVisibility(View.VISIBLE);
                    ytContainer.bringToFront();
                    ytContainer.requestLayout();
                } else if (!inPip && youtubePipActive) {
                    youtubePipActive = false;
                }
            }
            if (webView != null) {
                if (inPip) {
                    webView.setPadding(0, 0, 0, 0);
                    webView.setBackgroundColor(Color.BLACK);
                } else {
                    webView.setBackgroundColor(Color.parseColor("#0A0C10"));
                }
                String flag = inPip ? "true" : "false";
                if (!inPip) {
                    webView.setScaleX(1f);
                    webView.setScaleY(1f);
                    webView.scrollTo(0, 0);
                }
                String resetJs = inPip
                    ? ""
                    : "if(document.documentElement){document.documentElement.style.zoom='';}"
                      + "if(document.body){document.body.style.zoom='';}"
                      + "var vp=document.querySelector('meta[name=viewport]');"
                      + "if(vp){vp.setAttribute('content','width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');}"
                      + "window.scrollTo(0,0);";
                String js = "(function(){if(document.documentElement){document.documentElement.classList.toggle('he-in-pip'," + flag + ");}"
                    + resetJs
                    + "window.dispatchEvent(new CustomEvent('he:pip',{detail:{isInPictureInPicture:" + flag + "}}));})();";
                webView.evaluateJavascript(js, null);
                webView.onResume();
                webView.resumeTimers();
                webView.requestLayout();
                if (!inPip) {
                    final Activity actRef = activity;
                    final WebView wvRef = webView;
                    wvRef.postDelayed(() -> {
                        try {
                            if (actRef.isFinishing() || actRef.isDestroyed()) return;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && actRef.isInPictureInPictureMode()) return;
                            wvRef.setScaleX(1f);
                            wvRef.setScaleY(1f);
                            wvRef.scrollTo(0, 0);
                            View c = actRef.findViewById(android.R.id.content);
                            if (c != null) {
                                ViewCompat.requestApplyInsets(c);
                                c.requestLayout();
                            }
                            wvRef.evaluateJavascript(
                                "(function(){if(document.documentElement){document.documentElement.classList.remove('he-in-pip');document.documentElement.style.zoom='';}"
                                + "if(document.body){document.body.style.zoom='';}"
                                + "var vp=document.querySelector('meta[name=viewport]');"
                                + "if(vp){vp.setAttribute('content','width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover');}"
                                + "window.scrollTo(0,0);})();",
                                null
                            );
                            wvRef.requestLayout();
                        } catch (Exception ignored) {
                        }
                    }, 180L);
                }
            }
        } catch (Exception ignored) {
        }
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

    public static void notifyAppPaused(boolean isInPictureInPicture) {
        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = new JSObject();
        payload.put("isInPictureInPicture", isInPictureInPicture);
        instance.notifyListeners("appPaused", payload, false);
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
                    activity.setPictureInPictureParams(buildPipParams(screenSharePipEnabled && !youtubeSessionActive));
                } catch (Exception ignored) {
                }
            });
        }

        JSObject res = new JSObject();
        res.put("supported", isPipSupported());
        res.put("screenSharePipActive", screenSharePipEnabled && !youtubeSessionActive);
        call.resolve(res);
    }

    @PluginMethod
    public void enterPictureInPicture(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || !isPipSupported() || youtubeSessionActive) {
            JSObject res = new JSObject();
            res.put("entered", false);
            res.put("supported", isPipSupported());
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
            WebView webView = bridge != null ? bridge.getWebView() : null;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    applyPipVisualMode(activity, webView, true);
                    notifyPipChanged(true);
                    entered = activity.enterPictureInPictureMode(buildPipParams(true));
                    if (!entered && !activity.isInPictureInPictureMode()) {
                        applyPipVisualMode(activity, webView, false);
                        notifyPipChanged(false);
                    }
                }
            } catch (Exception ignored) {
                entered = false;
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !activity.isInPictureInPictureMode()) {
                    applyPipVisualMode(activity, webView, false);
                    notifyPipChanged(false);
                }
            }
            JSObject res = new JSObject();
            res.put("entered", entered);
            res.put("supported", true);
            res.put("isInPictureInPicture", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && activity.isInPictureInPictureMode());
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
        res.put("screenSharePipActive", screenSharePipEnabled && !youtubeSessionActive);
        call.resolve(res);
    }

    @PluginMethod
    public void enterYouTubePictureInPicture(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || !isPipSupported() || youtubePlayerWebView == null || youtubePlayerContainer == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject res = new JSObject();
            res.put("entered", false);
            res.put("supported", isPipSupported());
            res.put("isInPictureInPicture", false);
            call.resolve(res);
            return;
        }
        activity.runOnUiThread(() -> {
            boolean entered = false;
            WebView webView = bridge != null ? bridge.getWebView() : null;
            try {
                if (youtubeFullscreenActive) {
                    applyYouTubeFullscreenLandscapeInternal(activity, false);
                }
                youtubePipActive = true;
                applyPipVisualMode(activity, webView, true);
                notifyPipChanged(true);
                entered = activity.enterPictureInPictureMode(buildYouTubePipParams());
                if (!entered && !activity.isInPictureInPictureMode()) {
                    youtubePipActive = false;
                    applyPipVisualMode(activity, webView, false);
                    notifyPipChanged(false);
                }
            } catch (Exception ignored) {
                entered = false;
                if (!activity.isInPictureInPictureMode()) {
                    youtubePipActive = false;
                    applyPipVisualMode(activity, webView, false);
                    notifyPipChanged(false);
                }
            }
            JSObject res = new JSObject();
            res.put("entered", entered);
            res.put("supported", true);
            res.put("isInPictureInPicture", activity.isInPictureInPictureMode());
            call.resolve(res);
        });
    }

    @PluginMethod
    public void setYouTubeSessionActive(PluginCall call) {
        Boolean activeVal = call.getBoolean("active", false);
        youtubeSessionActive = Boolean.TRUE.equals(activeVal);
        if (!youtubeSessionActive) {
            youtubePipActive = false;
        }
        Activity activity = getActivity();
        if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.runOnUiThread(() -> {
                try {
                    activity.setPictureInPictureParams(buildPipParams(screenSharePipEnabled && !youtubeSessionActive));
                } catch (Exception ignored) {
                }
            });
        }
        JSObject res = new JSObject();
        res.put("youtubeSessionActive", youtubeSessionActive);
        res.put("screenSharePipActive", screenSharePipEnabled && !youtubeSessionActive);
        call.resolve(res);
    }

    public static void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String type = intent.getType();
        if (!Intent.ACTION_SEND.equals(action) || type == null || !type.startsWith("text/")) {
            return;
        }
        String sharedText = intent.getStringExtra(Intent.EXTRA_TEXT);
        String sharedSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        if (sharedText == null || sharedText.trim().isEmpty()) {
            return;
        }
        String videoId = extractYouTubeVideoIdFromSharedText(sharedText);
        if (videoId == null) {
            return;
        }
        intent.removeExtra(Intent.EXTRA_TEXT);

        long seq = ++sharedYouTubeSeq;
        JSObject payload = new JSObject();
        payload.put("videoId", videoId);
        payload.put("videoUrl", "https://www.youtube.com/watch?v=" + videoId);
        payload.put("shareSeq", seq);
        if (sharedSubject != null && !sharedSubject.trim().isEmpty()) {
            String cleanTitle = sharedSubject.replace(" - YouTube", "").trim();
            if (cleanTitle.length() > 180) {
                cleanTitle = cleanTitle.substring(0, 180);
            }
            if (!cleanTitle.isEmpty()) {
                payload.put("title", cleanTitle);
            }
        }
        pendingSharedYouTubeVideo = payload;

        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance != null) {
            Activity activity = instance.getActivity();
            if (activity != null) {
                activity.runOnUiThread(() -> {
                    instance.dismissYouTubeDialogInternal("shared_video", false);
                    instance.notifyListeners("youtubeSharedVideo", payload, true);
                });
            }
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url", "https://www.youtube.com/");
        boolean opened = launchCustomTab(url);
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openYouTubeCustomTab(PluginCall call) {
        String url = call.getString("url", "https://www.youtube.com/");
        boolean opened = launchCustomTab(url);
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void openOfficialYouTubeApp(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("opened", false);
            call.resolve(res);
            return;
        }
        boolean opened = false;
        try {
            PackageManager pm = activity.getPackageManager();
            Intent ytIntent = pm.getLaunchIntentForPackage("com.google.android.youtube");
            if (ytIntent != null) {
                ytIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(ytIntent);
                opened = true;
            }
        } catch (Exception ignored) {
            opened = false;
        }
        JSObject res = new JSObject();
        res.put("opened", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void consumePendingSharedYouTubeVideo(PluginCall call) {
        JSObject pending = pendingSharedYouTubeVideo;
        pendingSharedYouTubeVideo = null;
        if (pending == null) {
            JSObject empty = new JSObject();
            empty.put("hasVideo", false);
            call.resolve(empty);
            return;
        }
        JSObject res = new JSObject();
        res.put("hasVideo", true);
        res.put("videoId", pending.getString("videoId"));
        res.put("videoUrl", pending.getString("videoUrl"));
        res.put("shareSeq", pending.optLong("shareSeq", 0L));
        if (pending.has("title")) {
            res.put("title", pending.getString("title"));
        }
        call.resolve(res);
    }

    private static Drawable createBackArrowDrawable(float density, int color) {
        final float sizePx = 24f * density;
        final float strokePx = 2.0f * density;
        return new Drawable() {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Path path = new Path();

            {
                paint.setColor(color);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(strokePx);
                paint.setStrokeCap(Paint.Cap.ROUND);
                paint.setStrokeJoin(Paint.Join.ROUND);
            }

            @Override
            public void draw(@NonNull Canvas canvas) {
                int w = getBounds().width();
                int h = getBounds().height();
                float sx = w / 24f;
                float sy = h / 24f;
                path.reset();
                // Mesmo traço do ícone ArrowLeft já usado no H
                path.moveTo(19f * sx, 12f * sy);
                path.lineTo(5f * sx, 12f * sy);
                path.moveTo(12f * sx, 19f * sy);
                path.lineTo(5f * sx, 12f * sy);
                path.lineTo(12f * sx, 5f * sy);
                canvas.drawPath(path, paint);
            }

            @Override
            public int getIntrinsicWidth() {
                return Math.round(sizePx);
            }

            @Override
            public int getIntrinsicHeight() {
                return Math.round(sizePx);
            }

            @Override
            public void setAlpha(int alpha) {
                paint.setAlpha(alpha);
            }

            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) {
                paint.setColorFilter(colorFilter);
            }

            @Override
            public int getOpacity() {
                return PixelFormat.TRANSLUCENT;
            }
        };
    }

    private static int resolveStatusBarFallbackPx(Activity activity) {
        int resId = activity.getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (resId > 0) {
            return activity.getResources().getDimensionPixelSize(resId);
        }
        return (int) (24 * activity.getResources().getDisplayMetrics().density);
    }

    private static boolean isYouTubeShortsUri(Uri uri) {
        if (uri == null) return false;
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        if (!host.endsWith("youtube.com") && !host.equals("youtu.be") && !host.equals("www.youtu.be")) {
            return false;
        }
        String path = uri.getPath() != null ? uri.getPath().toLowerCase(Locale.ROOT) : "";
        return "/shorts".equals(path) || path.startsWith("/shorts/");
    }

    private static void injectYouTubeShortsBlocker(WebView wv) {
        if (wv == null) return;
        String js = "(function(){"
            + "if(window.__heShortsBlocked){if(window.__heApplyShortsBlock)window.__heApplyShortsBlock();return;}"
            + "window.__heShortsBlocked=true;"
            + "var isShortsHref=function(h){if(!h)return false;try{var u=new URL(h,location.href);var p=(u.pathname||'').toLowerCase();return p==='/shorts'||p.indexOf('/shorts/')===0;}catch(e){return (''+h).toLowerCase().indexOf('/shorts')!==-1;}};"
            + "var styleId='he-block-shorts-style';"
            + "if(!document.getElementById(styleId)){"
            + "var st=document.createElement('style');st.id=styleId;"
            + "st.textContent='a[href^=\\"/shorts\\"],a[href*=\\"/shorts/\\"],ytm-reel-shelf-renderer,ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]{pointer-events:none!important;opacity:0.25!important;}ytm-reel-shelf-renderer,ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]{display:none!important;}';"
            + "if(document.head)document.head.appendChild(st);"
            + "}"
            + "var disableItems=function(){"
            + "var items=document.querySelectorAll('ytm-pivot-bar-item-renderer,ytd-guide-entry-renderer,ytd-mini-guide-entry-renderer,a,button');"
            + "for(var i=0;i<items.length;i++){"
            + "var el=items[i];var href=el.getAttribute&&el.getAttribute('href');"
            + "var txt=(el.textContent||'').trim().toLowerCase();"
            + "var lbl=(el.getAttribute&&el.getAttribute('aria-label')||'').toLowerCase();"
            + "if(isShortsHref(href)||txt==='shorts'||lbl==='shorts'||(el.tagName&&el.tagName.indexOf('PIVOT-BAR-ITEM')!==-1&&txt.indexOf('shorts')!==-1)){"
            + "el.style.pointerEvents='none';el.style.opacity='0.3';el.setAttribute('aria-disabled','true');el.setAttribute('data-he-shorts-disabled','true');"
            + "}}};"
            + "window.__heApplyShortsBlock=disableItems;"
            + "var blockEv=function(e){"
            + "var t=e.target;while(t&&t!==document){"
            + "if(t.getAttribute&&t.getAttribute('data-he-shorts-disabled')==='true'){e.preventDefault();e.stopPropagation();return false;}"
            + "var href=t.getAttribute&&t.getAttribute('href');"
            + "if(isShortsHref(href)){e.preventDefault();e.stopPropagation();return false;}"
            + "t=t.parentNode;}"
            + "};"
            + "document.addEventListener('click',blockEv,true);"
            + "document.addEventListener('pointerdown',blockEv,true);"
            + "document.addEventListener('touchstart',blockEv,true);"
            + "disableItems();"
            + "var pending=false;"
            + "var obs=new MutationObserver(function(){if(pending)return;pending=true;setTimeout(function(){pending=false;disableItems();},250);});"
            + "if(document.documentElement)obs.observe(document.documentElement,{childList:true,subtree:true});"
            + "})();";
        try {
            wv.evaluateJavascript(js, null);
        } catch (Exception ignored) {
        }
    }

    @PluginMethod
    public void openYouTubeBrowser(PluginCall call) {
        String startUrl = call.getString("url", "https://www.youtube.com/");
        Activity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("opened", false);
            call.resolve(res);
            return;
        }
        youtubeSessionActive = true;
        activity.runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    activity.setPictureInPictureParams(buildPipParams(false));
                }
                dismissYouTubeDialogInternal("reopen", false);
                youtubeVideoEmitted = false;

                Dialog dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar);
                Window window = dialog.getWindow();
                if (window != null) {
                    WindowCompat.setDecorFitsSystemWindows(window, false);
                    window.setStatusBarColor(Color.parseColor("#0F0F0F"));
                    window.setNavigationBarColor(Color.parseColor("#0F0F0F"));
                    WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
                    ctrl.setAppearanceLightStatusBars(false);
                }

                float density = activity.getResources().getDisplayMetrics().density;
                int padH = (int) (10 * density);
                int baseExtraTop = (int) (10 * density);
                int padBottom = (int) (6 * density);
                int btnSize = (int) (48 * density);
                int arrowSize = (int) (24 * density);
                int arrowPad = (btnSize - arrowSize) / 2;

                LinearLayout root = new LinearLayout(activity);
                root.setOrientation(LinearLayout.VERTICAL);
                root.setBackgroundColor(Color.parseColor("#0F0F0F"));

                // Cabeçalho na mesma cor oficial do YouTube dark mode (#0F0F0F), sem divisória
                LinearLayout topBar = new LinearLayout(activity);
                topBar.setOrientation(LinearLayout.HORIZONTAL);
                topBar.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
                topBar.setBackgroundColor(Color.parseColor("#0F0F0F"));
                int initialTopPad = resolveStatusBarFallbackPx(activity) + baseExtraTop;
                topBar.setPadding(padH, initialTopPad, padH, padBottom);

                // Botão de voltar: somente o símbolo da seta, fundo transparente e sem borda
                ImageButton backBtn = new ImageButton(activity);
                backBtn.setContentDescription("Voltar");
                backBtn.setScaleType(ImageView.ScaleType.FIT_CENTER);
                backBtn.setPadding(arrowPad, arrowPad, arrowPad, arrowPad);
                backBtn.setImageDrawable(createBackArrowDrawable(density, Color.parseColor("#5C94FF")));
                backBtn.setBackgroundColor(Color.TRANSPARENT);
                backBtn.setOnClickListener(v -> dismissYouTubeDialogInternal("user_back", true));
                topBar.addView(backBtn, new LinearLayout.LayoutParams(btnSize, btnSize));

                // Ajusta a seta para respeitar área segura / barra de status e recorte da tela
                ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
                    Insets bars = insets.getInsets(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout());
                    int topInset = bars.top > 0 ? bars.top : resolveStatusBarFallbackPx(activity);
                    topBar.setPadding(padH, topInset + baseExtraTop, padH, padBottom);
                    Insets nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
                    v.setPadding(bars.left, 0, bars.right, nav.bottom);
                    return insets;
                });

                WebView wv = new WebView(activity);
                wv.setVisibility(View.VISIBLE);
                wv.setBackgroundColor(Color.parseColor("#0F0F0F"));
                WebSettings ws = wv.getSettings();
                ws.setJavaScriptEnabled(true);
                ws.setDomStorageEnabled(true);
                ws.setDatabaseEnabled(true);
                ws.setCacheMode(WebSettings.LOAD_DEFAULT);
                ws.setMediaPlaybackRequiresUserGesture(true);
                ws.setUseWideViewPort(true);
                ws.setLoadWithOverviewMode(true);
                ws.setSupportMultipleWindows(false);
                // Mantém o User-Agent oficial do Android WebView (sem spoofing)
                CookieManager cm = CookieManager.getInstance();
                cm.setAcceptCookie(true);
                cm.setAcceptThirdPartyCookies(wv, true);
                cm.flush();

                wv.setWebChromeClient(new WebChromeClient());
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        Uri uri = request != null ? request.getUrl() : null;
                        if (uri == null || !request.isForMainFrame()) {
                            return false;
                        }
                        return handleYouTubeNavigationUrl(uri.toString(), view.getTitle());
                    }

                    @Override
                    public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                        super.doUpdateVisitedHistory(view, url, isReload);
                        if (url != null) {
                            try {
                                if (isYouTubeShortsUri(Uri.parse(url))) {
                                    view.loadUrl("https://www.youtube.com/");
                                    return;
                                }
                            } catch (Exception ignored) {
                            }
                            injectYouTubeShortsBlocker(view);
                            checkYouTubeVideoSelectedUrl(url, view.getTitle());
                        }
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        CookieManager.getInstance().flush();
                        injectYouTubeShortsBlocker(view);
                        if (url != null) {
                            checkYouTubeVideoSelectedUrl(url, view.getTitle());
                        }
                    }
                });

                root.addView(topBar, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ));
                root.addView(wv, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    0,
                    1f
                ));

                dialog.setContentView(root);
                dialog.setOnCancelListener(d -> dismissYouTubeDialogInternal("user_back", true));
                dialog.setOnDismissListener(d -> destroyYouTubeWebView());

                youtubeDialog = dialog;
                youtubeWebView = wv;
                dialog.show();
                if (window != null) {
                    window.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
                }
                ViewCompat.requestApplyInsets(root);
                String safeStartUrl = (startUrl != null && !startUrl.isEmpty()) ? startUrl : "https://www.youtube.com/";
                try {
                    if (isYouTubeShortsUri(Uri.parse(safeStartUrl))) {
                        safeStartUrl = "https://www.youtube.com/";
                    }
                } catch (Exception ignored) {
                    safeStartUrl = "https://www.youtube.com/";
                }
                wv.loadUrl(safeStartUrl);

                JSObject res = new JSObject();
                res.put("opened", true);
                call.resolve(res);
            } catch (Exception e) {
                dismissYouTubeDialogInternal("error", false);
                JSObject res = new JSObject();
                res.put("opened", false);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void closeYouTubeBrowser(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> dismissYouTubeDialogInternal("programmatic", false));
        }
        JSObject res = new JSObject();
        res.put("closed", true);
        call.resolve(res);
    }

    private boolean checkYouTubeVideoSelectedUrl(String rawUrl, String pageTitle) {
        if (rawUrl == null || rawUrl.isEmpty() || youtubeVideoEmitted) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String videoId = extractYouTubeVideoIdNative(uri);
            if (videoId != null && !youtubeVideoEmitted) {
                youtubeVideoEmitted = true;
                JSObject payload = new JSObject();
                payload.put("videoId", videoId);
                payload.put("videoUrl", "https://www.youtube.com/watch?v=" + videoId);
                if (pageTitle != null && !pageTitle.trim().isEmpty()) {
                    payload.put("title", pageTitle.replace(" - YouTube", "").trim());
                }
                notifyListeners("youtubeVideoSelected", payload, true);
                dismissYouTubeDialogInternal("video_selected", false);
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private boolean handleYouTubeNavigationUrl(String rawUrl, String pageTitle) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
            String path = uri.getPath() != null ? uri.getPath() : "";

            // Política OAuth do Google: abrir login em Chrome Custom Tabs integrado à tarefa do H (sem spoofing)
            if ("accounts.google.com".equals(host)
                    || "accounts.youtube.com".equals(host)
                    || "oauth2.googleapis.com".equals(host)
                    || "myaccount.google.com".equals(host)
                    || (host.endsWith(".youtube.com") && path.startsWith("/signin"))) {
                launchCustomTab(rawUrl);
                JSObject authPayload = new JSObject();
                authPayload.put("url", rawUrl);
                authPayload.put("mode", "custom_tab");
                notifyListeners("youtubeAuthExternal", authPayload, true);
                return true;
            }

            if (isYouTubeShortsUri(uri)) {
                return true;
            }

            if (checkYouTubeVideoSelectedUrl(rawUrl, pageTitle)) {
                return true;
            }

            if (!host.endsWith("youtube.com")
                    && !host.equals("youtu.be")
                    && !host.endsWith("googlevideo.com")
                    && !host.endsWith("ytimg.com")
                    && !host.endsWith("ggpht.com")
                    && !host.endsWith("gstatic.com")
                    && !host.endsWith("googleapis.com")
                    && (rawUrl.startsWith("http://") || rawUrl.startsWith("https://"))) {
                launchCustomTab(rawUrl);
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private static String stripSharedTokenPunctuation(String token) {
        if (token == null || token.isEmpty()) return "";
        int start = 0;
        int end = token.length();
        while (start < end) {
            char c = token.charAt(start);
            if (c == '(' || c == '"' || c == 39 || c == '<' || c == '[') {
                start++;
            } else {
                break;
            }
        }
        while (end > start) {
            char c = token.charAt(end - 1);
            if (c == '.' || c == ',' || c == ';' || c == ':' || c == '!' || c == '?'
                    || c == ')' || c == '>' || c == '"' || c == 39 || c == ']') {
                end--;
            } else {
                break;
            }
        }
        return token.substring(start, end);
    }

    private static String extractYouTubeVideoIdFromSharedText(String sharedText) {
        if (sharedText == null) return null;
        String trimmed = sharedText.trim();
        if (trimmed.isEmpty()) return null;
        if (YT_VIDEO_ID_PATTERN.matcher(trimmed).matches()) {
            return trimmed;
        }
        String[] tokens = trimmed.split("\\\\s+");
        for (String token : tokens) {
            String clean = stripSharedTokenPunctuation(token);
            if (clean.isEmpty()) continue;
            if (YT_VIDEO_ID_PATTERN.matcher(clean).matches()) {
                return clean;
            }
            if (clean.startsWith("http://") || clean.startsWith("https://")) {
                try {
                    String id = extractYouTubeVideoIdNative(Uri.parse(clean));
                    if (id != null) {
                        return id;
                    }
                } catch (Exception ignored) {
                }
            }
        }
        return null;
    }

    private static String extractYouTubeVideoIdNative(Uri uri) {
        if (uri == null || isYouTubeShortsUri(uri)) {
            return null;
        }
        String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
        String path = uri.getPath() != null ? uri.getPath() : "";
        if ("youtu.be".equals(host) || "www.youtu.be".equals(host)) {
            String[] parts = path.split("/");
            for (String p : parts) {
                if (!p.isEmpty() && YT_VIDEO_ID_PATTERN.matcher(p).matches()) {
                    return p;
                }
            }
            return null;
        }
        if (host.endsWith("youtube.com")) {
            String v = uri.getQueryParameter("v");
            if (v != null && YT_VIDEO_ID_PATTERN.matcher(v).matches()) {
                return v;
            }
            String[] parts = path.split("/");
            for (int i = 0; i < parts.length - 1; i++) {
                if ("embed".equals(parts[i]) || "live".equals(parts[i]) || "v".equals(parts[i])) {
                    String candidate = parts[i + 1];
                    if (YT_VIDEO_ID_PATTERN.matcher(candidate).matches()) {
                        return candidate;
                    }
                }
            }
        }
        return null;
    }

    private boolean launchCustomTab(String rawUrl) {
        Activity activity = getActivity();
        if (activity == null || rawUrl == null || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) {
            return false;
        }
        try {
            CustomTabColorSchemeParams darkParams = new CustomTabColorSchemeParams.Builder()
                .setToolbarColor(Color.parseColor("#11141B"))
                .setNavigationBarColor(Color.parseColor("#0A0C10"))
                .build();
            CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
                .setDefaultColorSchemeParams(darkParams)
                .setShowTitle(true)
                .setUrlBarHidingEnabled(false)
                .build();
            // Mantém a aba integrada dentro da mesma tarefa do aplicativo H
            customTabsIntent.launchUrl(activity, Uri.parse(rawUrl));
            return true;
        } catch (Exception ignored) {
            return launchExternalBrowser(rawUrl);
        }
    }

    private boolean launchExternalBrowser(String rawUrl) {
        Activity activity = getActivity();
        if (activity == null || rawUrl == null || (!rawUrl.startsWith("https://") && !rawUrl.startsWith("http://"))) {
            return false;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(rawUrl));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void dismissYouTubeDialogInternal(String reason, boolean emitClosed) {
        Dialog d = youtubeDialog;
        youtubeDialog = null;
        if (d != null && d.isShowing()) {
            try {
                d.dismiss();
            } catch (Exception ignored) {
            }
        }
        destroyYouTubeWebView();
        if (emitClosed) {
            JSObject payload = new JSObject();
            payload.put("reason", reason);
            notifyListeners("youtubeBrowserClosed", payload, true);
        }
    }

    private void destroyYouTubeWebView() {
        WebView wv = youtubeWebView;
        youtubeWebView = null;
        if (wv != null) {
            try {
                CookieManager.getInstance().flush();
            } catch (Exception ignored) {
            }
            try {
                wv.stopLoading();
                wv.loadUrl("about:blank");
                if (wv.getParent() instanceof ViewGroup) {
                    ((ViewGroup) wv.getParent()).removeView(wv);
                }
                wv.removeAllViews();
                wv.destroy();
            } catch (Exception ignored) {
            }
        }
    }

    private void applyYouTubeFullscreenLandscapeInternal(Activity activity, boolean active) {
        if (activity == null) return;
        youtubeFullscreenActive = active;
        Window window = activity.getWindow();
        if (active) {
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            if (window != null) {
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
                ctrl.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                ctrl.hide(WindowInsetsCompat.Type.systemBars());
            }
        } else {
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            if (window != null) {
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
                ctrl.show(WindowInsetsCompat.Type.systemBars());
            }
        }
    }

    @PluginMethod
    public void setYouTubeFullscreenLandscape(PluginCall call) {
        final boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        Activity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("active", false);
            call.resolve(res);
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                applyYouTubeFullscreenLandscapeInternal(activity, active);
                JSObject res = new JSObject();
                res.put("active", active);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("active", false);
                call.resolve(res);
            }
        });
    }

    public static String resolveYouTubeEmbedAppHost(String packageName) {
        String candidate = packageName != null ? packageName.trim().toLowerCase(Locale.ROOT) : "";
        if (candidate.isEmpty()
                || !candidate.contains(".")
                || !VALID_APP_HOST_REGEX.matcher(candidate).matches()
                || candidate.contains("youtube")
                || candidate.contains("youtu.be")
                || "localhost".equals(candidate)
                || candidate.endsWith(".localhost")
                || "br.familia.e".equals(candidate)) {
            return DEFAULT_YOUTUBE_APP_HOST;
        }
        return candidate;
    }

    public static String buildYouTubePlayerOrigin(String packageName) {
        return "https://" + resolveYouTubeEmbedAppHost(packageName);
    }

    public static String buildYouTubePlayerReferer(String packageName) {
        return buildYouTubePlayerOrigin(packageName) + "/";
    }

    public static String buildYouTubePlayerPageUrl(String packageName) {
        return buildYouTubePlayerOrigin(packageName) + YOUTUBE_PLAYER_PAGE_PATH;
    }

    private static String truncateDiag(String value, int maxLen) {
        if (value == null) return "";
        String cleaned = value.replace((char) 10, ' ').replace((char) 13, ' ').trim();
        if (cleaned.length() <= maxLen) return cleaned;
        return cleaned.substring(0, Math.max(0, maxLen - 3)) + "...";
    }

    private static String sanitizeUriForDiag(Uri uri) {
        if (uri == null) return "null";
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        String path = uri.getPath() != null ? uri.getPath() : "";
        String raw = scheme.isEmpty() ? (host + path) : (scheme + "://" + host + path);
        return truncateDiag(raw, 180);
    }

    private static String sanitizeRawUrlForDiag(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return "unknown";
        try {
            return sanitizeUriForDiag(Uri.parse(rawUrl));
        } catch (Exception ignored) {
            return "unparseable";
        }
    }

    private static void appendRing(Deque<String> ring, String item, int maxItems) {
        if (item == null || item.isEmpty()) return;
        while (ring.size() >= maxItems) {
            ring.pollFirst();
        }
        ring.addLast(item);
    }

    private void resetYouTubeDiagnostics() {
        synchronized (ytDiagLock) {
            lastVerifiedYouTubeReferer = null;
            lastVerifiedYouTubeRefererStatus = "not_observed";
            lastVerifiedYouTubeHost = null;
            lastVerifiedYouTubePath = null;
            lastEmbedReferer = null;
            lastEmbedRefererStatus = "not_observed";
            lastPlayerUserAgent = null;
            lastPlayerPageDiag = null;
            lastIframeErrorCode = null;
            ytRefererEvents.clear();
            ytHttpErrors.clear();
            ytWebErrors.clear();
            ytConsoleMessages.clear();
        }
    }

    private void recordYouTubeRefererObservation(Uri uri, Map<String, String> reqHeaders) {
        if (uri == null) return;
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
        if (!host.endsWith("youtube.com") && !host.endsWith("youtube-nocookie.com")) {
            return;
        }
        String path = uri.getPath() != null ? uri.getPath() : "/";
        String refererRaw = null;
        boolean headerPresent = false;
        if (reqHeaders != null) {
            for (Map.Entry<String, String> entry : reqHeaders.entrySet()) {
                if (entry.getKey() != null && "referer".equalsIgnoreCase(entry.getKey())) {
                    headerPresent = true;
                    refererRaw = entry.getValue();
                    break;
                }
            }
        }
        String status;
        String recordedValue;
        if (!headerPresent || refererRaw == null) {
            status = "missing";
            recordedValue = "<MISSING>";
        } else if (refererRaw.trim().isEmpty()) {
            status = "empty";
            recordedValue = "<EMPTY>";
        } else {
            status = "present";
            recordedValue = truncateDiag(refererRaw, 180);
        }
        boolean isEmbedPath = path.startsWith("/embed/");
        String line = truncateDiag(host + path + " -> [" + status + "] " + recordedValue, 220);
        synchronized (ytDiagLock) {
            lastVerifiedYouTubeReferer = recordedValue;
            lastVerifiedYouTubeRefererStatus = status;
            lastVerifiedYouTubeHost = host;
            lastVerifiedYouTubePath = truncateDiag(path, 120);
            if (isEmbedPath) {
                lastEmbedReferer = recordedValue;
                lastEmbedRefererStatus = status;
            }
            appendRing(ytRefererEvents, line, MAX_DIAG_REFERER_ITEMS);
        }
        if (isEmbedPath) {
            Log.i(TAG_YT_DIAG, "embed_request " + line);
        }
    }

    private static String urlEncodeUtf8(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8");
        } catch (UnsupportedEncodingException ignored) {
            return value;
        }
    }

    public static String buildYouTubeOfficialEmbedUrl(String videoId, String packageName) {
        String safeId = videoId != null ? videoId.trim() : "";
        if (!YT_VIDEO_ID_PATTERN.matcher(safeId).matches()) {
            safeId = "";
        }
        String encodedOrigin = urlEncodeUtf8(buildYouTubePlayerOrigin(packageName));
        String encodedReferrer = urlEncodeUtf8(buildYouTubePlayerReferer(packageName));
        return "https://www.youtube.com/embed/" + safeId
            + "?enablejsapi=1&autoplay=0&controls=1&playsinline=1&rel=0&modestbranding=1&fs=0"
            + "&origin=" + encodedOrigin
            + "&widget_referrer=" + encodedReferrer;
    }

    public static boolean isAllowedYouTubePlayerNavigation(
            String scheme,
            String host,
            String path,
            boolean isForMainFrame,
            String packageName) {
        String normalizedScheme = scheme != null ? scheme.trim().toLowerCase(Locale.ROOT) : "";
        String normalizedHost = host != null ? host.trim().toLowerCase(Locale.ROOT) : "";
        String normalizedPath = path != null ? path : "";
        if (!"https".equals(normalizedScheme)) {
            return false;
        }
        if (isForMainFrame) {
            return normalizedHost.equals(resolveYouTubeEmbedAppHost(packageName))
                && (normalizedPath.isEmpty()
                    || "/".equals(normalizedPath)
                    || YOUTUBE_PLAYER_PAGE_PATH.equals(normalizedPath));
        }
        return ALLOWED_EMBED_SUBFRAME_HOSTS.contains(normalizedHost);
    }

    private static void appendHtmlLine(StringBuilder sb, String line) {
        sb.append(line).append((char) 10);
    }

    public static String buildYouTubeOfficialIframeHtml(
            String videoId,
            String preferredQuality,
            String packageName,
            String bridgeName) {
        String safeVideoId = videoId != null ? videoId.trim() : "";
        if (!YT_VIDEO_ID_PATTERN.matcher(safeVideoId).matches()) {
            safeVideoId = "";
        }
        String safeQuality = preferredQuality != null
            ? SAFE_PARAM_REGEX.matcher(preferredQuality.trim()).replaceAll("")
            : "";
        if (safeQuality.isEmpty()) {
            safeQuality = "hd1080";
        }
        String safeBridge = bridgeName != null
            ? SAFE_PARAM_REGEX.matcher(bridgeName.trim()).replaceAll("")
            : "";
        if (safeBridge.isEmpty()) {
            safeBridge = YOUTUBE_JS_BRIDGE_NAME;
        }
        String embedOrigin = buildYouTubePlayerOrigin(packageName)
            .replace(String.valueOf((char) 92), "")
            .replace(String.valueOf((char) 39), "");
        String embedReferrer = buildYouTubePlayerReferer(packageName)
            .replace(String.valueOf((char) 92), "")
            .replace(String.valueOf((char) 39), "");

        StringBuilder sb = new StringBuilder(4096);
        appendHtmlLine(sb, "<!DOCTYPE html>");
        appendHtmlLine(sb, "<html lang=\\"pt-BR\\">");
        appendHtmlLine(sb, "<head>");
        appendHtmlLine(sb, "  <meta charset=\\"utf-8\\" />");
        appendHtmlLine(sb, "  <meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\\" />");
        appendHtmlLine(sb, "  <meta name=\\"referrer\\" content=\\"" + REFERRER_POLICY_VALUE + "\\" />");
        appendHtmlLine(sb, "  <style>");
        appendHtmlLine(sb, "    html, body, #player-slot, #player-slot iframe { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; border: 0; display: block; }");
        appendHtmlLine(sb, "  </style>");
        appendHtmlLine(sb, "</head>");
        appendHtmlLine(sb, "<body>");
        appendHtmlLine(sb, "  <div id=\\"player-slot\\" data-youtube-pip-disabled=\\"true\\"></div>");
        appendHtmlLine(sb, "  <script>");
        appendHtmlLine(sb, "    (function() {");
        appendHtmlLine(sb, "      var player = null;");
        appendHtmlLine(sb, "      var suppressUntilMs = 0;");
        appendHtmlLine(sb, "      var progressTimer = null;");
        appendHtmlLine(sb, "      var videoId = '" + safeVideoId + "';");
        appendHtmlLine(sb, "      var preferredQuality = '" + safeQuality + "';");
        appendHtmlLine(sb, "      var embedOrigin = '" + embedOrigin + "';");
        appendHtmlLine(sb, "      var embedReferrer = '" + embedReferrer + "';");
        appendHtmlLine(sb, "      function emit(payload) {");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          if (window." + safeBridge + " && window." + safeBridge + ".onEvent) {");
        appendHtmlLine(sb, "            window." + safeBridge + ".onEvent(JSON.stringify(payload));");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      }");
        appendHtmlLine(sb, "      function collectDiag(phase) {");
        appendHtmlLine(sb, "        var iframeEl = null;");
        appendHtmlLine(sb, "        try { iframeEl = (player && player.getIframe) ? player.getIframe() : document.querySelector('#player-slot iframe'); } catch (e) {}");
        appendHtmlLine(sb, "        var srcInfo = 'none';");
        appendHtmlLine(sb, "        var refPol = '';");
        appendHtmlLine(sb, "        var allowAttr = '';");
        appendHtmlLine(sb, "        if (iframeEl) {");
        appendHtmlLine(sb, "          try {");
        appendHtmlLine(sb, "            var s = iframeEl.getAttribute('src') || '';");
        appendHtmlLine(sb, "            var u = new URL(s);");
        appendHtmlLine(sb, "            var qp = u.searchParams;");
        appendHtmlLine(sb, "            srcInfo = u.host + u.pathname + ' origin=' + (qp.get('origin') || '<none>') + ' widget_ref=' + (qp.get('widget_referrer') || '<none>') + ' forigin=' + (qp.get('forigin') ? 'yes' : 'no') + ' aoriginsup=' + (qp.get('aoriginsup') || '<none>') + ' aorigins=' + (qp.get('aorigins') || '<none>') + ' fs=' + (qp.get('fs') || '<none>');");
        appendHtmlLine(sb, "          } catch (e) { srcInfo = 'parse_error'; }");
        appendHtmlLine(sb, "          try { refPol = iframeEl.getAttribute('referrerpolicy') || iframeEl.referrerPolicy || ''; } catch (e) {}");
        appendHtmlLine(sb, "          try { allowAttr = iframeEl.getAttribute('allow') || ''; } catch (e) {}");
        appendHtmlLine(sb, "        }");
        appendHtmlLine(sb, "        var ancSup = false;");
        appendHtmlLine(sb, "        try { ancSup = typeof window.location.ancestorOrigins !== 'undefined'; } catch (e) {}");
        appendHtmlLine(sb, "        var summary = 'phase=' + phase + ' href=' + (window.location.href || '<empty>') + ' origin=' + (window.location.origin || '<empty>') + ' baseURI=' + (document.baseURI || '<empty>') + ' docRef=' + (document.referrer || '<EMPTY>') + ' ancSup=' + ancSup + ' iframe=[' + srcInfo + '] refPolicy=' + (refPol || '<none>') + ' allow=' + (allowAttr || '<none>');");
        appendHtmlLine(sb, "        emit({ event: 'diag', message: summary });");
        appendHtmlLine(sb, "      }");
        appendHtmlLine(sb, "      function hardenIframe(target) {");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          var el = (target && target.getIframe) ? target.getIframe() : document.querySelector('#player-slot iframe');");
        appendHtmlLine(sb, "          if (el) {");
        appendHtmlLine(sb, "            el.setAttribute('referrerpolicy', '" + REFERRER_POLICY_VALUE + "');");
        appendHtmlLine(sb, "            el.referrerPolicy = '" + REFERRER_POLICY_VALUE + "';");
        appendHtmlLine(sb, "            el.setAttribute('data-youtube-pip-disabled', 'true');");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      }");
        appendHtmlLine(sb, "      window.__heYtCleanup = function() {");
        appendHtmlLine(sb, "        try { if (progressTimer) { clearInterval(progressTimer); progressTimer = null; } } catch (e) {}");
        appendHtmlLine(sb, "        try { if (player && typeof player.destroy === 'function') player.destroy(); } catch (e) {}");
        appendHtmlLine(sb, "        try { var slot = document.getElementById('player-slot'); if (slot) slot.innerHTML = ''; } catch (e) {}");
        appendHtmlLine(sb, "        player = null;");
        appendHtmlLine(sb, "      };");
        appendHtmlLine(sb, "      window.__heYtApplyCommand = function(kind, posSec, suppressMs, driftThreshold) {");
        appendHtmlLine(sb, "        if (!player || kind === 'none') return;");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          var playerState = typeof player.getPlayerState === 'function' ? player.getPlayerState() : undefined;");
        appendHtmlLine(sb, "          if (kind === 'stop') {");
        appendHtmlLine(sb, "            suppressUntilMs = Date.now() + (suppressMs || 900);");
        appendHtmlLine(sb, "            if (playerState !== 2 && playerState !== 0) { player.pauseVideo(); }");
        appendHtmlLine(sb, "            return;");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "          var localPos = Number(player.getCurrentTime ? player.getCurrentTime() : 0) || 0;");
        appendHtmlLine(sb, "          var drifted = Math.abs(localPos - posSec) > (driftThreshold || 1.5);");
        appendHtmlLine(sb, "          if (kind === 'seek') {");
        appendHtmlLine(sb, "            if (drifted) { suppressUntilMs = Date.now() + (suppressMs || 1200); player.seekTo(Math.max(0, posSec), true); }");
        appendHtmlLine(sb, "            return;");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "          if (drifted) { suppressUntilMs = Date.now() + (suppressMs || 900); player.seekTo(Math.max(0, posSec), true); }");
        appendHtmlLine(sb, "          if (kind === 'play') {");
        appendHtmlLine(sb, "            if (playerState !== 1) {");
        appendHtmlLine(sb, "              suppressUntilMs = Date.now() + (suppressMs || 900);");
        appendHtmlLine(sb, "              try { player.setPlaybackQuality(preferredQuality); } catch (e) {}");
        appendHtmlLine(sb, "              player.playVideo();");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          } else if (kind === 'pause') {");
        appendHtmlLine(sb, "            if (playerState !== 2) {");
        appendHtmlLine(sb, "              suppressUntilMs = Date.now() + (suppressMs || 900);");
        appendHtmlLine(sb, "              player.pauseVideo();");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      };");
        appendHtmlLine(sb, "      window.onYouTubeIframeAPIReady = function() {");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          var slot = document.getElementById('player-slot');");
        appendHtmlLine(sb, "          if (!slot) { emit({ event: 'error', code: -99, message: 'Contêiner do player oficial ausente.' }); return; }");
        appendHtmlLine(sb, "          slot.innerHTML = '';");
        appendHtmlLine(sb, "          player = new YT.Player('player-slot', {");
        appendHtmlLine(sb, "            width: '100%',");
        appendHtmlLine(sb, "            height: '100%',");
        appendHtmlLine(sb, "            videoId: videoId,");
        appendHtmlLine(sb, "            playerVars: {");
        appendHtmlLine(sb, "              enablejsapi: 1,");
        appendHtmlLine(sb, "              autoplay: 0,");
        appendHtmlLine(sb, "              controls: 1,");
        appendHtmlLine(sb, "              playsinline: 1,");
        appendHtmlLine(sb, "              rel: 0,");
        appendHtmlLine(sb, "              modestbranding: 1,");
        appendHtmlLine(sb, "              fs: 0,");
        appendHtmlLine(sb, "              origin: embedOrigin,");
        appendHtmlLine(sb, "              widget_referrer: embedReferrer");
        appendHtmlLine(sb, "            },");
        appendHtmlLine(sb, "            events: {");
        appendHtmlLine(sb, "              onReady: function(ev) {");
        appendHtmlLine(sb, "                hardenIframe(ev.target);");
        appendHtmlLine(sb, "                collectDiag('onReady');");
        appendHtmlLine(sb, "                try { ev.target.setPlaybackQuality(preferredQuality); } catch (e) {}");
        appendHtmlLine(sb, "                var q = '';");
        appendHtmlLine(sb, "                try { q = ev.target.getPlaybackQuality() || preferredQuality; } catch (e) { q = preferredQuality; }");
        appendHtmlLine(sb, "                var dur = 0; try { dur = Number(ev.target.getDuration() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                emit({ event: 'ready', quality: q, durationSec: isFinite(dur) && dur > 0 ? dur : 0 });");
        appendHtmlLine(sb, "                if (progressTimer) clearInterval(progressTimer);");
        appendHtmlLine(sb, "                progressTimer = setInterval(function() {");
        appendHtmlLine(sb, "                  if (!player || !player.getCurrentTime) return;");
        appendHtmlLine(sb, "                  try {");
        appendHtmlLine(sb, "                    var t = Number(player.getCurrentTime() || 0);");
        appendHtmlLine(sb, "                    var d = 0; try { d = Number(player.getDuration() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                    if (isFinite(t)) emit({ event: 'progress', positionSec: t, durationSec: isFinite(d) && d > 0 ? d : 0 });");
        appendHtmlLine(sb, "                  } catch (e) {}");
        appendHtmlLine(sb, "                }, 500);");
        appendHtmlLine(sb, "              },");
        appendHtmlLine(sb, "              onStateChange: function(ev) {");
        appendHtmlLine(sb, "                try { var q = ev.target.getPlaybackQuality && ev.target.getPlaybackQuality(); if (q) emit({ event: 'quality', quality: q }); } catch (e) {}");
        appendHtmlLine(sb, "                if (Date.now() < suppressUntilMs) return;");
        appendHtmlLine(sb, "                var pos = 0; try { pos = Number(ev.target.getCurrentTime() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                var dur = 0; try { dur = Number(ev.target.getDuration() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                if (ev.data === 1) { emit({ event: 'play', positionSec: pos, durationSec: isFinite(dur) && dur > 0 ? dur : 0 }); }");
        appendHtmlLine(sb, "                else if (ev.data === 2) { emit({ event: 'pause', positionSec: pos, durationSec: isFinite(dur) && dur > 0 ? dur : 0 }); }");
        appendHtmlLine(sb, "              },");
        appendHtmlLine(sb, "              onPlaybackQualityChange: function(ev) { if (ev && ev.data) emit({ event: 'quality', quality: ev.data }); },");
        appendHtmlLine(sb, "              onError: function(ev) {");
        appendHtmlLine(sb, "                collectDiag('onError_' + (ev && typeof ev.data === 'number' ? ev.data : 'unknown'));");
        appendHtmlLine(sb, "                emit({ event: 'error', code: ev && typeof ev.data === 'number' ? ev.data : -1 });");
        appendHtmlLine(sb, "              }");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          });");
        appendHtmlLine(sb, "          hardenIframe(player);");
        appendHtmlLine(sb, "          collectDiag('created');");
        appendHtmlLine(sb, "        } catch (err) {");
        appendHtmlLine(sb, "          console.error('YT init error:', err && err.message ? err.message : err);");
        appendHtmlLine(sb, "          emit({ event: 'error', code: -99, message: 'Falha ao inicializar player oficial do YouTube.' });");
        appendHtmlLine(sb, "        }");
        appendHtmlLine(sb, "      };");
        appendHtmlLine(sb, "      var tag = document.createElement('script');");
        appendHtmlLine(sb, "      tag.src = 'https://www.youtube.com/iframe_api';");
        appendHtmlLine(sb, "      tag.async = true;");
        appendHtmlLine(sb, "      tag.onerror = function() { console.error('iframe_api load failed'); emit({ event: 'error', code: -99, message: 'Falha ao baixar a API oficial do YouTube.' }); };");
        appendHtmlLine(sb, "      document.head.appendChild(tag);");
        appendHtmlLine(sb, "    })();");
        appendHtmlLine(sb, "  </script>");
        appendHtmlLine(sb, "</body>");
        appendHtmlLine(sb, "</html>");
        return sb.toString();
    }

    @PluginMethod
    public void mountYouTubePlayer(PluginCall call) {
        String rawVideoId = call.getString("videoId", "");
        String safeVideoId = rawVideoId != null ? rawVideoId.trim() : "";
        if (!YT_VIDEO_ID_PATTERN.matcher(safeVideoId).matches()) {
            call.reject("ID de vídeo do YouTube inválido.");
            return;
        }
        String preferredQuality = call.getString("preferredQuality", "hd1080");
        double left = call.getDouble("left", 0.0d);
        double top = call.getDouble("top", 0.0d);
        double width = call.getDouble("width", 0.0d);
        double height = call.getDouble("height", 0.0d);
        double viewportWidth = call.getDouble("viewportWidth", 0.0d);
        double viewportHeight = call.getDouble("viewportHeight", 0.0d);
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));
        double cornerRadiusDp = call.getDouble("cornerRadiusDp", 0.0d);

        Activity activity = getActivity();
        WebView capWebView = bridge != null ? bridge.getWebView() : null;
        if (activity == null || capWebView == null) {
            call.reject("Activity ou WebView principal indisponível.");
            return;
        }

        youtubeSessionActive = true;
        final String packageName = activity.getPackageName();
        final String origin = buildYouTubePlayerOrigin(packageName);
        final String referer = buildYouTubePlayerReferer(packageName);
        final String playerPageUrl = buildYouTubePlayerPageUrl(packageName);
        final String htmlContent = buildYouTubeOfficialIframeHtml(
            safeVideoId,
            preferredQuality,
            packageName,
            YOUTUBE_JS_BRIDGE_NAME
        );

        activity.runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    activity.setPictureInPictureParams(buildPipParams(false));
                }
                destroyYouTubePlayerInternal();
                resetYouTubeDiagnostics();
                final long instanceSeq = ++activePlayerInstanceSeq;

                FrameLayout contentFrame = activity.findViewById(android.R.id.content);
                if (contentFrame == null) {
                    call.reject("Contêiner nativo indisponível.");
                    return;
                }

                FrameLayout container = new FrameLayout(activity);
                container.setBackgroundColor(Color.BLACK);
                applyCornerOutline(container, activity, cornerRadiusDp);

                WebView wv = new WebView(activity);
                wv.setBackgroundColor(Color.BLACK);
                CookieManager cm = CookieManager.getInstance();
                cm.setAcceptCookie(true);
                cm.setAcceptThirdPartyCookies(wv, true);
                cm.flush();

                WebSettings ws = wv.getSettings();
                ws.setJavaScriptEnabled(true);
                ws.setDomStorageEnabled(true);
                ws.setMediaPlaybackRequiresUserGesture(false);
                ws.setAllowFileAccess(false);
                ws.setAllowContentAccess(false);
                ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                ws.setSupportMultipleWindows(false);
                ws.setLoadWithOverviewMode(true);
                ws.setUseWideViewPort(true);
                // Mantém o User-Agent oficial do Android WebView (sem spoofing) e registra para diagnóstico
                String effectiveUserAgent = ws.getUserAgentString();
                synchronized (ytDiagLock) {
                    lastPlayerUserAgent = truncateDiag(effectiveUserAgent, 260);
                }

                wv.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onShowCustomView(View view, CustomViewCallback callback) {
                        // Mantém PiP e tela cheia nativos bloqueados durante a sessão YouTube
                        if (callback != null) {
                            callback.onCustomViewHidden();
                        }
                    }

                    @Override
                    public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                        if (consoleMessage != null && viewIsActive(wv, instanceSeq)) {
                            String level = consoleMessage.messageLevel() != null
                                ? consoleMessage.messageLevel().name()
                                : "LOG";
                            String src = sanitizeRawUrlForDiag(consoleMessage.sourceId());
                            String msg = truncateDiag(consoleMessage.message(), 220);
                            String line = "[" + level + "] " + src + ":" + consoleMessage.lineNumber() + " " + msg;
                            synchronized (ytDiagLock) {
                                appendRing(ytConsoleMessages, truncateDiag(line, 260), MAX_DIAG_CONSOLE_ITEMS);
                            }
                            if ("ERROR".equals(level) || "WARNING".equals(level)) {
                                Log.w(TAG_YT_DIAG, "console " + line);
                            }
                        }
                        return super.onConsoleMessage(consoleMessage);
                    }
                });

                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                        Uri uri = request != null ? request.getUrl() : null;
                        if (uri != null && activePlayerInstanceSeq == instanceSeq) {
                            recordYouTubeRefererObservation(uri, request.getRequestHeaders());
                        }
                        // Carregamento oficial via loadDataWithBaseURL; nunca intercepta sinteticamente
                        return null;
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        Uri uri = request != null ? request.getUrl() : null;
                        if (uri == null) return true;
                        boolean allowed = isAllowedYouTubePlayerNavigation(
                            uri.getScheme(),
                            uri.getHost(),
                            uri.getPath(),
                            request.isForMainFrame(),
                            packageName
                        );
                        return !allowed;
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        CookieManager.getInstance().flush();
                    }

                    @Override
                    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
                        super.onReceivedHttpError(view, request, errorResponse);
                        if (view != youtubePlayerWebView || activePlayerInstanceSeq != instanceSeq || request == null) {
                            return;
                        }
                        int statusCode = errorResponse != null ? errorResponse.getStatusCode() : -1;
                        String method = request.getMethod() != null ? request.getMethod() : "GET";
                        String scope = request.isForMainFrame() ? "main" : "sub";
                        String target = sanitizeUriForDiag(request.getUrl());
                        String entry = truncateDiag(statusCode + " " + method + " [" + scope + "] " + target, 240);
                        synchronized (ytDiagLock) {
                            appendRing(ytHttpErrors, entry, MAX_DIAG_HTTP_ERROR_ITEMS);
                        }
                        Log.w(TAG_YT_DIAG, "http_error " + entry);
                    }

                    @Override
                    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                        if (view != youtubePlayerWebView || activePlayerInstanceSeq != instanceSeq) return;
                        int errCode = error != null ? error.getErrorCode() : -1;
                        CharSequence errDesc = error != null ? error.getDescription() : "";
                        String scope = (request != null && request.isForMainFrame()) ? "main" : "sub";
                        String target = request != null ? sanitizeUriForDiag(request.getUrl()) : "unknown";
                        String entry = truncateDiag(errCode + " [" + scope + "] " + target + " " + errDesc, 240);
                        synchronized (ytDiagLock) {
                            appendRing(ytWebErrors, entry, MAX_DIAG_WEB_ERROR_ITEMS);
                        }
                        Log.w(TAG_YT_DIAG, "web_error " + entry);
                        if (request != null && request.isForMainFrame()) {
                            JSObject payload = new JSObject();
                            payload.put("event", "error");
                            payload.put("code", -99);
                            payload.put("message", "Não foi possível carregar o player oficial do YouTube.");
                            notifyListeners("youtubePlayerEvent", payload, true);
                        }
                    }
                });

                wv.addJavascriptInterface(new YouTubePlayerJsBridge(wv, instanceSeq), YOUTUBE_JS_BRIDGE_NAME);
                container.addView(wv, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));

                youtubePlayerContainer = container;
                youtubePlayerWebView = wv;
                contentFrame.addView(container, new FrameLayout.LayoutParams(1, 1));
                applyYouTubePlayerContainerLayout(
                    activity,
                    capWebView,
                    contentFrame,
                    container,
                    left,
                    top,
                    width,
                    height,
                    viewportWidth,
                    viewportHeight,
                    visible,
                    cornerRadiusDp
                );

                // Método oficial recomendado pelo Android WebView e YouTube para HTML local
                wv.loadDataWithBaseURL(referer, htmlContent, "text/html", "UTF-8", playerPageUrl);

                JSObject res = new JSObject();
                res.put("mounted", true);
                res.put("origin", origin);
                res.put("referer", referer);
                res.put("playerPageUrl", playerPageUrl);
                res.put("loadMethod", YOUTUBE_LOAD_METHOD);
                call.resolve(res);
            } catch (Exception e) {
                destroyYouTubePlayerInternal();
                call.reject("Falha ao inicializar player WebView nativo do YouTube.", e);
            }
        });
    }

    @PluginMethod
    public void updateYouTubePlayerLayout(PluginCall call) {
        double left = call.getDouble("left", 0.0d);
        double top = call.getDouble("top", 0.0d);
        double width = call.getDouble("width", 0.0d);
        double height = call.getDouble("height", 0.0d);
        double viewportWidth = call.getDouble("viewportWidth", 0.0d);
        double viewportHeight = call.getDouble("viewportHeight", 0.0d);
        boolean visible = Boolean.TRUE.equals(call.getBoolean("visible", true));
        double cornerRadiusDp = call.getDouble("cornerRadiusDp", 0.0d);

        Activity activity = getActivity();
        WebView capWebView = bridge != null ? bridge.getWebView() : null;
        if (activity == null || capWebView == null) {
            JSObject res = new JSObject();
            res.put("updated", false);
            call.resolve(res);
            return;
        }
        activity.runOnUiThread(() -> {
            FrameLayout container = youtubePlayerContainer;
            FrameLayout contentFrame = activity.findViewById(android.R.id.content);
            if (container == null || contentFrame == null) {
                JSObject res = new JSObject();
                res.put("updated", false);
                call.resolve(res);
                return;
            }
            applyYouTubePlayerContainerLayout(
                activity,
                capWebView,
                contentFrame,
                container,
                left,
                top,
                width,
                height,
                viewportWidth,
                viewportHeight,
                visible,
                cornerRadiusDp
            );
            JSObject res = new JSObject();
            res.put("updated", true);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void sendYouTubePlayerCommand(PluginCall call) {
        String kind = call.getString("kind", "");
        if (!"play".equals(kind) && !"pause".equals(kind) && !"seek".equals(kind) && !"stop".equals(kind)) {
            JSObject res = new JSObject();
            res.put("sent", false);
            call.resolve(res);
            return;
        }
        double rawPos = call.getDouble("positionSec", 0.0d);
        double pos = Double.isFinite(rawPos) && rawPos >= 0.0d ? rawPos : 0.0d;
        int suppressMs = call.getInt("suppressMs", "seek".equals(kind) ? 1200 : 900);
        double driftThreshold = call.getDouble("driftThresholdSec", 1.5d);
        if (!Double.isFinite(driftThreshold) || driftThreshold <= 0.0d) {
            driftThreshold = 1.5d;
        }
        final String js = "window.__heYtApplyCommand && window.__heYtApplyCommand('"
            + kind + "', " + pos + ", " + suppressMs + ", " + driftThreshold + ");";

        Activity activity = getActivity();
        if (activity == null) {
            JSObject res = new JSObject();
            res.put("sent", false);
            call.resolve(res);
            return;
        }
        activity.runOnUiThread(() -> {
            WebView wv = youtubePlayerWebView;
            if (wv == null) {
                JSObject res = new JSObject();
                res.put("sent", false);
                call.resolve(res);
                return;
            }
            try {
                wv.evaluateJavascript(js, null);
                JSObject res = new JSObject();
                res.put("sent", true);
                call.resolve(res);
            } catch (Exception e) {
                JSObject res = new JSObject();
                res.put("sent", false);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void destroyYouTubePlayer(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(this::destroyYouTubePlayerInternal);
        } else {
            destroyYouTubePlayerInternal();
        }
        JSObject res = new JSObject();
        res.put("destroyed", true);
        call.resolve(res);
    }

    private boolean viewIsActive(WebView wv, long instanceSeq) {
        return youtubePlayerWebView == wv && activePlayerInstanceSeq == instanceSeq;
    }

    private static JSONArray toJsonArray(List<String> items) {
        JSONArray arr = new JSONArray();
        for (String item : items) {
            arr.put(item);
        }
        return arr;
    }

    @PluginMethod
    public void getYouTubeEmbedDebugInfo(PluginCall call) {
        Context ctx = getContext();
        String pkg = ctx != null ? ctx.getPackageName() : DEFAULT_YOUTUBE_APP_HOST;
        CookieManager cm = CookieManager.getInstance();
        boolean cookiesAccepted = cm != null && cm.acceptCookie();
        boolean thirdPartyCookies = false;
        if (cm != null && youtubePlayerWebView != null) {
            thirdPartyCookies = cm.acceptThirdPartyCookies(youtubePlayerWebView);
        }
        String lastRef;
        String lastRefStatus;
        String lastHost;
        String lastPath;
        String embedRef;
        String embedRefStatus;
        String userAgent;
        String pageDiag;
        Integer iframeErr;
        List<String> refEvents;
        List<String> httpErrs;
        List<String> webErrs;
        List<String> consoleMsgs;
        synchronized (ytDiagLock) {
            lastRef = lastVerifiedYouTubeReferer;
            lastRefStatus = lastVerifiedYouTubeRefererStatus;
            lastHost = lastVerifiedYouTubeHost;
            lastPath = lastVerifiedYouTubePath;
            embedRef = lastEmbedReferer;
            embedRefStatus = lastEmbedRefererStatus;
            userAgent = lastPlayerUserAgent;
            pageDiag = lastPlayerPageDiag;
            iframeErr = lastIframeErrorCode;
            refEvents = new ArrayList<>(ytRefererEvents);
            httpErrs = new ArrayList<>(ytHttpErrors);
            webErrs = new ArrayList<>(ytWebErrors);
            consoleMsgs = new ArrayList<>(ytConsoleMessages);
        }
        JSObject res = new JSObject();
        res.put("appHost", resolveYouTubeEmbedAppHost(pkg));
        res.put("origin", buildYouTubePlayerOrigin(pkg));
        res.put("referer", buildYouTubePlayerReferer(pkg));
        res.put("baseUrl", buildYouTubePlayerReferer(pkg));
        res.put("historyUrl", buildYouTubePlayerPageUrl(pkg));
        res.put("playerPageUrl", buildYouTubePlayerPageUrl(pkg));
        res.put("loadMethod", YOUTUBE_LOAD_METHOD);
        res.put("referrerPolicy", REFERRER_POLICY_VALUE);
        res.put("userAgent", userAgent);
        res.put("lastVerifiedReferer", lastRef);
        res.put("lastVerifiedRefererStatus", lastRefStatus);
        res.put("lastVerifiedHost", lastHost);
        res.put("lastVerifiedPath", lastPath);
        res.put("lastEmbedReferer", embedRef);
        res.put("lastEmbedRefererStatus", embedRefStatus);
        res.put("lastIframeErrorCode", iframeErr);
        res.put("pageDiag", pageDiag);
        res.put("refererEvents", toJsonArray(refEvents));
        res.put("httpErrors", toJsonArray(httpErrs));
        res.put("webErrors", toJsonArray(webErrs));
        res.put("consoleMessages", toJsonArray(consoleMsgs));
        res.put("cookiesAccepted", cookiesAccepted);
        res.put("thirdPartyCookiesAccepted", thirdPartyCookies);
        call.resolve(res);
    }

    private static void applyCornerOutline(FrameLayout container, Activity activity, double cornerRadiusDp) {
        if (cornerRadiusDp > 0.0d) {
            final float radiusPx = (float) (cornerRadiusDp * activity.getResources().getDisplayMetrics().density);
            container.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), radiusPx);
                }
            });
            container.setClipToOutline(true);
        } else {
            container.setOutlineProvider(ViewOutlineProvider.BACKGROUND);
            container.setClipToOutline(false);
        }
    }

    private static void applyYouTubePlayerContainerLayout(
            Activity activity,
            WebView capWebView,
            FrameLayout contentFrame,
            FrameLayout container,
            double left,
            double top,
            double width,
            double height,
            double viewportWidth,
            double viewportHeight,
            boolean visible,
            double cornerRadiusDp) {
        applyCornerOutline(container, activity, cornerRadiusDp);
        if (!visible || width <= 1.0d || height <= 1.0d) {
            container.setVisibility(View.GONE);
            return;
        }
        int[] capLoc = new int[2];
        int[] contentLoc = new int[2];
        capWebView.getLocationInWindow(capLoc);
        contentFrame.getLocationInWindow(contentLoc);

        float density = activity.getResources().getDisplayMetrics().density;
        double scaleX = (viewportWidth > 0.0d && capWebView.getWidth() > 0)
            ? (double) capWebView.getWidth() / viewportWidth
            : (double) density;
        double scaleY = (viewportHeight > 0.0d && capWebView.getHeight() > 0)
            ? (double) capWebView.getHeight() / viewportHeight
            : scaleX;

        int offsetX = capLoc[0] - contentLoc[0] - contentFrame.getPaddingLeft();
        int offsetY = capLoc[1] - contentLoc[1] - contentFrame.getPaddingTop();
        int pxLeft = offsetX + (int) Math.round(left * scaleX);
        int pxTop = offsetY + (int) Math.round(top * scaleY);
        int pxWidth = Math.max(1, (int) Math.round(width * scaleX));
        int pxHeight = Math.max(1, (int) Math.round(height * scaleY));

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(pxWidth, pxHeight);
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.leftMargin = pxLeft;
        lp.topMargin = pxTop;
        container.setLayoutParams(lp);
        container.setVisibility(View.VISIBLE);
        container.bringToFront();
        container.requestLayout();
    }

    private void destroyYouTubePlayerInternal() {
        activePlayerInstanceSeq++;
        youtubePipActive = false;
        if (youtubeFullscreenActive) {
            applyYouTubeFullscreenLandscapeInternal(getActivity(), false);
        }
        WebView wv = youtubePlayerWebView;
        FrameLayout container = youtubePlayerContainer;
        youtubePlayerWebView = null;
        youtubePlayerContainer = null;
        if (wv != null) {
            try {
                wv.evaluateJavascript("window.__heYtCleanup && window.__heYtCleanup();", null);
            } catch (Exception ignored) {
            }
            try {
                wv.removeJavascriptInterface(YOUTUBE_JS_BRIDGE_NAME);
            } catch (Exception ignored) {
            }
            try {
                wv.stopLoading();
                wv.loadUrl("about:blank");
                wv.clearHistory();
                if (wv.getParent() instanceof ViewGroup) {
                    ((ViewGroup) wv.getParent()).removeView(wv);
                }
                wv.removeAllViews();
                wv.destroy();
            } catch (Exception ignored) {
            }
        }
        if (container != null) {
            try {
                if (container.getParent() instanceof ViewGroup) {
                    ((ViewGroup) container.getParent()).removeView(container);
                }
                container.removeAllViews();
            } catch (Exception ignored) {
            }
        }
    }

    private final class YouTubePlayerJsBridge {
        private final WebView ownerWebView;
        private final long ownerSeq;

        YouTubePlayerJsBridge(WebView ownerWebView, long ownerSeq) {
            this.ownerWebView = ownerWebView;
            this.ownerSeq = ownerSeq;
        }

        @JavascriptInterface
        public void onEvent(String rawJson) {
            if (rawJson == null || rawJson.isEmpty()) return;
            try {
                JSONObject json = new JSONObject(rawJson);
                String event = json.optString("event", "");
                if (event.isEmpty()) return;
                Activity activity = getActivity();
                if (activity == null) return;
                activity.runOnUiThread(() -> {
                    if (youtubePlayerWebView != ownerWebView || activePlayerInstanceSeq != ownerSeq) {
                        return;
                    }
                    if ("diag".equals(event)) {
                        String diagMsg = truncateDiag(json.optString("message", ""), 700);
                        synchronized (ytDiagLock) {
                            lastPlayerPageDiag = diagMsg;
                        }
                        Log.i(TAG_YT_DIAG, "page_diag " + diagMsg);
                        return;
                    }
                    if ("error".equals(event) && json.has("code") && !json.isNull("code")) {
                        int errCode = json.optInt("code", -1);
                        synchronized (ytDiagLock) {
                            lastIframeErrorCode = errCode;
                        }
                        Log.w(TAG_YT_DIAG, "iframe_error code=" + errCode);
                    }
                    JSObject payload = new JSObject();
                    payload.put("event", event);
                    if (json.has("positionSec") && !json.isNull("positionSec")) {
                        payload.put("positionSec", json.optDouble("positionSec", 0.0d));
                    }
                    if (json.has("durationSec") && !json.isNull("durationSec")) {
                        payload.put("durationSec", json.optDouble("durationSec", 0.0d));
                    }
                    if (json.has("quality") && !json.isNull("quality")) {
                        payload.put("quality", json.optString("quality", ""));
                    }
                    if (json.has("code") && !json.isNull("code")) {
                        payload.put("code", json.optInt("code", -1));
                    }
                    if (json.has("message") && !json.isNull("message")) {
                        payload.put("message", json.optString("message", ""));
                    }
                    notifyListeners("youtubePlayerEvent", payload, true);
                });
            } catch (Exception ignored) {
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyYouTubePlayerInternal();
        dismissYouTubeDialogInternal("destroy", false);
        youtubeSessionActive = false;
        super.handleOnDestroy();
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
                channel.setDescription("Avisos recebidos em tempo real do aparelho conectado");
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

import android.content.Intent;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.annotation.NonNull;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HeNativeBridgePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        HeNativeBridgePlugin.handleIncomingIntent(getIntent());
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (webView != null) {
            CookieManager cm = CookieManager.getInstance();
            cm.setAcceptCookie(true);
            cm.setAcceptThirdPartyCookies(webView, true);
            WebSettings settings = webView.getSettings();
            settings.setSupportZoom(false);
            settings.setBuiltInZoomControls(false);
            settings.setDisplayZoomControls(false);
            settings.setLoadWithOverviewMode(false);
            settings.setUseWideViewPort(true);
            webView.setScaleX(1f);
            webView.setScaleY(1f);
            webView.scrollTo(0, 0);
        }
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        HeNativeBridgePlugin.handleIncomingIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        WebView webView = bridge != null ? bridge.getWebView() : null;
        boolean inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
        HeNativeBridgePlugin.applyPipVisualMode(this, webView, inPip);
        HeNativeBridgePlugin.notifyPipChanged(inPip);
        HeNativeBridgePlugin.notifyAppResumed();
    }

    @Override
    public void onPause() {
        super.onPause();
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
        }
        boolean inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode();
        HeNativeBridgePlugin.notifyAppPaused(inPip);
        if (inPip) {
            WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView != null) {
                webView.onResume();
                webView.resumeTimers();
            }
        }
    }

    @Override
    public void onStop() {
        try {
            CookieManager.getInstance().flush();
        } catch (Exception ignored) {
        }
        super.onStop();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (HeNativeBridgePlugin.isScreenSharePipEnabled()
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !isInPictureInPictureMode()) {
            WebView webView = bridge != null ? bridge.getWebView() : null;
            try {
                HeNativeBridgePlugin.applyPipVisualMode(this, webView, true);
                HeNativeBridgePlugin.notifyPipChanged(true);
                boolean entered = enterPictureInPictureMode(HeNativeBridgePlugin.buildPipParams(true));
                if (!entered && !isInPictureInPictureMode()) {
                    HeNativeBridgePlugin.applyPipVisualMode(this, webView, false);
                    HeNativeBridgePlugin.notifyPipChanged(false);
                }
            } catch (Exception ignored) {
                if (!isInPictureInPictureMode()) {
                    HeNativeBridgePlugin.applyPipVisualMode(this, webView, false);
                    HeNativeBridgePlugin.notifyPipChanged(false);
                }
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(
            boolean isInPictureInPictureMode,
            @NonNull Configuration newConfig
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        WebView webView = bridge != null ? bridge.getWebView() : null;
        HeNativeBridgePlugin.applyPipVisualMode(this, webView, isInPictureInPictureMode);
        HeNativeBridgePlugin.notifyPipChanged(isInPictureInPictureMode);
    }

    @Override
    public void onDestroy() {
        if (!isChangingConfigurations()) {
            HeNativeBridgePlugin.clearScreenSharePipState();
        }
        super.onDestroy();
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
    if "androidx.browser:browser" not in updated:
        updated = re.sub(
            r"(dependencies\s*\{)",
            r'\1\n    implementation "androidx.browser:browser:1.8.0"',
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
