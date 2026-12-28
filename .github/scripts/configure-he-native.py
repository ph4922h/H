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

TARGET_VERSION_CODE = 14
TARGET_VERSION_NAME = "1.3.1"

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
import android.graphics.Color;
import android.util.Rational;
import android.app.Dialog;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.app.NotificationCompat;
import androidx.core.view.ViewCompat;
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
import java.util.regex.Pattern;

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
    private static final String NOTIF_CHANNEL_NAME = "Notificações do aparelho";

    private static volatile WeakReference<HeNativeBridgePlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean screenSharePipEnabled = false;
    private static volatile boolean youtubeSessionActive = false;
    private static volatile int pipAspectWidth = 9;
    private static volatile int pipAspectHeight = 16;
    private static volatile JSObject pendingSharedYouTubeVideo = null;
    private static volatile long sharedYouTubeSeq = 0L;
    private Dialog youtubeDialog = null;
    private WebView youtubeWebView = null;
    private boolean youtubeVideoEmitted = false;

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
    public void setYouTubeSessionActive(PluginCall call) {
        Boolean activeVal = call.getBoolean("active", false);
        youtubeSessionActive = Boolean.TRUE.equals(activeVal);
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

                Dialog dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                LinearLayout root = new LinearLayout(activity);
                root.setOrientation(LinearLayout.VERTICAL);
                root.setBackgroundColor(Color.parseColor("#0A0C10"));

                LinearLayout topBar = new LinearLayout(activity);
                topBar.setOrientation(LinearLayout.HORIZONTAL);
                topBar.setGravity(Gravity.CENTER_VERTICAL);
                topBar.setBackgroundColor(Color.parseColor("#11141B"));
                int padH = (int) (12 * activity.getResources().getDisplayMetrics().density);
                int padV = (int) (8 * activity.getResources().getDisplayMetrics().density);
                topBar.setPadding(padH, padV, padH, padV);

                Button backBtn = new Button(activity);
                backBtn.setText("Voltar ao H");
                backBtn.setAllCaps(false);
                backBtn.setTextColor(Color.parseColor("#5C94FF"));
                backBtn.setBackgroundColor(Color.TRANSPARENT);
                backBtn.setOnClickListener(v -> dismissYouTubeDialogInternal("user_back", true));

                TextView titleView = new TextView(activity);
                titleView.setText("YouTube");
                titleView.setTextColor(Color.parseColor("#F2F4F8"));
                titleView.setGravity(Gravity.CENTER);
                titleView.setTextSize(15f);
                LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                    0,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    1f
                );
                topBar.addView(backBtn);
                topBar.addView(titleView, titleParams);

                Button tabBtn = new Button(activity);
                tabBtn.setText("Aba integrada");
                tabBtn.setAllCaps(false);
                tabBtn.setTextColor(Color.parseColor("#C5CDDC"));
                tabBtn.setBackgroundColor(Color.TRANSPARENT);
                tabBtn.setOnClickListener(v -> launchCustomTab("https://www.youtube.com/"));
                topBar.addView(tabBtn);

                WebView wv = new WebView(activity);
                WebSettings ws = wv.getSettings();
                ws.setJavaScriptEnabled(true);
                ws.setDomStorageEnabled(true);
                ws.setMediaPlaybackRequiresUserGesture(true);
                ws.setUseWideViewPort(true);
                ws.setLoadWithOverviewMode(true);
                ws.setSupportMultipleWindows(false);
                // Mantém o User-Agent oficial do Android WebView (sem spoofing)
                CookieManager cm = CookieManager.getInstance();
                cm.setAcceptCookie(true);
                cm.setAcceptThirdPartyCookies(wv, true);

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
                            checkYouTubeVideoSelectedUrl(url, view.getTitle());
                        }
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        CookieManager.getInstance().flush();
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
                wv.loadUrl(startUrl != null && !startUrl.isEmpty() ? startUrl : "https://www.youtube.com/");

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
                if ("shorts".equals(parts[i]) || "embed".equals(parts[i]) || "live".equals(parts[i]) || "v".equals(parts[i])) {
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

    @Override
    protected void handleOnDestroy() {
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
