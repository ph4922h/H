"""Configure H's native Capacitor Android bridge, PiP lifecycle, and version metadata.

Runs safely and idempotently after `npx cap sync android` and before `configure-signing.py`.
Does NOT touch signingConfigs, keystore, google-services.json, or Secrets.
"""

from pathlib import Path
import re
import sys

PLUGIN_PATH = Path("android/app/src/main/java/br/familia/he/HeNativeBridgePlugin.java")
MAIN_ACTIVITY_PATH = Path("android/app/src/main/java/br/familia/he/MainActivity.java")
AUDIO_CALL_SERVICE_PATH = Path("android/app/src/main/java/br/familia/he/HeAudioCallService.java")
APP_BUILD_GRADLE_PATH = Path("android/app/build.gradle")

TARGET_VERSION_CODE = 37
TARGET_VERSION_NAME = "1.4.14"

HE_NATIVE_BRIDGE_JAVA = """package br.familia.he;

import android.Manifest;
import android.animation.ValueAnimator;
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
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Shader;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.util.Log;
import android.util.Rational;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.View;
import android.view.animation.LinearInterpolator;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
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
import java.util.concurrent.atomic.AtomicInteger;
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
    private static volatile boolean backgroundAudioEnabled = false;
    private static volatile String backgroundAudioMode = "listen";
    private static volatile boolean youtubeSessionActive = false;
    private static volatile boolean youtubePipActive = false;
    private static volatile int pipAspectWidth = 9;
    private static volatile int pipAspectHeight = 16;
    private static volatile JSObject pendingSharedYouTubeVideo = null;
    private static volatile long sharedYouTubeSeq = 0L;
    private FrameLayout youtubeBrowserContainer = null;
    private int youtubePrevStatusBarColor = 0;
    private int youtubePrevNavBarColor = 0;
    private boolean youtubeSavedBarColors = false;
    private FrameLayout youtubeMiniVisorOverlay = null;
    private View youtubeMiniVideoSpacer = null;
    private ImageButton youtubeMiniPlayPauseBtn = null;
    private int youtubeMiniVisorBottomPx = -1;
    private int youtubeBrowserNavBottomPx = 0;
    private int youtubeLastMiniBottomSavedPx = -1;
    private int youtubeLastMiniIconPlaying = -1;
    private int youtubeLastVisorW = -1;
    private int youtubeLastVisorH = -1;
    private static volatile boolean wasInYouTubePip = false;
    private boolean youtubeKeyboardVisible = false;
    private int youtubePrevSoftInputMode = 0;
    private boolean youtubeSavedSoftInputMode = false;
    private TextView youtubeAuthTitleView = null;
    private int youtubeLastVisorLeft = Integer.MIN_VALUE;
    private int youtubeLastVisorTop = Integer.MIN_VALUE;
    private WebView youtubeWebView = null;
    private FrameLayout youtubeAuthOverlay = null;
    private TextView youtubeAuthRetryBtn = null;
    private View youtubeAuthProgressTrack = null;
    private View youtubeAuthProgressFill = null;
    private ValueAnimator youtubeAuthAnimator = null;
    private boolean youtubeAuthOverlayVisible = false;
    private boolean youtubeNavigatedForVideo = false;
    private boolean youtubeVideoEmitted = false;
    private FrameLayout youtubePlayerContainer = null;
    private WebView youtubePlayerWebView = null;
    private View youtubeCornerMaskView = null;
    private ImageButton youtubeFullscreenOverlayBtn = null;
    private TextView youtubeCaptionsBtn = null;
    private View youtubeSeekBarView = null;
    private boolean youtubeCaptionsEnabled = false;
    private int lastYtPxLeft = Integer.MIN_VALUE;
    private int lastYtPxTop = Integer.MIN_VALUE;
    private int lastYtPxWidth = Integer.MIN_VALUE;
    private int lastYtPxHeight = Integer.MIN_VALUE;
    private boolean lastYtVisible = false;
    private boolean lastYtMinimized = false;
    private double lastYtCornerRadiusDp = -1.0d;
    private final AtomicInteger ytLayoutRepaintSeq = new AtomicInteger(0);
    private final Handler youtubeOverlayHandler = new Handler(Looper.getMainLooper());
    private Runnable youtubeHideOverlayRunnable = null;
    private Runnable youtubeProgressTickRunnable = null;
    private boolean youtubeFullscreenControlsVisible = false;
    private boolean youtubeHasShownInitialControls = false;
    private long youtubeControlsHideAtMs = 0L;
    private boolean youtubePlayerIsPlaying = false;
    private boolean youtubePlayerMinimized = false;
    private boolean youtubePlayerHostVisible = true;
    private double youtubePlayerPositionSec = 0.0d;
    private double youtubePlayerDurationSec = 0.0d;
    private long youtubeLastProgressUpdateMs = 0L;
    private boolean youtubeSeekDragging = false;
    private double youtubeSeekDragSec = 0.0d;
    private long activePlayerInstanceSeq = 0L;
    private boolean youtubeFullscreenActive = false;
    private float ytTapDownX = 0f;
    private float ytTapDownY = 0f;
    private long ytTapDownTimeMs = 0L;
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
    private static final Pattern YT_LIST_ID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{2,64}$");

    @Override
    public void load() {
        activeInstance = new WeakReference<>(this);
        ensureNotificationChannel();
    }

    public static boolean isScreenSharePipEnabled() {
        return screenSharePipEnabled && !youtubeSessionActive;
    }

    public static boolean isBackgroundAudioEnabled() {
        return backgroundAudioEnabled;
    }

    public static void clearBackgroundAudioState(Context ctx) {
        backgroundAudioEnabled = false;
        backgroundAudioMode = "listen";
        if (ctx != null) {
            HeAudioCallService.stop(ctx);
        }
    }

    public static boolean isYouTubeSessionActive() {
        return youtubeSessionActive;
    }

    public static void clearScreenSharePipState() {
        screenSharePipEnabled = false;
    }

    public static void clearWasInYouTubePip() {
        wasInYouTubePip = false;
    }

    public static boolean handleYouTubePipDismissedOnStop(WebView capWebView) {
        if (!wasInYouTubePip || !youtubeSessionActive) {
            return false;
        }
        wasInYouTubePip = false;
        youtubePipActive = false;
        youtubeSessionActive = false;
        HeNativeBridgePlugin inst = activeInstance.get();
        if (capWebView != null) {
            try {
                capWebView.onResume();
                capWebView.resumeTimers();
            } catch (Exception ignored) {
            }
        }
        if (inst != null) {
            Activity act = inst.getActivity();
            Runnable cleanupTask = () -> {
                try {
                    inst.destroyYouTubePlayerInternal();
                    inst.dismissYouTubeDialogInternal("pip_closed", false);
                    JSObject ev = new JSObject();
                    ev.put("event", "end_session");
                    inst.notifyListeners("youtubePlayerEvent", ev, true);
                } catch (Exception ignored) {
                }
                if (capWebView != null) {
                    try {
                        capWebView.onResume();
                        capWebView.resumeTimers();
                    } catch (Exception ignored) {
                    }
                    inst.youtubeOverlayHandler.postDelayed(() -> {
                        try {
                            capWebView.resumeTimers();
                        } catch (Exception ignored) {
                        }
                    }, 1500L);
                }
            };
            if (act != null) {
                act.runOnUiThread(cleanupTask);
            } else {
                cleanupTask.run();
            }
        }
        return true;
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
        return buildYouTubePipParams(false);
    }

    @NonNull
    public static PictureInPictureParams buildYouTubePipParams(boolean autoEnter) {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(autoEnter);
            builder.setSeamlessResizeEnabled(true);
        }
        return builder.build();
    }

    public static void refreshYouTubeAutoPipParams() {
        HeNativeBridgePlugin inst = activeInstance.get();
        if (inst == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        Activity act = inst.getActivity();
        if (act == null) return;
        boolean shouldAutoEnter = inst.youtubePlayerWebView != null
            && inst.youtubePlayerContainer != null
            && inst.youtubePlayerIsPlaying
            && !isScreenSharePipEnabled();
        try {
            act.setPictureInPictureParams(buildYouTubePipParams(shouldAutoEnter));
        } catch (Exception ignored) {
        }
    }

    public static boolean tryAutoEnterYouTubePip(Activity activity) {
        HeNativeBridgePlugin inst = activeInstance.get();
        if (inst == null || activity == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return false;
        }
        if (!inst.isPipSupported()
                || inst.youtubePlayerWebView == null
                || inst.youtubePlayerContainer == null
                || !inst.youtubePlayerIsPlaying
                || youtubePipActive) {
            return false;
        }
        WebView webView = inst.bridge != null ? inst.bridge.getWebView() : null;
        boolean entered = false;
        try {
            if (inst.youtubeFullscreenActive) {
                inst.applyYouTubeFullscreenLandscapeInternal(activity, false);
            }
            youtubePipActive = true;
            wasInYouTubePip = true;
            inst.hideFullscreenOverlayControls();
            inst.hideMiniVisorOverlay();
            inst.updateSeekBarVisibility();
            applyPipVisualMode(activity, webView, true);
            notifyPipChanged(true);
            entered = activity.enterPictureInPictureMode(buildYouTubePipParams(true));
            if (!entered && !activity.isInPictureInPictureMode()) {
                youtubePipActive = false;
                wasInYouTubePip = false;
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
        return entered || activity.isInPictureInPictureMode();
    }

    public static void applyPipVisualMode(Activity activity, WebView webView, boolean inPip) {
        if (activity == null) return;
        try {
            HeNativeBridgePlugin inst = activeInstance.get();
            View content = activity.findViewById(android.R.id.content);
            if (content != null) {
                if (inPip) {
                    if (inst != null) {
                        inst.hideMiniVisorOverlay();
                        if (inst.youtubeBrowserContainer != null) {
                            inst.youtubeBrowserContainer.setVisibility(View.INVISIBLE);
                        }
                    }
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
            if (!inPip && inst != null) {
                if (inst.youtubeBrowserContainer != null) {
                    inst.youtubeBrowserContainer.setVisibility(View.VISIBLE);
                    inst.youtubeBrowserContainer.bringToFront();
                }
                if (inst.youtubePlayerContainer != null && (inst.isYouTubeBrowserVisible() || inst.youtubePlayerMinimized) && !youtubePipActive) {
                    FrameLayout cfPip = activity.findViewById(android.R.id.content);
                    if (cfPip != null) {
                        inst.positionMiniVisorAndPlayer(activity, cfPip);
                    }
                }
            }
            if (inst != null && inst.youtubePlayerContainer != null) {
                FrameLayout ytContainer = inst.youtubePlayerContainer;
                if (inPip) {
                    if (inst.youtubeFullscreenOverlayBtn != null) {
                        inst.youtubeFullscreenOverlayBtn.setVisibility(View.GONE);
                    }
                    if (inst.youtubeCaptionsBtn != null) {
                        inst.youtubeCaptionsBtn.setVisibility(View.GONE);
                    }
                    inst.youtubeFullscreenControlsVisible = false;
                }
                if (inPip && youtubePipActive) {
                    if (inst.youtubeCornerMaskView != null) {
                        inst.youtubeCornerMaskView.setVisibility(View.GONE);
                    }
                    ytContainer.setElevation(0f);
                    applyCornerOutline(ytContainer, activity, 0.0d);
                    inst.lastYtPxLeft = Integer.MIN_VALUE;
                    inst.lastYtCornerRadiusDp = -1.0d;
                    inst.lastYtMinimized = false;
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
                    inst.lastYtPxLeft = Integer.MIN_VALUE;
                    inst.lastYtCornerRadiusDp = -1.0d;
                    inst.lastYtMinimized = !inst.youtubePlayerMinimized;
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
        if (isInPictureInPicture && youtubePipActive) {
            wasInYouTubePip = true;
        }
        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject payload = new JSObject();
        payload.put("isInPictureInPicture", isInPictureInPicture);
        Activity pipAct = instance.getActivity();
        if (pipAct != null) {
            pipAct.runOnUiThread(() -> {
                instance.updateSeekBarVisibility();
                if (!isInPictureInPicture && instance.youtubePlayerContainer != null && !instance.youtubeFullscreenActive) {
                    pipAct.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                }
            });
        }
        instance.notifyListeners("pipModeChanged", payload, true);
    }

    public static void notifyAppResumed() {
        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance == null) return;
        Activity activity = instance.getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                WebView ytWv = instance.youtubePlayerWebView;
                if (ytWv != null) {
                    try {
                        ytWv.resumeTimers();
                        ytWv.onResume();
                        ytWv.invalidate();
                    } catch (Exception ignored) {
                    }
                }
                if (instance.youtubePlayerContainer != null) {
                    instance.youtubePlayerContainer.invalidateOutline();
                    instance.youtubePlayerContainer.invalidate();
                }
                if ((instance.isYouTubeBrowserVisible() || instance.youtubePlayerMinimized) && instance.youtubePlayerContainer != null && !youtubePipActive) {
                    FrameLayout cf = activity.findViewById(android.R.id.content);
                    if (cf != null) {
                        instance.positionMiniVisorAndPlayer(activity, cf);
                    }
                }
            });
        }
        JSObject payload = instance.buildPermissionStatesObject();
        instance.notifyListeners("appResumed", payload, false);
    }

    public static void notifyAppPaused(boolean isInPictureInPicture) {
        HeNativeBridgePlugin instance = activeInstance.get();
        if (instance == null) return;
        Activity activity = instance.getActivity();
        boolean changingConfig = activity != null && activity.isChangingConfigurations();
        if (!isInPictureInPicture && !youtubePipActive && !changingConfig && activity != null) {
            activity.runOnUiThread(() -> {
                WebView ytWv = instance.youtubePlayerWebView;
                if (ytWv != null) {
                    try {
                        instance.youtubePlayerIsPlaying = false;
                        instance.updateMiniVisorPlayPauseIcon();
                        ytWv.evaluateJavascript(
                            "(function(){try{window.__heYtApplyCommand&&window.__heYtApplyCommand('pause_keep',0,900,1.5);if(window.__heYtPlayer&&window.__heYtPlayer.pauseVideo){window.__heYtPlayer.pauseVideo();}var m=document.querySelectorAll('video,audio');for(var i=0;i<m.length;i++){m[i].pause();}}catch(e){}})();",
                            null
                        );
                        JSObject pauseEv = new JSObject();
                        pauseEv.put("event", "pause");
                        pauseEv.put("positionSec", instance.youtubePlayerPositionSec);
                        pauseEv.put("durationSec", instance.youtubePlayerDurationSec);
                        instance.notifyListeners("youtubePlayerEvent", pauseEv, true);
                        ytWv.onPause();
                    } catch (Exception ignored) {
                    }
                }
            });
        }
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
    public void setBackgroundAudioState(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        String mode = call.getString("mode", "listen");
        if (!"call".equals(mode)) {
            mode = "listen";
        }
        backgroundAudioEnabled = active;
        backgroundAudioMode = mode;

        Context ctx = getContext();
        if (ctx != null) {
            if (active) {
                HeAudioCallService.startOrUpdate(ctx, mode);
            } else {
                HeAudioCallService.stop(ctx);
            }
        }

        JSObject res = new JSObject();
        res.put("active", backgroundAudioEnabled);
        res.put("mode", backgroundAudioMode);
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
                wasInYouTubePip = true;
                hideFullscreenOverlayControls();
                updateSeekBarVisibility();
                applyPipVisualMode(activity, webView, true);
                notifyPipChanged(true);
                entered = activity.enterPictureInPictureMode(buildYouTubePipParams());
                if (!entered && !activity.isInPictureInPictureMode()) {
                    youtubePipActive = false;
                    wasInYouTubePip = false;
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

    private static Drawable createHomeDrawable(float density, int color) {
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
                // Mesmo traço do ícone Home (Lucide) já usado no H
                path.moveTo(15f * sx, 21f * sy);
                path.lineTo(15f * sx, 13f * sy);
                path.lineTo(9f * sx, 13f * sy);
                path.lineTo(9f * sx, 21f * sy);
                path.moveTo(3f * sx, 10f * sy);
                path.lineTo(12f * sx, 3f * sy);
                path.lineTo(21f * sx, 10f * sy);
                path.lineTo(21f * sx, 19f * sy);
                path.quadTo(21f * sx, 21f * sy, 19f * sx, 21f * sy);
                path.lineTo(5f * sx, 21f * sy);
                path.quadTo(3f * sx, 21f * sy, 3f * sx, 19f * sy);
                path.close();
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

    private static Drawable createPlayPauseDrawable(float density, int color, final boolean isPlaying) {
        final float sizePx = 22f * density;
        return new Drawable() {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Path path = new Path();

            {
                paint.setColor(color);
                paint.setStyle(Paint.Style.FILL);
            }

            @Override
            public void draw(@NonNull Canvas canvas) {
                int w = getBounds().width();
                int h = getBounds().height();
                float sx = w / 24f;
                float sy = h / 24f;
                if (isPlaying) {
                    canvas.drawRoundRect(6f * sx, 4.5f * sy, 10.2f * sx, 19.5f * sy, 1.4f * sx, 1.4f * sy, paint);
                    canvas.drawRoundRect(13.8f * sx, 4.5f * sy, 18f * sx, 19.5f * sy, 1.4f * sx, 1.4f * sy, paint);
                } else {
                    path.reset();
                    path.moveTo(7f * sx, 4.5f * sy);
                    path.lineTo(19f * sx, 12f * sy);
                    path.lineTo(7f * sx, 19.5f * sy);
                    path.close();
                    canvas.drawPath(path, paint);
                }
            }

            @Override
            public int getIntrinsicWidth() { return Math.round(sizePx); }
            @Override
            public int getIntrinsicHeight() { return Math.round(sizePx); }
            @Override
            public void setAlpha(int alpha) { paint.setAlpha(alpha); }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) { paint.setColorFilter(colorFilter); }
            @Override
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private static Drawable createExpandDrawable(float density, int color) {
        final float sizePx = 20f * density;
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
                // Maximize2 icon
                path.moveTo(15f * sx, 3f * sy);
                path.lineTo(21f * sx, 3f * sy);
                path.lineTo(21f * sx, 9f * sy);
                path.moveTo(9f * sx, 21f * sy);
                path.lineTo(3f * sx, 21f * sy);
                path.lineTo(3f * sx, 15f * sy);
                path.moveTo(21f * sx, 3f * sy);
                path.lineTo(14f * sx, 10f * sy);
                path.moveTo(3f * sx, 21f * sy);
                path.lineTo(10f * sx, 14f * sy);
                canvas.drawPath(path, paint);
            }

            @Override
            public int getIntrinsicWidth() { return Math.round(sizePx); }
            @Override
            public int getIntrinsicHeight() { return Math.round(sizePx); }
            @Override
            public void setAlpha(int alpha) { paint.setAlpha(alpha); }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) { paint.setColorFilter(colorFilter); }
            @Override
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private static Drawable createCloseXDrawable(float density, int color) {
        final float sizePx = 20f * density;
        final float strokePx = 2.2f * density;
        return new Drawable() {
            private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            private final Path path = new Path();

            {
                paint.setColor(color);
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(strokePx);
                paint.setStrokeCap(Paint.Cap.ROUND);
            }

            @Override
            public void draw(@NonNull Canvas canvas) {
                int w = getBounds().width();
                int h = getBounds().height();
                float sx = w / 24f;
                float sy = h / 24f;
                path.reset();
                path.moveTo(18f * sx, 6f * sy);
                path.lineTo(6f * sx, 18f * sy);
                path.moveTo(6f * sx, 6f * sy);
                path.lineTo(18f * sx, 18f * sy);
                canvas.drawPath(path, paint);
            }

            @Override
            public int getIntrinsicWidth() { return Math.round(sizePx); }
            @Override
            public int getIntrinsicHeight() { return Math.round(sizePx); }
            @Override
            public void setAlpha(int alpha) { paint.setAlpha(alpha); }
            @Override
            public void setColorFilter(@Nullable ColorFilter colorFilter) { paint.setColorFilter(colorFilter); }
            @Override
            public int getOpacity() { return PixelFormat.TRANSLUCENT; }
        };
    }

    private boolean isYouTubeBrowserVisible() {
        return youtubeBrowserContainer != null && youtubeBrowserContainer.getVisibility() == View.VISIBLE;
    }

    private void updateMiniVisorPlayPauseIcon() {
        ImageButton btn = youtubeMiniPlayPauseBtn;
        Activity act = getActivity();
        if (btn == null || act == null) return;
        int want = youtubePlayerIsPlaying ? 1 : 0;
        if (want == youtubeLastMiniIconPlaying) return;
        youtubeLastMiniIconPlaying = want;
        float density = act.getResources().getDisplayMetrics().density;
        btn.setImageDrawable(createPlayPauseDrawable(density, Color.parseColor("#F2F4F8"), youtubePlayerIsPlaying));
        btn.setContentDescription(youtubePlayerIsPlaying ? "Pausar vídeo" : "Reproduzir vídeo");
    }

    private void hideMiniVisorOverlay() {
        FrameLayout visor = youtubeMiniVisorOverlay;
        if (visor != null) {
            visor.setVisibility(View.GONE);
        }
        youtubeLastMiniBottomSavedPx = -1;
        youtubeLastVisorLeft = Integer.MIN_VALUE;
        youtubeLastVisorTop = Integer.MIN_VALUE;
        youtubeLastVisorW = -1;
        youtubeLastVisorH = -1;
    }

    private void destroyMiniVisorOverlay() {
        FrameLayout visor = youtubeMiniVisorOverlay;
        youtubeMiniVisorOverlay = null;
        youtubeMiniVideoSpacer = null;
        youtubeMiniPlayPauseBtn = null;
        youtubeLastMiniBottomSavedPx = -1;
        youtubeLastMiniIconPlaying = -1;
        youtubeLastVisorLeft = Integer.MIN_VALUE;
        youtubeLastVisorTop = Integer.MIN_VALUE;
        youtubeLastVisorW = -1;
        youtubeLastVisorH = -1;
        if (visor != null && visor.getParent() instanceof ViewGroup) {
            try {
                ((ViewGroup) visor.getParent()).removeView(visor);
            } catch (Exception ignored) {
            }
        }
    }

    private void ensureMiniVisorOverlayCreated(Activity activity, FrameLayout contentFrame) {
        if (youtubeMiniVisorOverlay != null) {
            if (youtubeMiniVisorOverlay.getParent() != contentFrame) {
                if (youtubeMiniVisorOverlay.getParent() instanceof ViewGroup) {
                    ((ViewGroup) youtubeMiniVisorOverlay.getParent()).removeView(youtubeMiniVisorOverlay);
                }
                contentFrame.addView(youtubeMiniVisorOverlay);
            }
            return;
        }
        final float density = activity.getResources().getDisplayMetrics().density;
        final int visorH = (int) Math.round(76 * density);
        final int innerPad = (int) Math.round(4 * density);
        final int innerVideoH = visorH - innerPad * 2;
        final int videoW = (int) Math.round(innerVideoH * 16.0d / 9.0d) + innerPad;
        final int btnSize = (int) Math.round(48 * density);

        final int touchSlop = ViewConfiguration.get(activity).getScaledTouchSlop();
        final float[] dragState = new float[2];
        final boolean[] isDragging = new boolean[1];
        FrameLayout visor = new FrameLayout(activity) {
            @Override
            public boolean onInterceptTouchEvent(MotionEvent ev) {
                if (ev == null) return false;
                int action = ev.getActionMasked();
                if (action == MotionEvent.ACTION_DOWN) {
                    dragState[0] = ev.getRawY();
                    Activity act = getActivity();
                    FrameLayout cf = act != null ? act.findViewById(android.R.id.content) : null;
                    float d = act != null ? act.getResources().getDisplayMetrics().density : density;
                    int rawNav = isYouTubeBrowserVisible() ? youtubeBrowserNavBottomPx : resolveNavBarFallbackPx(act);
                    int padB = cf != null ? cf.getPaddingBottom() : 0;
                    int effectiveNav = Math.max(0, rawNav - padB);
                    dragState[1] = youtubeMiniVisorBottomPx >= 0
                        ? youtubeMiniVisorBottomPx
                        : (int) Math.round(16 * d) + effectiveNav;
                    isDragging[0] = false;
                    return false;
                } else if (action == MotionEvent.ACTION_MOVE) {
                    if (Math.abs(ev.getRawY() - dragState[0]) > touchSlop) {
                        isDragging[0] = true;
                        if (getParent() != null) {
                            getParent().requestDisallowInterceptTouchEvent(true);
                        }
                        return true;
                    }
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    isDragging[0] = false;
                }
                return false;
            }

            @Override
            public boolean onTouchEvent(MotionEvent event) {
                if (event == null) return false;
                Activity act = getActivity();
                if (act == null) return false;
                FrameLayout cf = act.findViewById(android.R.id.content);
                if (cf == null) return false;
                float d = act.getResources().getDisplayMetrics().density;
                int rawNav = isYouTubeBrowserVisible() ? youtubeBrowserNavBottomPx : resolveNavBarFallbackPx(act);
                int padT = cf.getPaddingTop();
                int padB = cf.getPaddingBottom();
                int innerH = Math.max(1, cf.getHeight() - padT - padB);
                int effectiveNav = Math.max(0, rawNav - padB);
                int action = event.getActionMasked();
                if (action == MotionEvent.ACTION_DOWN) {
                    dragState[0] = event.getRawY();
                    dragState[1] = youtubeMiniVisorBottomPx >= 0
                        ? youtubeMiniVisorBottomPx
                        : (int) Math.round(16 * d) + effectiveNav;
                    isDragging[0] = false;
                    return true;
                } else if (action == MotionEvent.ACTION_MOVE) {
                    float deltaY = dragState[0] - event.getRawY();
                    if (!isDragging[0] && Math.abs(deltaY) <= touchSlop) {
                        return true;
                    }
                    isDragging[0] = true;
                    if (getParent() != null) {
                        getParent().requestDisallowInterceptTouchEvent(true);
                    }
                    int minBottom = (int) Math.round(16 * d) + effectiveNav;
                    int maxBottom = Math.max(minBottom, innerH - visorH - (int) Math.round(72 * d));
                    youtubeMiniVisorBottomPx = Math.max(minBottom, Math.min(maxBottom, Math.round(dragState[1] + deltaY)));
                    positionMiniVisorAndPlayer(act, cf);
                    return true;
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    isDragging[0] = false;
                    return true;
                }
                return false;
            }
        };
        GradientDrawable visorBg = new GradientDrawable();
        visorBg.setColor(Color.parseColor("#11141B"));
        visorBg.setCornerRadius(16f * density);
        visorBg.setStroke(Math.max(1, (int) density), Color.parseColor("#24FFFFFF"));
        visor.setBackground(visorBg);
        visor.setElevation(18f * density);
        visor.setAlpha(1f);
        visor.setClickable(true);
        visor.setFocusable(false);

        LinearLayout row = new LinearLayout(activity);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);

        // Espaço reservado exatamente para o youtubePlayerContainer (fica por cima)
        View videoSpacer = new View(activity);
        videoSpacer.setBackgroundColor(Color.TRANSPARENT);
        row.addView(videoSpacer, new LinearLayout.LayoutParams(videoW, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout controls = new LinearLayout(activity);
        controls.setOrientation(LinearLayout.HORIZONTAL);
        controls.setGravity(Gravity.CENTER_VERTICAL);
        controls.setPadding((int) Math.round(4 * density), 0, (int) Math.round(4 * density), 0);

        GradientDrawable neutralBtnBg = new GradientDrawable();
        neutralBtnBg.setColor(Color.parseColor("#171B24"));
        neutralBtnBg.setCornerRadius(12f * density);
        neutralBtnBg.setStroke(Math.max(1, (int) density), Color.parseColor("#1AFFFFFF"));

        ImageButton playPauseBtn = new ImageButton(activity);
        playPauseBtn.setBackground(neutralBtnBg);
        playPauseBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        playPauseBtn.setImageDrawable(createPlayPauseDrawable(density, Color.parseColor("#F2F4F8"), youtubePlayerIsPlaying));
        playPauseBtn.setContentDescription(youtubePlayerIsPlaying ? "Pausar vídeo" : "Reproduzir vídeo");
        playPauseBtn.setOnClickListener(v -> {
            WebView yw = youtubePlayerWebView;
            if (yw == null) return;
            double pos = Math.max(0.0d, youtubePlayerPositionSec);
            if (youtubePlayerIsPlaying) {
                youtubePlayerIsPlaying = false;
                updateMiniVisorPlayPauseIcon();
                try {
                    yw.evaluateJavascript(
                        "(function(){try{window.__heYtApplyCommand&&window.__heYtApplyCommand('pause_keep',0,900,1.5);if(window.__heYtPlayer&&window.__heYtPlayer.pauseVideo){window.__heYtPlayer.pauseVideo();}var m=document.querySelectorAll('video,audio');for(var i=0;i<m.length;i++){m[i].pause();}}catch(e){}})();",
                        null
                    );
                } catch (Exception ignored) {
                }
                JSObject ev = new JSObject();
                ev.put("event", "pause");
                ev.put("positionSec", pos);
                ev.put("durationSec", youtubePlayerDurationSec);
                notifyListeners("youtubePlayerEvent", ev, true);
            } else {
                youtubePlayerIsPlaying = true;
                updateMiniVisorPlayPauseIcon();
                try {
                    yw.evaluateJavascript(
                        "window.__heYtApplyCommand && window.__heYtApplyCommand('play',"
                            + String.format(Locale.US, "%.2f", pos) + ",900,1.5);",
                        null
                    );
                } catch (Exception ignored) {
                }
                JSObject ev = new JSObject();
                ev.put("event", "play");
                ev.put("positionSec", pos);
                ev.put("durationSec", youtubePlayerDurationSec);
                notifyListeners("youtubePlayerEvent", ev, true);
            }
        });
        FrameLayout ppCell = new FrameLayout(activity);
        FrameLayout.LayoutParams ppLp = new FrameLayout.LayoutParams(btnSize, btnSize);
        ppLp.gravity = Gravity.CENTER;
        ppCell.addView(playPauseBtn, ppLp);
        controls.addView(ppCell, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));

        GradientDrawable expandBtnBg = new GradientDrawable();
        expandBtnBg.setColor(Color.parseColor("#171B24"));
        expandBtnBg.setCornerRadius(12f * density);
        expandBtnBg.setStroke(Math.max(1, (int) density), Color.parseColor("#1AFFFFFF"));

        ImageButton expandBtn = new ImageButton(activity);
        expandBtn.setBackground(expandBtnBg);
        expandBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        expandBtn.setImageDrawable(createExpandDrawable(density, Color.parseColor("#5C94FF")));
        expandBtn.setContentDescription("Expandir player");
        expandBtn.setOnClickListener(v -> {
            hideMiniVisorOverlay();
            if (isYouTubeBrowserVisible()) {
                dismissYouTubeDialogInternal("expand_player", true);
            }
            JSObject ev = new JSObject();
            ev.put("event", "expand_from_browser");
            notifyListeners("youtubePlayerEvent", ev, true);
        });
        FrameLayout expCell = new FrameLayout(activity);
        FrameLayout.LayoutParams expLp = new FrameLayout.LayoutParams(btnSize, btnSize);
        expLp.gravity = Gravity.CENTER;
        expCell.addView(expandBtn, expLp);
        controls.addView(expCell, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));

        GradientDrawable closeBtnBg = new GradientDrawable();
        closeBtnBg.setColor(Color.parseColor("#E6F43F5E"));
        closeBtnBg.setCornerRadius(12f * density);

        ImageButton closeBtn = new ImageButton(activity);
        closeBtn.setBackground(closeBtnBg);
        closeBtn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        closeBtn.setImageDrawable(createCloseXDrawable(density, Color.WHITE));
        closeBtn.setContentDescription("Encerrar vídeo");
        closeBtn.setOnClickListener(v -> {
            destroyYouTubePlayerInternal();
            youtubeSessionActive = false;
            if (isYouTubeBrowserVisible()) {
                dismissYouTubeDialogInternal("end_session", true);
            }
            JSObject ev = new JSObject();
            ev.put("event", "end_session");
            notifyListeners("youtubePlayerEvent", ev, true);
        });
        FrameLayout clsCell = new FrameLayout(activity);
        FrameLayout.LayoutParams clsLp = new FrameLayout.LayoutParams(btnSize, btnSize);
        clsLp.gravity = Gravity.CENTER;
        clsCell.addView(closeBtn, clsLp);
        controls.addView(clsCell, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));

        row.addView(controls, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f));
        visor.addView(row, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // Arraste vertical gerenciado por onInterceptTouchEvent/onTouchEvent (funciona inclusive sobre os botões)

        visor.setVisibility(View.GONE);
        contentFrame.addView(visor, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            visorH
        ));
        youtubeMiniVisorOverlay = visor;
        youtubeMiniVideoSpacer = videoSpacer;
        youtubeMiniPlayPauseBtn = playPauseBtn;
    }

    private static int resolveNavBarFallbackPx(Activity activity) {
        if (activity == null) return 0;
        try {
            WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(activity.getWindow().getDecorView());
            if (rootInsets != null) {
                return rootInsets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom;
            }
        } catch (Exception ignored) {
        }
        int resId = activity.getResources().getIdentifier("navigation_bar_height", "dimen", "android");
        if (resId > 0) {
            return activity.getResources().getDimensionPixelSize(resId);
        }
        return 0;
    }

    private void positionMiniVisorAndPlayer(Activity activity, FrameLayout contentFrame) {
        FrameLayout container = youtubePlayerContainer;
        boolean browserVis = isYouTubeBrowserVisible();
        if (container == null || youtubePipActive) {
            hideMiniVisorOverlay();
            return;
        }
        if (browserVis) {
            youtubePlayerMinimized = true;
            if (youtubeKeyboardVisible) {
                hideMiniVisorOverlay();
                container.setVisibility(View.GONE);
                lastYtVisible = false;
                return;
            }
        } else if (!youtubePlayerMinimized) {
            hideMiniVisorOverlay();
            return;
        }

        int contentW = contentFrame.getWidth();
        int contentH = contentFrame.getHeight();
        int padL = contentFrame.getPaddingLeft();
        int padT = contentFrame.getPaddingTop();
        int padR = contentFrame.getPaddingRight();
        int padB = contentFrame.getPaddingBottom();
        int innerW = contentW - padL - padR;
        int innerH = contentH - padT - padB;
        if (innerW <= 0 || innerH <= 0) {
            contentFrame.post(() -> {
                if (youtubePlayerContainer != null && !youtubePipActive && (isYouTubeBrowserVisible() || youtubePlayerMinimized)) {
                    positionMiniVisorAndPlayer(activity, contentFrame);
                }
            });
            return;
        }
        ensureMiniVisorOverlayCreated(activity, contentFrame);
        FrameLayout visor = youtubeMiniVisorOverlay;
        if (visor == null) return;

        float density = activity.getResources().getDisplayMetrics().density;
        int rightMargin = (int) Math.round(10 * density);
        int maxVisorW = (int) Math.round(520 * density);
        int visorW = Math.max(220, Math.min(innerW - rightMargin, maxVisorW));
        int visorH = (int) Math.round(76 * density);
        int visorLeft = 0;

        int rawNavBottom = browserVis ? youtubeBrowserNavBottomPx : resolveNavBarFallbackPx(activity);
        int effectiveNavBottom = Math.max(0, rawNavBottom - padB);
        int minBottom = (int) Math.round(16 * density) + effectiveNavBottom;
        int maxBottom = Math.max(minBottom, innerH - visorH - (int) Math.round(72 * density));
        int bottomPx = youtubeMiniVisorBottomPx >= 0
            ? Math.max(minBottom, Math.min(maxBottom, youtubeMiniVisorBottomPx))
            : minBottom;
        youtubeMiniVisorBottomPx = bottomPx;
        int visorTop = Math.max(0, Math.min(Math.max(0, innerH - visorH), innerH - bottomPx - visorH));

        int innerPad = (int) Math.round(4 * density);
        int videoLeftPad = (int) Math.round(12 * density);
        int videoH = Math.max(1, visorH - innerPad * 2);
        int minControlsW = (int) Math.round(148 * density);
        int maxVideoW = Math.max((int) Math.round(80 * density), visorW - videoLeftPad - innerPad - minControlsW);
        int videoW = Math.min(maxVideoW, (int) Math.round(videoH * 16.0d / 9.0d));
        int videoLeft = visorLeft + videoLeftPad;
        int videoTop = visorTop + innerPad;

        if (youtubeMiniVideoSpacer != null) {
            ViewGroup.LayoutParams spLp = youtubeMiniVideoSpacer.getLayoutParams();
            int targetSpacerW = (videoLeft - visorLeft) + videoW;
            if (spLp != null && spLp.width != targetSpacerW) {
                spLp.width = targetSpacerW;
                youtubeMiniVideoSpacer.setLayoutParams(spLp);
            }
        }

        boolean geomChanged = visor.getVisibility() != View.VISIBLE
            || container.getVisibility() != View.VISIBLE
            || visor.getParent() != contentFrame
            || container.getParent() != contentFrame
            || visorW != youtubeLastVisorW
            || visorH != youtubeLastVisorH
            || visorLeft != youtubeLastVisorLeft
            || visorTop != youtubeLastVisorTop
            || videoLeft != lastYtPxLeft
            || videoTop != lastYtPxTop
            || videoW != lastYtPxWidth
            || videoH != lastYtPxHeight;

        updateMiniVisorPlayPauseIcon();

        if (geomChanged) {
            FrameLayout.LayoutParams visorLp = new FrameLayout.LayoutParams(visorW, visorH);
            visorLp.gravity = Gravity.TOP | Gravity.START;
            visorLp.leftMargin = visorLeft;
            visorLp.topMargin = visorTop;
            visor.setLayoutParams(visorLp);
            visor.setElevation(18f * density);
            visor.setAlpha(1f);
            visor.setVisibility(View.VISIBLE);
            visor.requestLayout();

            FrameLayout.LayoutParams playerLp = new FrameLayout.LayoutParams(videoW, videoH);
            playerLp.gravity = Gravity.TOP | Gravity.START;
            playerLp.leftMargin = videoLeft;
            playerLp.topMargin = videoTop;
            container.setLayoutParams(playerLp);
            container.setElevation(22f * density);
            container.setAlpha(1f);
            container.setVisibility(View.VISIBLE);
            container.requestLayout();
            applyCornerOutline(container, activity, 0.0d);
            if (youtubeCornerMaskView != null) {
                youtubeCornerMaskView.setVisibility(View.VISIBLE);
                youtubeCornerMaskView.bringToFront();
                youtubeCornerMaskView.invalidate();
            }
            visor.bringToFront();
            container.bringToFront();
            youtubeLastVisorW = visorW;
            youtubeLastVisorH = visorH;
            youtubeLastVisorLeft = visorLeft;
            youtubeLastVisorTop = visorTop;
            lastYtPxLeft = videoLeft;
            lastYtPxTop = videoTop;
            lastYtPxWidth = videoW;
            lastYtPxHeight = videoH;
            lastYtVisible = true;
            lastYtMinimized = true;
            youtubeLastMiniBottomSavedPx = bottomPx;
        } else {
            visor.bringToFront();
            container.bringToFront();
            if (youtubeCornerMaskView != null) {
                youtubeCornerMaskView.setVisibility(View.VISIBLE);
                youtubeCornerMaskView.bringToFront();
            }
        }
        if (youtubePlayerWebView != null) {
            youtubePlayerWebView.setVisibility(View.VISIBLE);
            youtubePlayerWebView.onResume();
            youtubePlayerWebView.postInvalidateOnAnimation();
        }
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

    private static boolean isYouTubeLibraryOrPlaylistUri(Uri uri) {
        return false;
    }

    private static boolean isYouTubeWatchOnlyUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.trim().isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            if (!host.endsWith("youtube.com") && !host.equals("youtu.be") && !host.equals("www.youtu.be")) {
                return false;
            }
            String path = uri.getPath() != null ? uri.getPath().toLowerCase(Locale.ROOT) : "";
            return ("/watch".equals(path) && uri.getQueryParameter("v") != null)
                || path.startsWith("/watch/")
                || path.startsWith("/live/")
                || host.equals("youtu.be")
                || host.equals("www.youtu.be");
        } catch (Exception ignored) {
            return false;
        }
    }

    private static void injectYouTubeShortsBlocker(WebView wv) {
        if (wv == null) return;
        String js = "(function(){"
            + "window.__heYtPauseAllMedia=function(){"
            + "var els=document.querySelectorAll('video,audio');"
            + "for(var i=0;i<els.length;i++){try{els[i].pause();els[i].muted=true;}catch(e){}}"
            + "};"
            + "window.__heYtSetOverlayActive=function(active){"
            + "window.__heYtOverlayActive=!!active;"
            + "if(active){window.__heYtPauseAllMedia();}"
            + "else{var els=document.querySelectorAll('video,audio');for(var i=0;i<els.length;i++){try{els[i].muted=false;}catch(e){}}}"
            + "};"
            + "if(!window.__heYtMediaGuarded){window.__heYtMediaGuarded=true;"
            + "var origPlay=HTMLMediaElement.prototype.play;"
            + "HTMLMediaElement.prototype.play=function(){"
            + "if(window.__heYtOverlayActive){try{this.pause();this.muted=true;}catch(e){}return Promise.resolve();}"
            + "return origPlay.apply(this,arguments);"
            + "};"
            + "}"
            + "var isShortsHref=function(h){if(!h)return false;try{var u=new URL(h,location.href);var p=(u.pathname||'').toLowerCase();return p==='/shorts'||p.indexOf('/shorts/')===0;}catch(e){return (''+h).toLowerCase().indexOf('/shorts')!==-1;}};"
            + "var isBlockedLibraryOrPlaylistHref=function(h){return false;};"
            + "var styleId='he-block-shorts-style';"
            + "if(!document.getElementById(styleId)){"
            + "var st=document.createElement('style');st.id=styleId;"
            + "st.textContent='a[href^=\\\"/shorts\\\"],a[href*=\\\"/shorts/\\\"],ytm-reel-shelf-renderer,ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]{pointer-events:none!important;opacity:0.25!important;}ytm-reel-shelf-renderer,ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts]{display:none!important;}';"
            + "if(document.head)document.head.appendChild(st);"
            + "}"
            + "if(!document.getElementById('he-no-scrollbar')){"
            + "var st=document.createElement('style');st.id='he-no-scrollbar';"
            + "st.textContent='html,body,*{scrollbar-width:none!important;-ms-overflow-style:none!important;}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important;background:transparent!important;}';"
            + "(document.head||document.documentElement).appendChild(st);}"
            + "if(!document.getElementById('he-clean-thumbs')){"
            + "var stT=document.createElement('style');stT.id='he-clean-thumbs';"
            + "stT.textContent='ytm-thumbnail-cover,.video-thumbnail-container-large,.video-thumbnail-container-compact,.video-thumbnail-container-vertical,.media-item-thumbnail-container,ytd-thumbnail,#thumbnail,.yt-thumbnail-view-model__image,.video-thumbnail-bg,.ytm-thumbnail-overlay-bottom-group~div{background:transparent!important;background-color:transparent!important;border:0!important;box-shadow:none!important;}.video-thumbnail-bg{display:none!important;}ytm-thumbnail-cover img,.video-thumbnail-container-large img,.video-thumbnail-container-compact img,.video-thumbnail-container-vertical img,.media-item-thumbnail-container img,.video-thumbnail-img,ytd-thumbnail img,.yt-thumbnail-view-model__image img{object-fit:contain!important;background:transparent!important;background-color:transparent!important;}';"
            + "(document.head||document.documentElement).appendChild(stT);}"
            + "if(!document.getElementById('he-no-tap-highlight')){"
            + "var st2=document.createElement('style');st2.id='he-no-tap-highlight';"
            + "st2.textContent='*:not(input):not(textarea):not([contenteditable=\\\"true\\\"]){-webkit-tap-highlight-color:transparent!important;-webkit-touch-callout:none!important;-webkit-user-select:none!important;user-select:none!important;}input,textarea,[contenteditable=\\\"true\\\"]{-webkit-user-select:text!important;user-select:text!important;pointer-events:auto!important;touch-action:auto!important;}';"
            + "(document.head||document.documentElement).appendChild(st2);}"
            + "var disableItems=function(){"
            + "var items=document.querySelectorAll('ytm-pivot-bar-item-renderer,ytd-guide-entry-renderer,ytd-mini-guide-entry-renderer,a,button');"
            + "for(var i=0;i<items.length;i++){"
            + "var el=items[i];var href=el.getAttribute&&el.getAttribute('href');"
            + "var txt=(el.textContent||'').trim().toLowerCase();"
            + "var lbl=(el.getAttribute&&el.getAttribute('aria-label')||'').toLowerCase();"
            + "var tag=(el.tagName||'').toUpperCase();"
            + "var isPivot=tag.indexOf('PIVOT-BAR-ITEM')!==-1;"
            + "if(isShortsHref(href)||txt==='shorts'||lbl==='shorts'||(isPivot&&txt.indexOf('shorts')!==-1)){"
            + "el.style.pointerEvents='none';el.style.opacity='0.3';el.setAttribute('aria-disabled','true');el.setAttribute('data-he-shorts-disabled','true');"
            + "}}};"
            + "window.__heApplyShortsBlock=disableItems;"
            + "var extractVideoUrl=function(h){if(!h)return null;try{var u=new URL(h,location.href);var host=(u.hostname||'').toLowerCase();var path=(u.pathname||'').toLowerCase();if(host!=='youtube.com'&&!host.endsWith('.youtube.com')&&host!=='youtu.be'&&host!=='www.youtu.be')return null;if(path==='/shorts'||path.indexOf('/shorts/')===0)return null;if(host==='youtu.be'||host==='www.youtu.be'){var id=(u.pathname.charAt(0)==='/'?u.pathname.slice(1):u.pathname).split('/')[0];if(id&&id.length>=6)return 'https://www.youtube.com/watch?v='+encodeURIComponent(id);}if(path==='/watch'&&u.searchParams.get('v'))return 'https://www.youtube.com/watch?v='+encodeURIComponent(u.searchParams.get('v'));if(path==='/playlist'){var vId=u.searchParams.get('v');if(vId)return 'https://www.youtube.com/watch?v='+encodeURIComponent(vId);return null;}if(path.indexOf('/live/')===0){var lid=path.replace('/live/','').split('/')[0];if(lid&&lid.length>=6)return 'https://www.youtube.com/watch?v='+encodeURIComponent(lid);}return null;}catch(e){return null;}};"
            + "var isPlaylistHref=function(h){if(!h)return false;try{var u=new URL(h,location.href);var path=(u.pathname||'').toLowerCase();return (path==='/playlist'||path.indexOf('/playlist/')===0)&&!u.searchParams.get('v');}catch(e){return false;}};"
            + "var pickVideoTitle=function(el){if(!el)return '';var lbl=el.getAttribute&&(el.getAttribute('aria-label')||el.getAttribute('title'));if(lbl&&lbl.trim())return lbl.trim().slice(0,140);var hd=el.querySelector&&el.querySelector('h1,h2,h3,h4,.media-item-headline,.yt-core-attributed-string');if(hd&&hd.textContent&&hd.textContent.trim())return hd.textContent.trim().slice(0,140);var card=el.closest&&el.closest('ytm-video-with-context-renderer,ytm-compact-video-renderer,ytm-media-item,yt-lockup-view-model,ytd-video-renderer,ytd-rich-item-renderer,ytd-grid-video-renderer,ytd-compact-video-renderer');if(card){var chd=card.querySelector('h1,h2,h3,h4,.media-item-headline');if(chd&&chd.textContent&&chd.textContent.trim())return chd.textContent.trim().slice(0,140);}return '';};"
            + "var hasPlayableVideoId=function(vUrl){if(!vUrl)return false;try{var u=new URL(vUrl,location.href);return !!u.searchParams.get('v');}catch(e){return /[?&]v=/.test(vUrl);}};"
            + "var notifyVideo=function(vUrl,title){if(!vUrl||isPlaylistHref(vUrl)||!hasPlayableVideoId(vUrl))return false;try{window.__heYtSetOverlayActive(true);}catch(e){}try{if(window.HeYouTubeBrowserBridge&&typeof window.HeYouTubeBrowserBridge.onVideoSelected==='function'){window.HeYouTubeBrowserBridge.onVideoSelected(vUrl,title||'');return true;}}catch(e){}try{window.__heYtSetOverlayActive(false);}catch(e){}return false;};"
            + "var collectPathNodes=function(e){var out=[];if(e.composedPath){try{var cp=e.composedPath();for(var i=0;i<cp.length;i++){if(cp[i]&&cp[i].getAttribute)out.push(cp[i]);}}catch(err){}}var t=e.target;while(t&&t!==document){if(t.getAttribute&&out.indexOf(t)===-1)out.push(t);t=t.parentNode||t.host;}return out;};"
            + "var VIDEO_CARD_TAGS={'YTM-VIDEO-WITH-CONTEXT-RENDERER':1,'YTM-COMPACT-VIDEO-RENDERER':1,'YTM-PLAYLIST-VIDEO-RENDERER':1,'YTM-GRID-VIDEO-RENDERER':1,'YTM-RICH-ITEM-RENDERER':1,'YTM-MEDIA-ITEM':1,'YT-LOCKUP-VIEW-MODEL':1,'YTD-VIDEO-RENDERER':1,'YTD-COMPACT-VIDEO-RENDERER':1,'YTD-GRID-VIDEO-RENDERER':1,'YTD-RICH-ITEM-RENDERER':1,'YTD-PLAYLIST-VIDEO-RENDERER':1,'YTM-COMPACT-PLAYLIST-RENDERER':1,'YTM-PLAYLIST-RENDERER':1,'YTM-GRID-PLAYLIST-RENDERER':1,'YTM-PLAYLIST-CARD-RENDERER':1,'YTD-PLAYLIST-RENDERER':1};"
            + "var isVideoCardTag=function(tag){if(!tag)return false;return !!VIDEO_CARD_TAGS[tag];};"
            + "var isEditableOrSearch=function(nodes){for(var i=0;i<nodes.length;i++){var n=nodes[i];var tag=(n.tagName||'').toUpperCase();if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||tag==='YTM-SEARCHBOX'||tag==='YTM-SEARCH-BAR-RENDERER'||tag==='YTD-SEARCHBOX'||tag==='YTM-MOBILE-TOPBAR-RENDERER')return true;if(tag==='FORM'&&n.querySelector&&n.querySelector('input'))return true;if(n.isContentEditable)return true;var role=n.getAttribute&&n.getAttribute('role');if(role==='search'||role==='searchbox')return true;var id=(n.id||'').toLowerCase();if(id==='search'||id==='search-input'||id==='search-icon-legacy')return true;var cls=''+(n.className||'');if(cls.indexOf('search')!==-1)return true;}return false;};"
            + "var isNonVideoUiNode=function(n){if(!n)return false;var tag=(n.tagName||'').toUpperCase();if(tag==='YTM-CHIP-CLOUD-CHIP-RENDERER'||tag==='YT-CHIP-CLOUD-CHIP-RENDERER'||tag==='YTM-FEED-FILTER-CHIP-BAR-RENDERER'||tag==='YTM-PIVOT-BAR-ITEM-RENDERER'||tag==='YTM-PIVOT-BAR-RENDERER')return true;var role=n.getAttribute&&n.getAttribute('role');if(role==='tab'||role==='tablist'||role==='menuitem'||role==='option')return true;return false;};"
            + "var downX=0,downY=0,moved=false;"
            + "var findHrefInNodes=function(nodes){if(isEditableOrSearch(nodes))return null;for(var i=0;i<nodes.length;i++){var n=nodes[i];if(isNonVideoUiNode(n))return null;var h=n.getAttribute&&n.getAttribute('href');if(h){if(extractVideoUrl(h))return {node:n,href:h};if(!isPlaylistHref(h))return null;}var tag=(n.tagName||'').toUpperCase();if(n.querySelector&&isVideoCardTag(tag)){var inner=null;var as=n.querySelectorAll('a[href]');for(var k=0;k<as.length;k++){var ah=as[k].getAttribute('href');if(extractVideoUrl(ah)){inner=as[k];break;}}if(inner&&inner.getAttribute('href')){return {node:inner,href:inner.getAttribute('href')};}}}return null;};"
            + "var findPlaylistHrefInNodes=function(nodes){if(isEditableOrSearch(nodes))return null;for(var i=0;i<nodes.length;i++){var n=nodes[i];if(isNonVideoUiNode(n))return null;var h=n.getAttribute&&n.getAttribute('href');if(h&&isPlaylistHref(h))return {node:n,href:h};var tag=(n.tagName||'').toUpperCase();if(n.querySelector&&isVideoCardTag(tag)){var as=n.querySelectorAll('a[href]');for(var k=0;k<as.length;k++){var ah=as[k].getAttribute('href');if(isPlaylistHref(ah))return {node:as[k],href:ah};}}}return null;};"
            + "var resolveAndPlayFirstPlaylistVideo=function(plHref,title){try{var absUrl=new URL(plHref,location.href).href;fetch(absUrl,{credentials:'include'}).then(function(r){return r.text();}).then(function(html){var r1=new RegExp('playlistVideoRenderer[^A-Za-z0-9_]+videoId[^A-Za-z0-9_]+([A-Za-z0-9_-]{11})');var r2=new RegExp('watch[?]v=([A-Za-z0-9_-]{11})(?:&amp;|&|\\\\u0026)list=');var r3=new RegExp('videoId[^A-Za-z0-9_]+([A-Za-z0-9_-]{11})');var m=html.match(r1)||html.match(r2)||html.match(r3);if(m&&m[1]){notifyVideo('https://www.youtube.com/watch?v='+m[1],title||'');}else{location.href=absUrl;}}).catch(function(){location.href=absUrl;});}catch(e){}};"
            + "var evNames=['click','auxclick','touchstart','touchmove','touchend','pointerdown','pointermove','pointerup','mousedown','mouseup','contextmenu'];"
            + "var attachTouchInterceptor=function(){"
            + "if(window.__heYtBlockEv){for(var j=0;j<evNames.length;j++){try{window.removeEventListener(evNames[j],window.__heYtBlockEv,true);document.removeEventListener(evNames[j],window.__heYtBlockEv,true);}catch(err){}}}"
            + "var blockEv=function(e){"
            + "if(e.__heYtProcessed)return;e.__heYtProcessed=true;"
            + "var earlyNodes=collectPathNodes(e);"
            + "if(isEditableOrSearch(earlyNodes)){return;}"
            + "if(e.type==='contextmenu'){var cNodes=collectPathNodes(e);var cFound=findHrefInNodes(cNodes);if(cFound&&extractVideoUrl(cFound.href)){e.preventDefault();e.stopPropagation();return false;}return;}"
            + "if(e.type==='touchstart'||e.type==='pointerdown'||e.type==='mousedown'){var pt=e.touches&&e.touches[0]?e.touches[0]:e;downX=pt.clientX||0;downY=pt.clientY||0;moved=false;}"
            + "if(e.type==='touchmove'||e.type==='pointermove'){var mp=e.touches&&e.touches[0]?e.touches[0]:e;if(Math.abs((mp.clientX||0)-downX)>14||Math.abs((mp.clientY||0)-downY)>14)moved=true;return;}"
            + "var nodes=collectPathNodes(e);"
            + "for(var i=0;i<nodes.length;i++){var nd=nodes[i];if(nd.getAttribute&&nd.getAttribute('data-he-shorts-disabled')==='true'){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();return false;}var sh=nd.getAttribute&&nd.getAttribute('href');if(isShortsHref(sh)||isBlockedLibraryOrPlaylistHref(sh)){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();return false;}}"
            + "if(window.__heYtOverlayActive&&(e.type==='click'||e.type==='touchend'||e.type==='pointerup'||e.type==='mouseup')){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();return false;}"
            + "if(e.type==='click'||e.type==='auxclick'||((e.type==='touchend'||e.type==='pointerup'||e.type==='mouseup')&&!moved)){"
            + "var found=findHrefInNodes(nodes);"
            + "if(found){var vUrl=extractVideoUrl(found.href);if(vUrl){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();if(!window.__heYtOverlayActive){notifyVideo(vUrl,pickVideoTitle(found.node));}return false;}}"
            + "var plFound=findPlaylistHrefInNodes(nodes);"
            + "if(plFound){e.preventDefault();e.stopPropagation();if(e.stopImmediatePropagation)e.stopImmediatePropagation();if(!window.__heYtOverlayActive){resolveAndPlayFirstPlaylistVideo(plFound.href,pickVideoTitle(plFound.node));}return false;}"
            + "}"
            + "};"
            + "window.__heYtBlockEv=blockEv;"
            + "for(var j=0;j<evNames.length;j++){window.addEventListener(evNames[j],blockEv,true);document.addEventListener(evNames[j],blockEv,true);}"
            + "};"
            + "window.__heYtReinitTouch=function(){try{disableItems();}catch(e){}attachTouchInterceptor();};"
            + "window.__heYtReinitTouch();"
            + "if(!window.__heYtHistoryGuarded){window.__heYtHistoryGuarded=true;"
            + "var origPush=history.pushState;history.pushState=function(state,title,url){var vUrl=url?extractVideoUrl(''+url):null;if(vUrl&&notifyVideo(vUrl,title||document.title||''))return;setTimeout(function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},60);return origPush.apply(this,arguments);};"
            + "var origReplace=history.replaceState;history.replaceState=function(state,title,url){var vUrl=url?extractVideoUrl(''+url):null;if(vUrl&&notifyVideo(vUrl,title||document.title||''))return;setTimeout(function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},60);return origReplace.apply(this,arguments);};"
            + "document.addEventListener('yt-navigate-start',function(ev){try{var dest=ev&&ev.detail&&ev.detail.url?''+ev.detail.url:'';var vUrl=extractVideoUrl(dest);if(vUrl){ev.preventDefault();ev.stopPropagation();notifyVideo(vUrl,document.title||'');}}catch(e){}},true);"
            + "document.addEventListener('yt-navigate-finish',function(){setTimeout(function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},60);},true);"
            + "document.addEventListener('yt-page-data-updated',function(){setTimeout(function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},60);},true);"
            + "window.addEventListener('pageshow',function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},true);"
            + "window.addEventListener('popstate',function(){setTimeout(function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},60);},true);"
            + "document.addEventListener('visibilitychange',function(){if(!document.hidden){window.__heYtReinitTouch&&window.__heYtReinitTouch();}},true);"
            + "if(window.navigation&&window.navigation.addEventListener){try{window.navigation.addEventListener('navigate',function(ev){try{var dest=ev&&ev.destination&&ev.destination.url?''+ev.destination.url:'';var vUrl=extractVideoUrl(dest);if(vUrl){ev.preventDefault();ev.stopPropagation();notifyVideo(vUrl,document.title||'');}else{setTimeout(function(){window.__heYtReinitTouch&&window.__heYtReinitTouch();},80);}}catch(e){}});}catch(e){}}"
            + "}"
            + "if(!window.__heYtObs){var pending=false;window.__heYtObs=new MutationObserver(function(){if(pending)return;pending=true;setTimeout(function(){pending=false;disableItems();},250);});"
            + "if(document.documentElement)window.__heYtObs.observe(document.documentElement,{childList:true,subtree:true});}"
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

                FrameLayout contentFrame = activity.findViewById(android.R.id.content);
                if (contentFrame == null) {
                    JSObject res = new JSObject();
                    res.put("opened", false);
                    call.resolve(res);
                    return;
                }
                Window window = activity.getWindow();
                if (window != null) {
                    if (!youtubeSavedBarColors) {
                        youtubePrevStatusBarColor = window.getStatusBarColor();
                        youtubePrevNavBarColor = window.getNavigationBarColor();
                        youtubeSavedBarColors = true;
                    }
                    if (!youtubeSavedSoftInputMode) {
                        youtubePrevSoftInputMode = window.getAttributes().softInputMode;
                        youtubeSavedSoftInputMode = true;
                    }
                    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING);
                    window.setStatusBarColor(Color.parseColor("#0F0F0F"));
                    window.setNavigationBarColor(Color.parseColor("#0F0F0F"));
                    WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
                    ctrl.setAppearanceLightStatusBars(false);
                }
                youtubeKeyboardVisible = false;

                float density = activity.getResources().getDisplayMetrics().density;
                int padH = (int) (10 * density);
                int baseExtraTop = (int) (10 * density);
                int padBottom = (int) (6 * density);
                int btnSize = (int) (48 * density);
                int arrowSize = (int) (24 * density);
                int arrowPad = (btnSize - arrowSize) / 2;

                FrameLayout dialogRoot = new FrameLayout(activity);
                dialogRoot.setBackgroundColor(Color.parseColor("#0F0F0F"));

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

                // Botão de início: ícone da casinha já existente no H, fundo transparente e sem borda
                ImageButton backBtn = new ImageButton(activity);
                backBtn.setContentDescription("Início");
                backBtn.setScaleType(ImageView.ScaleType.FIT_CENTER);
                backBtn.setPadding(arrowPad, arrowPad, arrowPad, arrowPad);
                backBtn.setImageDrawable(createHomeDrawable(density, Color.parseColor("#5C94FF")));
                backBtn.setBackgroundColor(Color.TRANSPARENT);
                backBtn.setOnClickListener(v -> dismissYouTubeDialogInternal("user_back", true));
                topBar.addView(backBtn, new LinearLayout.LayoutParams(btnSize, btnSize));

                // Ajusta a seta para respeitar área segura / barra de status, teclado e recorte da tela
                ViewCompat.setOnApplyWindowInsetsListener(dialogRoot, (v, insets) -> {
                    Insets bars = insets.getInsets(WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout());
                    int topInset = bars.top > 0 ? bars.top : resolveStatusBarFallbackPx(activity);
                    topBar.setPadding(padH, topInset + baseExtraTop, padH, padBottom);
                    Insets nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars());
                    Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                    boolean imeOpen = ime.bottom > Math.max(nav.bottom + (int) (24 * density), (int) (120 * density));
                    youtubeKeyboardVisible = imeOpen;
                    youtubeBrowserNavBottomPx = nav.bottom;
                    int rawBottom = Math.max(nav.bottom, ime.bottom);
                    int containerH = contentFrame.getHeight();
                    int maxSafeBottom = containerH > 0
                        ? Math.max(nav.bottom, containerH - (int) (180 * density))
                        : rawBottom;
                    int clampedBottom = Math.min(rawBottom, maxSafeBottom);
                    root.setPadding(bars.left, 0, bars.right, clampedBottom);
                    if ((isYouTubeBrowserVisible() || youtubePlayerMinimized) && youtubePlayerContainer != null && !youtubePipActive) {
                        positionMiniVisorAndPlayer(activity, contentFrame);
                    }
                    return insets;
                });

                WebView wv = new WebView(activity);
                wv.setVisibility(View.VISIBLE);
                wv.setBackgroundColor(Color.parseColor("#0F0F0F"));
                wv.setVerticalScrollBarEnabled(false);
                wv.setHorizontalScrollBarEnabled(false);
                wv.setScrollbarFadingEnabled(true);
                wv.setScrollBarSize(0);
                wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
                wv.setLongClickable(false);
                wv.setHapticFeedbackEnabled(false);
                wv.setOnLongClickListener(v -> true);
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

                wv.addJavascriptInterface(new YouTubeBrowserJsBridge(), "HeYouTubeBrowserBridge");
                wv.setWebChromeClient(new WebChromeClient());
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageStarted(WebView view, String url, Bitmap favicon) {
                        super.onPageStarted(view, url, favicon);
                        injectYouTubeShortsBlocker(view);
                        youtubeOverlayHandler.postDelayed(() -> {
                            if (youtubeWebView == view) {
                                injectYouTubeShortsBlocker(view);
                            }
                        }, 350L);
                    }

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
                                Uri parsedUri = Uri.parse(url);
                                if (isYouTubeShortsUri(parsedUri) || isYouTubeLibraryOrPlaylistUri(parsedUri)) {
                                    view.loadUrl("https://www.youtube.com/");
                                    return;
                                }
                            } catch (Exception ignored) {
                            }
                            injectYouTubeShortsBlocker(view);
                            if (isYouTubeWatchOnlyUrl(url)) {
                                try {
                                    view.evaluateJavascript("window.__heYtSetOverlayActive && window.__heYtSetOverlayActive(true);", null);
                                } catch (Exception ignored) {
                                }
                                if (!youtubeAuthOverlayVisible) {
                                    checkYouTubeVideoSelectedUrl(url, view.getTitle(), true);
                                }
                                view.stopLoading();
                                if (view.canGoBack()) {
                                    view.goBack();
                                } else {
                                    view.loadUrl("https://www.youtube.com/");
                                }
                            }
                        }
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        CookieManager.getInstance().flush();
                        injectYouTubeShortsBlocker(view);
                        if (url != null && isYouTubeWatchOnlyUrl(url)) {
                            if (!youtubeAuthOverlayVisible) {
                                checkYouTubeVideoSelectedUrl(url, view.getTitle(), true);
                            }
                            view.stopLoading();
                            if (view.canGoBack()) {
                                view.goBack();
                            } else {
                                view.loadUrl("https://www.youtube.com/");
                            }
                        }
                    }

                    @Override
                    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                        if (view == youtubeWebView) {
                            dismissYouTubeDialogInternal("reopen", false);
                        }
                        return true;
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

                dialogRoot.addView(root, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));

                FrameLayout authOverlay = buildYouTubeAuthOverlayView(activity, density);
                dialogRoot.addView(authOverlay, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));

                dialogRoot.setClickable(false);
                dialogRoot.setFocusable(false);
                dialogRoot.setFocusableInTouchMode(false);
                dialogRoot.setElevation(10f * density);
                wv.setFocusable(true);
                wv.setFocusableInTouchMode(true);
                wv.setOnKeyListener((v, keyCode, event) -> {
                    if (keyCode == KeyEvent.KEYCODE_BACK && event.getAction() == KeyEvent.ACTION_UP) {
                        if (youtubeAuthOverlayVisible) {
                            hideYouTubeAuthOverlayAndNotify("cancel");
                            return true;
                        }
                        if (youtubeWebView != null && youtubeWebView.canGoBack()) {
                            youtubeWebView.goBack();
                            return true;
                        }
                        dismissYouTubeDialogInternal("user_back", true);
                        return true;
                    }
                    return false;
                });

                youtubeBrowserContainer = dialogRoot;
                youtubeWebView = wv;
                youtubeAuthOverlay = authOverlay;
                youtubeAuthOverlayVisible = false;
                youtubeNavigatedForVideo = false;
                contentFrame.addView(dialogRoot, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));
                dialogRoot.bringToFront();
                wv.requestFocus();
                ViewCompat.requestApplyInsets(dialogRoot);
                if (youtubePlayerContainer != null && !youtubePipActive) {
                    youtubePlayerMinimized = true;
                    positionMiniVisorAndPlayer(activity, contentFrame);
                }
                String safeStartUrl = (startUrl != null && !startUrl.isEmpty()) ? startUrl : "https://www.youtube.com/";
                try {
                    if (isYouTubeShortsUri(Uri.parse(safeStartUrl))) {
                        safeStartUrl = "https://www.youtube.com/";
                    }
                } catch (Exception ignored) {
                    safeStartUrl = "https://www.youtube.com/";
                }
                wv.loadUrl(safeStartUrl);
                injectYouTubeShortsBlocker(wv);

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

    private final class YouTubeBrowserJsBridge {
        @JavascriptInterface
        public void onVideoSelected(final String rawUrl, final String rawTitle) {
            Activity activity = getActivity();
            if (activity == null) return;
            activity.runOnUiThread(() -> {
                if (youtubeAuthOverlayVisible) return;
                checkYouTubeVideoSelectedUrl(rawUrl, rawTitle, false);
            });
        }
    }

    private FrameLayout buildYouTubeAuthOverlayView(Activity activity, float density) {
        FrameLayout overlay = new FrameLayout(activity);
        overlay.setBackgroundColor(Color.parseColor("#B3000000"));
        overlay.setClickable(true);
        overlay.setFocusable(true);
        overlay.setVisibility(View.GONE);

        int maxCardW = (int) (384 * density);
        int screenW = activity.getResources().getDisplayMetrics().widthPixels;
        int marginH = (int) (20 * density);
        int cardW = Math.min(Math.max((int) (260 * density), screenW - (marginH * 2)), maxCardW);

        FrameLayout card = new FrameLayout(activity);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#11141B"));
        cardBg.setCornerRadius(24f * density);
        cardBg.setStroke(Math.max(1, (int) density), Color.parseColor("#1AFFFFFF"));
        card.setBackground(cardBg);

        // Seta para voltar no canto superior esquerdo dentro do pop-up, sem fundo próprio
        int btnSize = (int) (48 * density);
        int arrowSize = (int) (22 * density);
        int arrowPad = (btnSize - arrowSize) / 2;
        ImageButton backArrow = new ImageButton(activity);
        backArrow.setContentDescription("Voltar");
        backArrow.setScaleType(ImageView.ScaleType.FIT_CENTER);
        backArrow.setPadding(arrowPad, arrowPad, arrowPad, arrowPad);
        backArrow.setImageDrawable(createBackArrowDrawable(density, Color.parseColor("#5C94FF")));
        backArrow.setBackgroundColor(Color.TRANSPARENT);
        backArrow.setOnClickListener(v -> hideYouTubeAuthOverlayAndNotify("back"));
        FrameLayout.LayoutParams arrowLp = new FrameLayout.LayoutParams(btnSize, btnSize);
        arrowLp.gravity = Gravity.TOP | Gravity.START;
        arrowLp.leftMargin = (int) (10 * density);
        arrowLp.topMargin = (int) (10 * density);
        card.addView(backArrow, arrowLp);

        LinearLayout body = new LinearLayout(activity);
        body.setOrientation(LinearLayout.VERTICAL);
        body.setGravity(Gravity.CENTER_HORIZONTAL);
        body.setPadding((int) (24 * density), (int) (48 * density), (int) (24 * density), (int) (24 * density));

        TextView label = new TextView(activity);
        label.setText("Aguardando Confirmação");
        label.setTextColor(Color.parseColor("#5C94FF"));
        label.setTextSize(16f);
        label.setTypeface(Typeface.DEFAULT_BOLD);
        label.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams labelLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        labelLp.bottomMargin = (int) (20 * density);
        body.addView(label, labelLp);

        // Espaço de altura fixa (48dp): impede o pop-up e o background de aumentarem de tamanho
        FrameLayout actionSlot = new FrameLayout(activity);
        int slotHeight = (int) (48 * density);
        LinearLayout.LayoutParams slotLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            slotHeight
        );
        slotLp.bottomMargin = (int) (10 * density);

        FrameLayout progressTrack = new FrameLayout(activity);
        GradientDrawable trackBg = new GradientDrawable();
        trackBg.setColor(Color.parseColor("#14FFFFFF"));
        trackBg.setCornerRadius(3f * density);
        progressTrack.setBackground(trackBg);
        FrameLayout.LayoutParams trackLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            Math.max(4, (int) (6 * density))
        );
        trackLp.gravity = Gravity.CENTER_VERTICAL;

        View progressFill = new View(activity);
        GradientDrawable fillBg = new GradientDrawable();
        fillBg.setColor(Color.parseColor("#5C94FF"));
        fillBg.setCornerRadius(3f * density);
        progressFill.setBackground(fillBg);
        progressFill.setPivotX(0f);
        progressTrack.addView(progressFill, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        actionSlot.addView(progressTrack, trackLp);

        TextView retryBtn = new TextView(activity);
        retryBtn.setText("Tente novamente");
        retryBtn.setTextColor(Color.parseColor("#070A10"));
        retryBtn.setTextSize(14f);
        retryBtn.setTypeface(Typeface.DEFAULT_BOLD);
        retryBtn.setGravity(Gravity.CENTER);
        retryBtn.setClickable(true);
        retryBtn.setFocusable(true);
        GradientDrawable retryBg = new GradientDrawable();
        retryBg.setColor(Color.parseColor("#5C94FF"));
        retryBg.setCornerRadius(12f * density);
        retryBtn.setBackground(retryBg);
        retryBtn.setVisibility(View.GONE);
        retryBtn.setOnClickListener(v -> {
            JSObject payload = new JSObject();
            payload.put("action", "retry");
            notifyListeners("youtubeAuthOverlayAction", payload, true);
        });
        actionSlot.addView(retryBtn, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        body.addView(actionSlot, slotLp);

        TextView cancelBtn = new TextView(activity);
        cancelBtn.setText("Cancelar solicitação");
        cancelBtn.setTextColor(Color.parseColor("#E2E6EF"));
        cancelBtn.setTextSize(12f);
        cancelBtn.setTypeface(Typeface.DEFAULT_BOLD);
        cancelBtn.setGravity(Gravity.CENTER);
        cancelBtn.setClickable(true);
        cancelBtn.setFocusable(true);
        GradientDrawable cancelBg = new GradientDrawable();
        cancelBg.setColor(Color.parseColor("#171B24"));
        cancelBg.setCornerRadius(12f * density);
        cancelBg.setStroke(Math.max(1, (int) density), Color.parseColor("#1AFFFFFF"));
        cancelBtn.setBackground(cancelBg);
        cancelBtn.setOnClickListener(v -> hideYouTubeAuthOverlayAndNotify("cancel"));
        body.addView(cancelBtn, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            (int) (48 * density)
        ));

        card.addView(body, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
            cardW,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cardLp.gravity = Gravity.CENTER;
        overlay.addView(card, cardLp);

        youtubeAuthTitleView = label;
        youtubeAuthProgressTrack = progressTrack;
        youtubeAuthProgressFill = progressFill;
        youtubeAuthRetryBtn = retryBtn;
        return overlay;
    }

    private void cancelYouTubeAuthAnimator() {
        ValueAnimator anim = youtubeAuthAnimator;
        youtubeAuthAnimator = null;
        if (anim != null) {
            try {
                anim.cancel();
            } catch (Exception ignored) {
            }
        }
    }

    private void applyYouTubeAuthOverlayState(String state, long remainingMs, long totalMs) {
        FrameLayout overlay = youtubeAuthOverlay;
        if (overlay == null) return;
        if ("hidden".equals(state) || "expired".equals(state) || "error".equals(state)) {
            cancelYouTubeAuthAnimator();
            overlay.setVisibility(View.GONE);
            youtubeAuthOverlayVisible = false;
            youtubeVideoEmitted = false;
            youtubeNavigatedForVideo = false;
            if (youtubeWebView != null) {
                try {
                    youtubeWebView.evaluateJavascript("window.__heYtSetOverlayActive && window.__heYtSetOverlayActive(false);", null);
                    String currentUrl = youtubeWebView.getUrl();
                    if (isYouTubeWatchOnlyUrl(currentUrl)) {
                        youtubeWebView.stopLoading();
                        if (youtubeWebView.canGoBack()) {
                            youtubeWebView.goBack();
                        } else {
                            youtubeWebView.loadUrl("https://www.youtube.com/");
                        }
                    }
                    injectYouTubeShortsBlocker(youtubeWebView);
                } catch (Exception ignored) {
                }
            }
            return;
        }
        overlay.setVisibility(View.VISIBLE);
        overlay.bringToFront();
        youtubeAuthOverlayVisible = true;
        if (youtubeWebView != null) {
            try {
                youtubeWebView.evaluateJavascript("window.__heYtSetOverlayActive && window.__heYtSetOverlayActive(true);", null);
            } catch (Exception ignored) {
            }
        }
        if (youtubeAuthTitleView != null) {
            if ("rejected".equals(state)) {
                youtubeAuthTitleView.setText("Solicitação recusada");
            } else {
                youtubeAuthTitleView.setText("Aguardando Confirmação");
            }
        }
        if ("waiting_auth".equals(state)) {
            cancelYouTubeAuthAnimator();
            if (youtubeAuthRetryBtn != null) youtubeAuthRetryBtn.setVisibility(View.GONE);
            if (youtubeAuthProgressTrack != null) youtubeAuthProgressTrack.setVisibility(View.VISIBLE);
            long safeTotal = Math.max(1000L, totalMs);
            long safeRemaining = Math.max(0L, Math.min(safeTotal, remainingMs));
            float startScale = (float) safeRemaining / (float) safeTotal;
            View fill = youtubeAuthProgressFill;
            if (fill != null) {
                fill.setPivotX(0f);
                fill.setScaleX(startScale);
                if (safeRemaining > 0L) {
                    ValueAnimator anim = ValueAnimator.ofFloat(startScale, 0f);
                    anim.setDuration(safeRemaining);
                    anim.setInterpolator(new LinearInterpolator());
                    anim.addUpdateListener(a -> {
                        Object val = a.getAnimatedValue();
                        if (val instanceof Float && youtubeAuthProgressFill != null) {
                            youtubeAuthProgressFill.setScaleX((Float) val);
                        }
                    });
                    youtubeAuthAnimator = anim;
                    anim.start();
                }
            }
        } else {
            cancelYouTubeAuthAnimator();
            if (youtubeAuthProgressTrack != null) youtubeAuthProgressTrack.setVisibility(View.GONE);
            if (youtubeAuthRetryBtn != null) youtubeAuthRetryBtn.setVisibility(View.VISIBLE);
        }
    }

    private void hideYouTubeAuthOverlayAndNotify(String action) {
        applyYouTubeAuthOverlayState("hidden", 0L, 30000L);
        JSObject payload = new JSObject();
        payload.put("action", action);
        notifyListeners("youtubeAuthOverlayAction", payload, true);
    }

    @PluginMethod
    public void updateYouTubeAuthOverlay(PluginCall call) {
        String state = call.getString("state", "hidden");
        long remainingMs = call.getInt("remainingMs", 30000);
        long totalMs = call.getInt("totalMs", 30000);
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> applyYouTubeAuthOverlayState(state, remainingMs, totalMs));
        }
        JSObject res = new JSObject();
        res.put("updated", true);
        call.resolve(res);
    }

    private boolean checkYouTubeVideoSelectedUrl(String rawUrl, String pageTitle, boolean fromHistory) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        if (youtubeVideoEmitted && !youtubeAuthOverlayVisible) {
            youtubeVideoEmitted = false;
        }
        if (youtubeVideoEmitted) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String videoId = extractYouTubeVideoIdNative(uri);
            if (videoId != null && !youtubeVideoEmitted) {
                youtubeVideoEmitted = true;
                youtubeNavigatedForVideo = fromHistory;
                if (youtubeWebView != null) {
                    try {
                        youtubeWebView.evaluateJavascript(
                            "document.querySelectorAll('video').forEach(function(v){try{v.pause();}catch(e){}});",
                            null
                        );
                    } catch (Exception ignored) {
                    }
                }
                applyYouTubeAuthOverlayState("waiting_auth", 30000L, 30000L);
                String resolvedVideoUrl = "https://www.youtube.com/watch?v=" + videoId;
                JSObject payload = new JSObject();
                payload.put("videoId", videoId);
                payload.put("videoUrl", resolvedVideoUrl);
                if (pageTitle != null && !pageTitle.trim().isEmpty()) {
                    payload.put("title", pageTitle.replace(" - YouTube", "").trim());
                }
                notifyListeners("youtubeVideoSelected", payload, true);
                return true;
            }
        } catch (Exception ignored) {
        }
        if (!youtubeAuthOverlayVisible && youtubeWebView != null) {
            try {
                youtubeWebView.evaluateJavascript("window.__heYtSetOverlayActive && window.__heYtSetOverlayActive(false);", null);
            } catch (Exception ignored) {
            }
        }
        return false;
    }

    private boolean handleYouTubeNavigationUrl(String rawUrl, String pageTitle) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            Uri uri = Uri.parse(rawUrl);
            String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
            String path = uri.getPath() != null ? uri.getPath() : "";

            // Permite login direto na WebView para salvar os cookies de sessão no app H
            if ("accounts.google.com".equals(host)
                    || "accounts.google.com.br".equals(host)
                    || "accounts.youtube.com".equals(host)
                    || "oauth2.googleapis.com".equals(host)
                    || "myaccount.google.com".equals(host)
                    || (host.endsWith(".youtube.com") && path.startsWith("/signin"))) {
                return false;
            }

            if (isYouTubeShortsUri(uri) || isYouTubeLibraryOrPlaylistUri(uri)) {
                return true;
            }

            if (checkYouTubeVideoSelectedUrl(rawUrl, pageTitle, false)) {
                return true;
            }
            if (isYouTubeWatchOnlyUrl(rawUrl)) {
                if (youtubeWebView != null) {
                    try {
                        youtubeWebView.evaluateJavascript("window.__heYtSetOverlayActive && window.__heYtSetOverlayActive(true);", null);
                    } catch (Exception ignored) {
                    }
                }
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

    private static String extractYouTubeListIdNative(Uri uri) {
        if (uri == null) return null;
        try {
            String rawList = uri.getQueryParameter("list");
            if (rawList == null) return null;
            String clean = rawList.trim();
            return YT_LIST_ID_PATTERN.matcher(clean).matches() ? clean : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static int extractYouTubeListIndexNative(Uri uri) {
        if (uri == null) return -1;
        try {
            String rawIdx = uri.getQueryParameter("index");
            if (rawIdx == null) return -1;
            int idx = Integer.parseInt(rawIdx.trim());
            return (idx >= 1 && idx <= 10000) ? idx : -1;
        } catch (Exception ignored) {
            return -1;
        }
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
        FrameLayout container = youtubeBrowserContainer;
        youtubeBrowserContainer = null;
        if (container != null) {
            try {
                container.setVisibility(View.GONE);
                if (container.getParent() instanceof ViewGroup) {
                    ((ViewGroup) container.getParent()).removeView(container);
                }
                container.removeAllViews();
            } catch (Exception ignored) {
            }
        }
        youtubeBrowserNavBottomPx = 0;
        youtubeKeyboardVisible = false;
        Activity act = getActivity();
        if (act != null) {
            Window w = act.getWindow();
            if (w != null) {
                if (youtubeSavedSoftInputMode) {
                    try {
                        w.setSoftInputMode(youtubePrevSoftInputMode);
                    } catch (Exception ignored) {
                    }
                    youtubeSavedSoftInputMode = false;
                }
                if (youtubeSavedBarColors) {
                    try {
                        w.setStatusBarColor(youtubePrevStatusBarColor);
                        w.setNavigationBarColor(youtubePrevNavBarColor);
                    } catch (Exception ignored) {
                    }
                    youtubeSavedBarColors = false;
                }
            }
        }
        if (youtubePlayerContainer != null) {
            if (youtubePlayerMinimized && !youtubePipActive && youtubePlayerHostVisible && act != null) {
                FrameLayout cfAfter = act.findViewById(android.R.id.content);
                if (cfAfter != null) {
                    youtubeLastVisorLeft = Integer.MIN_VALUE;
                    youtubeLastVisorTop = Integer.MIN_VALUE;
                    youtubeLastVisorW = -1;
                    youtubeLastVisorH = -1;
                    lastYtPxLeft = Integer.MIN_VALUE;
                    lastYtPxTop = Integer.MIN_VALUE;
                    positionMiniVisorAndPlayer(act, cfAfter);
                }
            } else {
                hideMiniVisorOverlay();
                youtubePlayerContainer.setElevation(0f);
                lastYtPxLeft = Integer.MIN_VALUE;
                lastYtPxTop = Integer.MIN_VALUE;
                lastYtPxWidth = Integer.MIN_VALUE;
                lastYtPxHeight = Integer.MIN_VALUE;
                lastYtVisible = false;
                lastYtMinimized = false;
                lastYtCornerRadiusDp = -1.0d;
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
        cancelYouTubeAuthAnimator();
        youtubeAuthOverlay = null;
        youtubeAuthTitleView = null;
        youtubeAuthRetryBtn = null;
        youtubeAuthProgressTrack = null;
        youtubeAuthProgressFill = null;
        youtubeAuthOverlayVisible = false;
        youtubeNavigatedForVideo = false;
        youtubeVideoEmitted = false;
        final WebView wv = youtubeWebView;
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
            } catch (Exception ignored) {
            }
            youtubeOverlayHandler.postDelayed(() -> {
                try {
                    wv.destroy();
                } catch (Exception ignored) {
                }
            }, 80L);
        }
    }

    private void cancelFullscreenHideRunnable() {
        if (youtubeHideOverlayRunnable != null) {
            youtubeOverlayHandler.removeCallbacks(youtubeHideOverlayRunnable);
            youtubeHideOverlayRunnable = null;
        }
    }

    private void stopYouTubeProgressTicker() {
        if (youtubeProgressTickRunnable != null) {
            youtubeOverlayHandler.removeCallbacks(youtubeProgressTickRunnable);
            youtubeProgressTickRunnable = null;
        }
    }

    private void startYouTubeProgressTicker() {
        stopYouTubeProgressTicker();
        youtubeProgressTickRunnable = new Runnable() {
            @Override
            public void run() {
                if (youtubePlayerWebView == null) {
                    stopYouTubeProgressTicker();
                    return;
                }
                if (youtubePlayerIsPlaying && !youtubeSeekDragging && youtubePlayerDurationSec > 0.0d) {
                    long now = System.currentTimeMillis();
                    double dt = Math.max(0.0d, (now - youtubeLastProgressUpdateMs) / 1000.0d);
                    youtubeLastProgressUpdateMs = now;
                    youtubePlayerPositionSec = Math.min(youtubePlayerDurationSec, youtubePlayerPositionSec + dt);
                    if (youtubeSeekBarView != null) {
                        youtubeSeekBarView.invalidate();
                    }
                }
                if (youtubePlayerMinimized && youtubePlayerContainer != null && youtubePlayerContainer.getVisibility() == View.VISIBLE) {
                    youtubePlayerWebView.postInvalidateOnAnimation();
                }
                youtubeOverlayHandler.postDelayed(this, 180L);
            }
        };
        youtubeLastProgressUpdateMs = System.currentTimeMillis();
        youtubeOverlayHandler.postDelayed(youtubeProgressTickRunnable, 180L);
    }

    private void updateYouTubeCaptionsButtonStyle() {
        TextView ccBtn = youtubeCaptionsBtn;
        if (ccBtn == null) return;
        float d = ccBtn.getResources().getDisplayMetrics().density;
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(8f * d);
        if (youtubeCaptionsEnabled) {
            bg.setColor(Color.parseColor("#E6FFFFFF"));
            bg.setStroke(Math.max(1, (int) (1.2f * d)), Color.WHITE);
            ccBtn.setTextColor(Color.parseColor("#111111"));
        } else {
            bg.setColor(Color.parseColor("#88000000"));
            bg.setStroke(Math.max(1, (int) (1f * d)), Color.parseColor("#88FFFFFF"));
            ccBtn.setTextColor(Color.WHITE);
        }
        ccBtn.setBackground(bg);
        ccBtn.setContentDescription(youtubeCaptionsEnabled ? "Desativar legendas" : "Ativar legendas");
    }

    private void applyYouTubeCaptionsEnabled(boolean enabled) {
        youtubeCaptionsEnabled = enabled;
        updateYouTubeCaptionsButtonStyle();
        WebView wv = youtubePlayerWebView;
        if (wv != null) {
            String js = "window.__heYtSetCaptions && window.__heYtSetCaptions(" + (enabled ? "true" : "false") + ");";
            wv.post(() -> wv.evaluateJavascript(js, null));
        }
    }

    private void updateSeekBarVisibility() {
        if (youtubePlayerMinimized || youtubePipActive) {
            cancelFullscreenHideRunnable();
            youtubeFullscreenControlsVisible = false;
            if (youtubeSeekBarView != null) {
                youtubeSeekBarView.animate().cancel();
                youtubeSeekBarView.setAlpha(0f);
                youtubeSeekBarView.setVisibility(View.GONE);
            }
            if (youtubeFullscreenOverlayBtn != null) {
                youtubeFullscreenOverlayBtn.animate().cancel();
                youtubeFullscreenOverlayBtn.setAlpha(0f);
                youtubeFullscreenOverlayBtn.setVisibility(View.GONE);
            }
            if (youtubeCaptionsBtn != null) {
                youtubeCaptionsBtn.animate().cancel();
                youtubeCaptionsBtn.setAlpha(0f);
                youtubeCaptionsBtn.setVisibility(View.GONE);
            }
            return;
        }
        View sb = youtubeSeekBarView;
        if (sb != null && !youtubeFullscreenControlsVisible) {
            sb.animate().cancel();
            sb.setVisibility(View.GONE);
            sb.setAlpha(0f);
        }
        TextView ccBtn = youtubeCaptionsBtn;
        if (ccBtn != null && !youtubeFullscreenControlsVisible) {
            ccBtn.animate().cancel();
            ccBtn.setVisibility(View.GONE);
            ccBtn.setAlpha(0f);
        }
        ImageButton backBtn = youtubeFullscreenOverlayBtn;
        if (backBtn != null && !youtubeFullscreenActive) {
            backBtn.animate().cancel();
            backBtn.setVisibility(View.GONE);
            backBtn.setAlpha(0f);
        }
    }

    private void showFullscreenOverlayControls(boolean autoHideAfterIntro) {
        showPlayerControls(4000L);
    }

    private void showPlayerControls(long autoHideMs) {
        if (youtubePlayerMinimized || youtubePipActive || youtubePlayerContainer == null) {
            hideFullscreenOverlayControls();
            return;
        }
        cancelFullscreenHideRunnable();
        youtubeFullscreenControlsVisible = true;
        ImageButton backBtn = youtubeFullscreenOverlayBtn;
        if (backBtn != null) {
            backBtn.animate().cancel();
            if (youtubeFullscreenActive) {
                backBtn.setVisibility(View.VISIBLE);
                backBtn.bringToFront();
                backBtn.animate().alpha(1f).setDuration(140L).start();
            } else {
                backBtn.setAlpha(0f);
                backBtn.setVisibility(View.GONE);
            }
        }
        TextView ccBtn = youtubeCaptionsBtn;
        if (ccBtn != null) {
            ccBtn.animate().cancel();
            float d = ccBtn.getResources().getDisplayMetrics().density;
            ViewGroup.LayoutParams rawLp = ccBtn.getLayoutParams();
            if (rawLp instanceof FrameLayout.LayoutParams) {
                FrameLayout.LayoutParams ccLp = (FrameLayout.LayoutParams) rawLp;
                int desiredTop = (int) ((youtubeFullscreenActive ? 48 : 10) * d);
                if (ccLp.topMargin != desiredTop) {
                    ccLp.topMargin = desiredTop;
                    ccBtn.setLayoutParams(ccLp);
                }
            }
            updateYouTubeCaptionsButtonStyle();
            ccBtn.setVisibility(View.VISIBLE);
            ccBtn.bringToFront();
            ccBtn.animate().alpha(1f).setDuration(140L).start();
        }
        View seekBar = youtubeSeekBarView;
        if (seekBar != null) {
            seekBar.animate().cancel();
            seekBar.setVisibility(View.VISIBLE);
            seekBar.bringToFront();
            seekBar.invalidate();
            seekBar.animate().alpha(1f).setDuration(140L).start();
        }
        if (autoHideMs > 0L) {
            youtubeControlsHideAtMs = System.currentTimeMillis() + autoHideMs;
            youtubeHideOverlayRunnable = () -> {
                if (!youtubeSeekDragging) {
                    hideFullscreenOverlayControls();
                }
            };
            youtubeOverlayHandler.postDelayed(youtubeHideOverlayRunnable, autoHideMs);
        } else {
            youtubeControlsHideAtMs = 0L;
        }
    }

    private void hideFullscreenOverlayControls() {
        cancelFullscreenHideRunnable();
        youtubeControlsHideAtMs = 0L;
        youtubeFullscreenControlsVisible = false;
        ImageButton btn = youtubeFullscreenOverlayBtn;
        if (btn != null) {
            btn.animate().cancel();
            btn.animate().alpha(0f).setDuration(140L).withEndAction(() -> {
                if (!youtubeFullscreenControlsVisible && youtubeFullscreenOverlayBtn != null) {
                    youtubeFullscreenOverlayBtn.setVisibility(View.GONE);
                }
            }).start();
        }
        TextView ccBtn = youtubeCaptionsBtn;
        if (ccBtn != null) {
            ccBtn.animate().cancel();
            ccBtn.animate().alpha(0f).setDuration(140L).withEndAction(() -> {
                if (!youtubeFullscreenControlsVisible && youtubeCaptionsBtn != null) {
                    youtubeCaptionsBtn.setVisibility(View.GONE);
                }
            }).start();
        }
        View seekBar = youtubeSeekBarView;
        if (seekBar != null) {
            seekBar.animate().cancel();
            seekBar.animate().alpha(0f).setDuration(140L).withEndAction(() -> {
                if (!youtubeFullscreenControlsVisible && youtubeSeekBarView != null) {
                    youtubeSeekBarView.setVisibility(View.GONE);
                }
            }).start();
        }
    }

    private void applyYouTubeFullscreenLandscapeInternal(Activity activity, boolean active) {
        if (activity == null) return;
        youtubeFullscreenActive = active;
        youtubeSeekDragging = false;
        Window window = activity.getWindow();
        if (active) {
            showPlayerControls(4000L);
            activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            if (window != null) {
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
                ctrl.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                ctrl.hide(WindowInsetsCompat.Type.systemBars());
            }
        } else {
            long remainingMs = youtubeControlsHideAtMs > 0L ? (youtubeControlsHideAtMs - System.currentTimeMillis()) : 0L;
            if (!youtubePlayerMinimized && !youtubePipActive && youtubeFullscreenControlsVisible
                    && (remainingMs > 120L || (!youtubePlayerIsPlaying && youtubeControlsHideAtMs == 0L))) {
                showPlayerControls(!youtubePlayerIsPlaying && youtubeControlsHideAtMs == 0L ? 0L : remainingMs);
            } else {
                hideFullscreenOverlayControls();
            }
            // Enquanto a aba do vídeo existir, mantém orientação fixa em pé (retrato)
            int targetOrientation = (youtubePlayerContainer != null && !youtubePipActive)
                ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
            activity.setRequestedOrientation(targetOrientation);
            if (window != null) {
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(window, window.getDecorView());
                ctrl.show(WindowInsetsCompat.Type.systemBars());
            }
        }
        updateSeekBarVisibility();
    }

    public static boolean handleHardwareBackPressed() {
        HeNativeBridgePlugin inst = activeInstance.get();
        if (inst == null) return false;
        Activity activity = inst.getActivity();
        if (inst.youtubeAuthOverlayVisible) {
            if (activity != null) {
                activity.runOnUiThread(() -> inst.hideYouTubeAuthOverlayAndNotify("cancel"));
            }
            return true;
        }
        if (inst.isYouTubeBrowserVisible()) {
            if (activity != null) {
                activity.runOnUiThread(() -> {
                    if (inst.youtubeWebView != null && inst.youtubeWebView.canGoBack()) {
                        inst.youtubeWebView.goBack();
                    } else {
                        inst.dismissYouTubeDialogInternal("user_back", true);
                    }
                });
            }
            return true;
        }
        if (inst.youtubeFullscreenActive) {
            if (activity != null) {
                activity.runOnUiThread(() -> {
                    inst.applyYouTubeFullscreenLandscapeInternal(activity, false);
                    JSObject payload = new JSObject();
                    payload.put("event", "fullscreen_exit");
                    inst.notifyListeners("youtubePlayerEvent", payload, true);
                });
            }
            return true;
        }
        if (inst.youtubePlayerContainer != null && inst.youtubePlayerContainer.getVisibility() == View.VISIBLE && !inst.youtubePlayerMinimized && !youtubePipActive) {
            if (activity != null) {
                activity.runOnUiThread(() -> inst.hideFullscreenOverlayControls());
            }
            JSObject payload = new JSObject();
            payload.put("event", "back_minimize");
            inst.notifyListeners("youtubePlayerEvent", payload, true);
            return true;
        }
        return false;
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
        return buildYouTubeOfficialIframeHtml(videoId, preferredQuality, packageName, bridgeName, "");
    }

    public static String buildYouTubeOfficialIframeHtml(
            String videoId,
            String preferredQuality,
            String packageName,
            String bridgeName,
            String listId) {
        return buildYouTubeOfficialIframeHtml(videoId, preferredQuality, packageName, bridgeName, listId, -1);
    }

    public static String buildYouTubeOfficialIframeHtml(
            String videoId,
            String preferredQuality,
            String packageName,
            String bridgeName,
            String listId,
            int listIndexZeroBased) {
        String safeVideoId = videoId != null ? videoId.trim() : "";
        if (!YT_VIDEO_ID_PATTERN.matcher(safeVideoId).matches()) {
            safeVideoId = "";
        }
        String safeListId = "";
        listIndexZeroBased = -1;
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
        appendHtmlLine(sb, "    html, body, #player-slot, #player-slot iframe { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; border: 0; display: block; scrollbar-width: none !important; -ms-overflow-style: none !important; }");
        appendHtmlLine(sb, "    ::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }");
        appendHtmlLine(sb, "    *:not(input):not(textarea) { -webkit-tap-highlight-color: transparent !important; -webkit-touch-callout: none !important; -webkit-user-select: none !important; user-select: none !important; }");
        appendHtmlLine(sb, "    .ytp-prev-button, .ytp-next-button { display: none !important; }");
        appendHtmlLine(sb, "    #he-compositor-keepalive { position: fixed; inset: 0; z-index: 2147483647; pointer-events: none; background: rgba(0, 0, 0, 0.01); transform: translateZ(0); }");
        appendHtmlLine(sb, "  </style>");
        appendHtmlLine(sb, "</head>");
        appendHtmlLine(sb, "<body>");
        appendHtmlLine(sb, "  <div id=\\"player-slot\\" data-youtube-pip-disabled=\\"true\\"></div>");
        appendHtmlLine(sb, "  <div id=\\"he-compositor-keepalive\\" aria-hidden=\\"true\\"></div>");
        appendHtmlLine(sb, "  <script>");
        appendHtmlLine(sb, "    (function() {");
        appendHtmlLine(sb, "      var player = null;");
        appendHtmlLine(sb, "      var suppressUntilMs = 0;");
        appendHtmlLine(sb, "      var progressTimer = null;");
        appendHtmlLine(sb, "      var videoId = '" + safeVideoId + "';");
        appendHtmlLine(sb, "      var listId = '" + safeListId + "';");
        appendHtmlLine(sb, "      var listIndexZeroBased = " + (listIndexZeroBased >= 0 ? listIndexZeroBased : -1) + ";");
        appendHtmlLine(sb, "      var playlistPositioned = false;");
        appendHtmlLine(sb, "      var cachedPlaylist = [];");
        appendHtmlLine(sb, "      var awaitingPlaylistTargetId = (listId && videoId && listIndexZeroBased < 0) ? videoId : '';");
        appendHtmlLine(sb, "      var awaitingDeadlineMs = awaitingPlaylistTargetId ? (Date.now() + 4000) : 0;");
        appendHtmlLine(sb, "      var lastAutoAdvanceMs = 0;");
        appendHtmlLine(sb, "      var lastTrackId = videoId;");
        appendHtmlLine(sb, "      function clearExpiredAwait() { if (awaitingPlaylistTargetId && awaitingDeadlineMs > 0 && Date.now() > awaitingDeadlineMs) { awaitingPlaylistTargetId = ''; awaitingDeadlineMs = 0; } }");
        appendHtmlLine(sb, "      function refreshPlaylistCache(target) { try { var plNow = target && target.getPlaylist ? target.getPlaylist() : null; if (plNow && plNow.length) { cachedPlaylist = plNow.slice(); } } catch (e) {} return cachedPlaylist; }");
        appendHtmlLine(sb, "      function tryPositionPlaylist(target) {");
        appendHtmlLine(sb, "        if (!listId || !videoId || listIndexZeroBased >= 0 || playlistPositioned) return;");
        appendHtmlLine(sb, "        var pl = refreshPlaylistCache(target);");
        appendHtmlLine(sb, "        if (!pl || !pl.length) return;");
        appendHtmlLine(sb, "        playlistPositioned = true;");
        appendHtmlLine(sb, "        var foundIdx = pl.indexOf(videoId);");
        appendHtmlLine(sb, "        if (foundIdx > 0 && target && typeof target.cuePlaylist === 'function') {");
        appendHtmlLine(sb, "          suppressUntilMs = Date.now() + 2500;");
        appendHtmlLine(sb, "          awaitingPlaylistTargetId = videoId;");
        appendHtmlLine(sb, "          awaitingDeadlineMs = Date.now() + 4000;");
        appendHtmlLine(sb, "          target.cuePlaylist({ listType: 'playlist', list: listId, index: foundIdx });");
        appendHtmlLine(sb, "        } else {");
        appendHtmlLine(sb, "          awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "          awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "          var actualId = (foundIdx === 0) ? pl[0] : '';");
        appendHtmlLine(sb, "          try { var cv = target && target.getVideoData && target.getVideoData(); if (!actualId && cv && cv.video_id) actualId = cv.video_id; } catch (e) {}");
        appendHtmlLine(sb, "          if (actualId) { lastTrackId = actualId; emit({ event: 'video_changed', videoId: actualId, title: '' }); }");
        appendHtmlLine(sb, "        }");
        appendHtmlLine(sb, "      }");
        appendHtmlLine(sb, "      function emitTrackIfChanged(target) {");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          clearExpiredAwait();");
        appendHtmlLine(sb, "          var vd = target && target.getVideoData && target.getVideoData();");
        appendHtmlLine(sb, "          if (!vd || !vd.video_id) return;");
        appendHtmlLine(sb, "          if (awaitingPlaylistTargetId) {");
        appendHtmlLine(sb, "            if (vd.video_id === awaitingPlaylistTargetId) {");
        appendHtmlLine(sb, "              awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "              awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "              lastTrackId = vd.video_id;");
        appendHtmlLine(sb, "              emit({ event: 'video_changed', videoId: vd.video_id, title: vd.title || '' });");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          } else if (vd.video_id !== lastTrackId) {");
        appendHtmlLine(sb, "            lastTrackId = vd.video_id;");
        appendHtmlLine(sb, "            emit({ event: 'video_changed', videoId: vd.video_id, title: vd.title || '' });");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      }");
        appendHtmlLine(sb, "      function advancePlaylistOnEnded(target) {");
        appendHtmlLine(sb, "        if (!listId || !target) return false;");
        appendHtmlLine(sb, "        if (Date.now() - lastAutoAdvanceMs < 800) return true;");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          var plArr = refreshPlaylistCache(target);");
        appendHtmlLine(sb, "          var plIdx = -1;");
        appendHtmlLine(sb, "          try { plIdx = typeof target.getPlaylistIndex === 'function' ? target.getPlaylistIndex() : -1; } catch (e) {}");
        appendHtmlLine(sb, "          if (plArr && plArr.length && (plIdx < 0 || plIdx >= plArr.length)) { plIdx = plArr.indexOf(lastTrackId); }");
        appendHtmlLine(sb, "          if (plArr && plArr.length && plIdx >= 0) {");
        appendHtmlLine(sb, "            if (plIdx + 1 < plArr.length) {");
        appendHtmlLine(sb, "              var nextIdx = plIdx + 1;");
        appendHtmlLine(sb, "              var nextId = plArr[nextIdx];");
        appendHtmlLine(sb, "              lastAutoAdvanceMs = Date.now();");
        appendHtmlLine(sb, "              awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "              awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "              lastTrackId = nextId;");
        appendHtmlLine(sb, "              if (typeof target.playVideoAt === 'function') { target.playVideoAt(nextIdx); }");
        appendHtmlLine(sb, "              else if (typeof target.nextVideo === 'function') { target.nextVideo(); }");
        appendHtmlLine(sb, "              if (nextId) { emit({ event: 'video_changed', videoId: nextId, title: '' }); }");
        appendHtmlLine(sb, "              return true;");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "            return false;");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "          if (typeof target.nextVideo === 'function') {");
        appendHtmlLine(sb, "            lastAutoAdvanceMs = Date.now();");
        appendHtmlLine(sb, "            awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "            awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "            target.nextVideo();");
        appendHtmlLine(sb, "            return true;");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) { try { if (typeof target.nextVideo === 'function') { lastAutoAdvanceMs = Date.now(); target.nextVideo(); return true; } } catch (e2) {} }");
        appendHtmlLine(sb, "        return false;");
        appendHtmlLine(sb, "      }");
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
        appendHtmlLine(sb, "          if (kind === 'stop' || kind === 'pause_keep') {");
        appendHtmlLine(sb, "            suppressUntilMs = Date.now() + (suppressMs || 900);");
        appendHtmlLine(sb, "            if (playerState !== 2 && playerState !== 0) { player.pauseVideo(); }");
        appendHtmlLine(sb, "            return;");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "          var localPos = Number(player.getCurrentTime ? player.getCurrentTime() : 0) || 0;");
        appendHtmlLine(sb, "          var drifted = Math.abs(localPos - posSec) > (driftThreshold || 5.0);");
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
        appendHtmlLine(sb, "      var captionsEnabled = false;");
        appendHtmlLine(sb, "      function applyCaptionsState(target, enabled) {");
        appendHtmlLine(sb, "        if (!target) return;");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          if (enabled) {");
        appendHtmlLine(sb, "            if (typeof target.loadModule === 'function') { try { target.loadModule('captions'); } catch (e) {} try { target.loadModule('cc'); } catch (e) {} }");
        appendHtmlLine(sb, "          } else {");
        appendHtmlLine(sb, "            if (typeof target.setOption === 'function') { try { target.setOption('captions', 'track', {}); } catch (e) {} try { target.setOption('cc', 'track', {}); } catch (e) {} }");
        appendHtmlLine(sb, "            if (typeof target.unloadModule === 'function') { try { target.unloadModule('captions'); } catch (e) {} try { target.unloadModule('cc'); } catch (e) {} }");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      }");
        appendHtmlLine(sb, "      window.__heYtSetCaptions = function(enabled) {");
        appendHtmlLine(sb, "        captionsEnabled = !!enabled;");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          if (player) {");
        appendHtmlLine(sb, "            applyCaptionsState(player, captionsEnabled);");
        appendHtmlLine(sb, "            if (!captionsEnabled) {");
        appendHtmlLine(sb, "              setTimeout(function() { if (!captionsEnabled && player) applyCaptionsState(player, false); }, 300);");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      };");
        appendHtmlLine(sb, "      window.__heYtSwitchTrack = function(nextVideoId) {");
        appendHtmlLine(sb, "        if (!player || !nextVideoId || nextVideoId === lastTrackId) return;");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          suppressUntilMs = Date.now() + 2500;");
        appendHtmlLine(sb, "          awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "          awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "          lastTrackId = nextVideoId;");
        appendHtmlLine(sb, "          if (listId && typeof player.getPlaylist === 'function' && typeof player.playVideoAt === 'function') {");
        appendHtmlLine(sb, "            var pl = player.getPlaylist();");
        appendHtmlLine(sb, "            if (pl && pl.length) {");
        appendHtmlLine(sb, "              var idx = pl.indexOf(nextVideoId);");
        appendHtmlLine(sb, "              if (idx >= 0) { player.playVideoAt(idx); emit({ event: 'video_changed', videoId: nextVideoId, title: '' }); return; }");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "          if (typeof player.loadVideoById === 'function') { player.loadVideoById(nextVideoId, 0); emit({ event: 'video_changed', videoId: nextVideoId, title: '' }); }");
        appendHtmlLine(sb, "        } catch (e) {}");
        appendHtmlLine(sb, "      };");
        appendHtmlLine(sb, "      window.onYouTubeIframeAPIReady = function() {");
        appendHtmlLine(sb, "        try {");
        appendHtmlLine(sb, "          var slot = document.getElementById('player-slot');");
        appendHtmlLine(sb, "          if (!slot) { emit({ event: 'error', code: -99, message: 'Contêiner do player oficial ausente.' }); return; }");
        appendHtmlLine(sb, "          slot.innerHTML = '';");
        appendHtmlLine(sb, "          var pVars = {");
        appendHtmlLine(sb, "            enablejsapi: 1,");
        appendHtmlLine(sb, "            autoplay: 0,");
        appendHtmlLine(sb, "            controls: 0,");
        appendHtmlLine(sb, "            playsinline: 1,");
        appendHtmlLine(sb, "            rel: 0,");
        appendHtmlLine(sb, "            modestbranding: 1,");
        appendHtmlLine(sb, "            iv_load_policy: 3,");
        appendHtmlLine(sb, "            cc_load_policy: 0,");
        appendHtmlLine(sb, "            disablekb: 1,");
        appendHtmlLine(sb, "            fs: 0,");
        appendHtmlLine(sb, "            origin: embedOrigin,");
        appendHtmlLine(sb, "            widget_referrer: embedReferrer");
        appendHtmlLine(sb, "          };");
        appendHtmlLine(sb, "          if (listId) {");
        appendHtmlLine(sb, "            pVars.listType = 'playlist';");
        appendHtmlLine(sb, "            pVars.list = listId;");
        appendHtmlLine(sb, "            if (listIndexZeroBased >= 0) { pVars.index = listIndexZeroBased; }");
        appendHtmlLine(sb, "          }");
        appendHtmlLine(sb, "          var pConfig = {");
        appendHtmlLine(sb, "            width: '100%',");
        appendHtmlLine(sb, "            height: '100%',");
        appendHtmlLine(sb, "            playerVars: pVars,");
        appendHtmlLine(sb, "            events: {");
        appendHtmlLine(sb, "              onReady: function(ev) {");
        appendHtmlLine(sb, "                hardenIframe(ev.target);");
        appendHtmlLine(sb, "                collectDiag('onReady');");
        appendHtmlLine(sb, "                try {");
        appendHtmlLine(sb, "                  refreshPlaylistCache(ev.target);");
        appendHtmlLine(sb, "                  if (listId && videoId && listIndexZeroBased < 0 && !playlistPositioned) {");
        appendHtmlLine(sb, "                    tryPositionPlaylist(ev.target);");
        appendHtmlLine(sb, "                  } else if (listId && videoId && listIndexZeroBased >= 0) {");
        appendHtmlLine(sb, "                    awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "                    awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "                  }");
        appendHtmlLine(sb, "                } catch (e) {}");
        appendHtmlLine(sb, "                try { ev.target.setPlaybackQuality(preferredQuality); } catch (e) {}");
        appendHtmlLine(sb, "                applyCaptionsState(ev.target, captionsEnabled);");
        appendHtmlLine(sb, "                if (!captionsEnabled) { setTimeout(function() { if (!captionsEnabled) applyCaptionsState(ev.target, false); }, 700); }");
        appendHtmlLine(sb, "                var q = '';");
        appendHtmlLine(sb, "                try { q = ev.target.getPlaybackQuality() || preferredQuality; } catch (e) { q = preferredQuality; }");
        appendHtmlLine(sb, "                var dur = 0; try { dur = Number(ev.target.getDuration() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                emit({ event: 'ready', quality: q, durationSec: isFinite(dur) && dur > 0 ? dur : 0 });");
        appendHtmlLine(sb, "                try {");
        appendHtmlLine(sb, "                  if (listId) {");
        appendHtmlLine(sb, "                    var initVd = ev.target.getVideoData && ev.target.getVideoData();");
        appendHtmlLine(sb, "                    if (initVd && initVd.video_id) {");
        appendHtmlLine(sb, "                      clearExpiredAwait();");
        appendHtmlLine(sb, "                      if (!awaitingPlaylistTargetId || initVd.video_id === awaitingPlaylistTargetId) {");
        appendHtmlLine(sb, "                        awaitingPlaylistTargetId = '';");
        appendHtmlLine(sb, "                        awaitingDeadlineMs = 0;");
        appendHtmlLine(sb, "                        lastTrackId = initVd.video_id;");
        appendHtmlLine(sb, "                        emit({ event: 'video_changed', videoId: initVd.video_id, title: initVd.title || '' });");
        appendHtmlLine(sb, "                      }");
        appendHtmlLine(sb, "                    }");
        appendHtmlLine(sb, "                  }");
        appendHtmlLine(sb, "                } catch (e) {}");
        appendHtmlLine(sb, "                if (progressTimer) clearInterval(progressTimer);");
        appendHtmlLine(sb, "                progressTimer = setInterval(function() {");
        appendHtmlLine(sb, "                  if (!player || !player.getCurrentTime) return;");
        appendHtmlLine(sb, "                  try {");
        appendHtmlLine(sb, "                    refreshPlaylistCache(player);");
        appendHtmlLine(sb, "                    if (listId && !playlistPositioned && listIndexZeroBased < 0) { tryPositionPlaylist(player); }");
        appendHtmlLine(sb, "                    emitTrackIfChanged(player);");
        appendHtmlLine(sb, "                    var t = Number(player.getCurrentTime() || 0);");
        appendHtmlLine(sb, "                    var d = 0; try { d = Number(player.getDuration() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                    var isPl = !!(player.getPlayerState && player.getPlayerState() === 1);");
        appendHtmlLine(sb, "                    if (isFinite(t)) emit({ event: 'progress', positionSec: t, durationSec: isFinite(d) && d > 0 ? d : 0, playing: isPl });");
        appendHtmlLine(sb, "                  } catch (e) {}");
        appendHtmlLine(sb, "                }, 500);");
        appendHtmlLine(sb, "              },");
        appendHtmlLine(sb, "              onStateChange: function(ev) {");
        appendHtmlLine(sb, "                try { var q = ev.target.getPlaybackQuality && ev.target.getPlaybackQuality(); if (q) emit({ event: 'quality', quality: q }); } catch (e) {}");
        appendHtmlLine(sb, "                refreshPlaylistCache(ev.target);");
        appendHtmlLine(sb, "                if (ev.data === 1 || ev.data === 3) {");
        appendHtmlLine(sb, "                  if (!captionsEnabled) { applyCaptionsState(ev.target, false); }");
        appendHtmlLine(sb, "                  if (listId && !playlistPositioned && listIndexZeroBased < 0) { tryPositionPlaylist(ev.target); }");
        appendHtmlLine(sb, "                  emitTrackIfChanged(ev.target);");
        appendHtmlLine(sb, "                }");
        appendHtmlLine(sb, "                if (ev.data === 5 && lastAutoAdvanceMs > 0 && Date.now() - lastAutoAdvanceMs < 3500) {");
        appendHtmlLine(sb, "                  try { if (typeof ev.target.playVideo === 'function') ev.target.playVideo(); } catch (e) {}");
        appendHtmlLine(sb, "                }");
        appendHtmlLine(sb, "                var pos = 0; try { pos = Number(ev.target.getCurrentTime() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                var dur = 0; try { dur = Number(ev.target.getDuration() || 0); } catch (e) {}");
        appendHtmlLine(sb, "                if (ev.data === 0) {");
        appendHtmlLine(sb, "                  var advanced = advancePlaylistOnEnded(ev.target);");
        appendHtmlLine(sb, "                  if (!advanced) { emit({ event: 'ended', positionSec: pos, durationSec: isFinite(dur) && dur > 0 ? dur : 0 }); }");
        appendHtmlLine(sb, "                  return;");
        appendHtmlLine(sb, "                }");
        appendHtmlLine(sb, "                if (Date.now() < suppressUntilMs) return;");
        appendHtmlLine(sb, "                if (ev.data === 1) {");
        appendHtmlLine(sb, "                  emit({ event: 'play', positionSec: pos, durationSec: isFinite(dur) && dur > 0 ? dur : 0 });");
        appendHtmlLine(sb, "                }");
        appendHtmlLine(sb, "                else if (ev.data === 2) { emit({ event: 'pause', positionSec: pos, durationSec: isFinite(dur) && dur > 0 ? dur : 0 }); }");
        appendHtmlLine(sb, "              },");
        appendHtmlLine(sb, "              onPlaybackQualityChange: function(ev) { if (ev && ev.data) emit({ event: 'quality', quality: ev.data }); },");
        appendHtmlLine(sb, "              onError: function(ev) {");
        appendHtmlLine(sb, "                collectDiag('onError_' + (ev && typeof ev.data === 'number' ? ev.data : 'unknown'));");
        appendHtmlLine(sb, "                emit({ event: 'error', code: ev && typeof ev.data === 'number' ? ev.data : -1 });");
        appendHtmlLine(sb, "              }");
        appendHtmlLine(sb, "            }");
        appendHtmlLine(sb, "          };");
        appendHtmlLine(sb, "          if (!listId && videoId) { pConfig.videoId = videoId; }");
        appendHtmlLine(sb, "          player = new YT.Player('player-slot', pConfig);");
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
        String rawListId = call.getString("listId", "");
        String safeVideoId = rawVideoId != null ? rawVideoId.trim() : "";
        String safeListId = rawListId != null ? rawListId.trim() : "";
        boolean validVideo = YT_VIDEO_ID_PATTERN.matcher(safeVideoId).matches();
        boolean validList = YT_LIST_ID_PATTERN.matcher(safeListId).matches();
        if (!validVideo && !validList) {
            call.reject("ID de vídeo ou playlist do YouTube inválido.");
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
        Integer rawListIdxObj = call.getInt("listIndex", -1);
        int rawListIdx = rawListIdxObj != null ? rawListIdxObj : -1;
        int listIndexZeroBased = rawListIdx >= 1 ? rawListIdx - 1 : -1;
        final String htmlContent = buildYouTubeOfficialIframeHtml(
            safeVideoId,
            preferredQuality,
            packageName,
            YOUTUBE_JS_BRIDGE_NAME,
            safeListId,
            listIndexZeroBased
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

                final float tapSlopPx = 20f * activity.getResources().getDisplayMetrics().density;
                FrameLayout container = new FrameLayout(activity) {
                    private boolean isInsideView(View target, float rx, float ry) {
                        if (target == null || target.getVisibility() != View.VISIBLE) return false;
                        int[] loc = new int[2];
                        target.getLocationOnScreen(loc);
                        return rx >= loc[0] && rx <= loc[0] + target.getWidth()
                            && ry >= loc[1] && ry <= loc[1] + target.getHeight();
                    }

                    @Override
                    public boolean dispatchTouchEvent(MotionEvent ev) {
                        // Quando minimizado, o visor NÃO é clicável; repassa o toque para permitir arrastar o mini-player
                        if (youtubePlayerMinimized) {
                            return false;
                        }
                        if (!youtubePipActive && ev != null) {
                            float rx = ev.getRawX();
                            float ry = ev.getRawY();
                            boolean touchedControls = isInsideView(youtubeFullscreenOverlayBtn, rx, ry)
                                || isInsideView(youtubeCaptionsBtn, rx, ry)
                                || isInsideView(youtubeSeekBarView, rx, ry);
                            if (!touchedControls) {
                                int action = ev.getActionMasked();
                                if (action == MotionEvent.ACTION_DOWN) {
                                    ytTapDownX = rx;
                                    ytTapDownY = ry;
                                    ytTapDownTimeMs = System.currentTimeMillis();
                                } else if (action == MotionEvent.ACTION_UP) {
                                    long dt = System.currentTimeMillis() - ytTapDownTimeMs;
                                    float dx = Math.abs(rx - ytTapDownX);
                                    float dy = Math.abs(ry - ytTapDownY);
                                    if (dt < 350L && dx < tapSlopPx && dy < tapSlopPx) {
                                        // Sincroniza barra vermelha e (na horizontal) seta de voltar com o estado do YouTube
                                        if (youtubeFullscreenControlsVisible) {
                                            hideFullscreenOverlayControls();
                                        } else {
                                            showPlayerControls(youtubeFullscreenActive ? 4000L : (youtubePlayerIsPlaying ? 4000L : 0L));
                                        }
                                    }
                                }
                            }
                        }
                        return super.dispatchTouchEvent(ev);
                    }
                };
                container.setBackground(null);
                applyCornerOutline(container, activity, cornerRadiusDp);

                WebView wv = new WebView(activity);
                wv.setBackgroundColor(Color.BLACK);
                wv.setVerticalScrollBarEnabled(false);
                wv.setHorizontalScrollBarEnabled(false);
                wv.setScrollbarFadingEnabled(true);
                wv.setScrollBarSize(0);
                wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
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

                    @Override
                    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                        if (view == youtubePlayerWebView && activePlayerInstanceSeq == instanceSeq) {
                            Activity act = getActivity();
                            if (act != null) {
                                act.runOnUiThread(() -> destroyYouTubePlayerInternal());
                            } else {
                                destroyYouTubePlayerInternal();
                            }
                        }
                        return true;
                    }
                });

                wv.addJavascriptInterface(new YouTubePlayerJsBridge(wv, instanceSeq), YOUTUBE_JS_BRIDGE_NAME);
                container.addView(wv, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));

                final float maskDensity = activity.getResources().getDisplayMetrics().density;
                final float maskRadiusPx = 12f * maskDensity;
                final float maskInsetPx = 2f * maskDensity;
                final Paint cornerMaskPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                cornerMaskPaint.setColor(Color.parseColor("#11141B"));
                cornerMaskPaint.setStyle(Paint.Style.FILL);
                final Path cornerMaskPath = new Path();
                final View cornerMaskView = new View(activity) {
                    @Override
                    protected void onDraw(Canvas canvas) {
                        super.onDraw(canvas);
                        int w = getWidth();
                        int h = getHeight();
                        if (w <= 0 || h <= 0) return;
                        float inset = Math.min(maskInsetPx, Math.min(w, h) / 6f);
                        float r = Math.min(maskRadiusPx, Math.max(2f, (Math.min(w, h) - inset * 2f) / 2f));
                        cornerMaskPath.reset();
                        cornerMaskPath.setFillType(Path.FillType.EVEN_ODD);
                        cornerMaskPath.addRect(0f, 0f, (float) w, (float) h, Path.Direction.CW);
                        cornerMaskPath.addRoundRect(inset, inset, (float) w - inset, (float) h - inset, r, r, Path.Direction.CW);
                        canvas.drawPath(cornerMaskPath, cornerMaskPaint);
                    }
                };
                cornerMaskView.setClickable(false);
                cornerMaskView.setFocusable(false);
                cornerMaskView.setTranslationZ(2f * maskDensity);
                cornerMaskView.setVisibility(View.GONE);
                container.addView(cornerMaskView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                ));

                final float playerDensity = activity.getResources().getDisplayMetrics().density;
                int fsBtnSize = (int) (48 * playerDensity);
                int fsArrowSize = (int) (24 * playerDensity);
                int fsArrowPad = (fsBtnSize - fsArrowSize) / 2;
                ImageButton fsBackBtn = new ImageButton(activity);
                fsBackBtn.setContentDescription("Voltar da tela cheia");
                fsBackBtn.setScaleType(ImageView.ScaleType.FIT_CENTER);
                fsBackBtn.setPadding(fsArrowPad, fsArrowPad, fsArrowPad, fsArrowPad);
                fsBackBtn.setImageDrawable(createBackArrowDrawable(playerDensity, Color.WHITE));
                // Fundo totalmente transparente e posição mais baixa
                fsBackBtn.setBackgroundColor(Color.TRANSPARENT);
                fsBackBtn.setVisibility(View.GONE);
                fsBackBtn.setAlpha(0f);
                fsBackBtn.setOnClickListener(v -> {
                    applyYouTubeFullscreenLandscapeInternal(activity, false);
                    JSObject payload = new JSObject();
                    payload.put("event", "fullscreen_exit");
                    notifyListeners("youtubePlayerEvent", payload, true);
                });
                FrameLayout.LayoutParams fsBtnLp = new FrameLayout.LayoutParams(fsBtnSize, fsBtnSize);
                fsBtnLp.gravity = Gravity.TOP | Gravity.START;
                fsBtnLp.leftMargin = (int) (18 * playerDensity);
                fsBtnLp.topMargin = (int) (46 * playerDensity);
                container.addView(fsBackBtn, fsBtnLp);

                int ccBtnW = (int) (44 * playerDensity);
                int ccBtnH = (int) (32 * playerDensity);
                TextView ccBtn = new TextView(activity);
                ccBtn.setText("CC");
                ccBtn.setTextSize(12f);
                ccBtn.setTypeface(Typeface.DEFAULT_BOLD);
                ccBtn.setGravity(Gravity.CENTER);
                ccBtn.setVisibility(View.GONE);
                ccBtn.setAlpha(0f);
                ccBtn.setOnClickListener(v -> {
                    applyYouTubeCaptionsEnabled(!youtubeCaptionsEnabled);
                    showPlayerControls(youtubeFullscreenActive ? 4000L : (youtubePlayerIsPlaying ? 4000L : 0L));
                });
                FrameLayout.LayoutParams ccLp = new FrameLayout.LayoutParams(ccBtnW, ccBtnH);
                ccLp.gravity = Gravity.TOP | Gravity.END;
                ccLp.rightMargin = (int) (16 * playerDensity);
                ccLp.topMargin = (int) (10 * playerDensity);
                container.addView(ccBtn, ccLp);

                // Barra de progresso clássica do YouTube com tempo (M:SS / M:SS), sem Share / Mais vídeos / Logo
                final Paint scrimPaint = new Paint();
                final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                trackPaint.setColor(Color.parseColor("#66FFFFFF"));
                final Paint progPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                progPaint.setColor(Color.parseColor("#FF0033"));
                final Paint thumbPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                thumbPaint.setColor(Color.parseColor("#FF0033"));
                final Paint timePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                timePaint.setColor(Color.WHITE);
                timePaint.setTextSize(12f * playerDensity);
                timePaint.setTypeface(Typeface.DEFAULT_BOLD);
                final Paint durPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                durPaint.setColor(Color.parseColor("#CCFFFFFF"));
                durPaint.setTextSize(12f * playerDensity);
                durPaint.setTypeface(Typeface.DEFAULT);
                final View seekBar = new View(activity) {
                    private int lastScrimH = -1;

                    private String formatTime(double totalSec) {
                        int s = Math.max(0, (int) Math.floor(totalSec));
                        int h = s / 3600;
                        int m = (s % 3600) / 60;
                        int sec = s % 60;
                        if (h > 0) {
                            return String.format(Locale.US, "%d:%02d:%02d", h, m, sec);
                        }
                        return String.format(Locale.US, "%d:%02d", m, sec);
                    }

                    @Override
                    protected void onDraw(Canvas canvas) {
                        super.onDraw(canvas);
                        int w = getWidth();
                        int h = getHeight();
                        if (w <= 0 || h <= 0) return;
                        if (h != lastScrimH) {
                            lastScrimH = h;
                            scrimPaint.setShader(new LinearGradient(
                                0f, 0f, 0f, h,
                                Color.TRANSPARENT, Color.parseColor("#99000000"),
                                Shader.TileMode.CLAMP
                            ));
                        }
                        canvas.drawRect(0f, 0f, w, h, scrimPaint);
                        float padH = 12f * playerDensity;
                        float usableW = Math.max(1f, w - padH * 2f);
                        float barH = 3f * playerDensity;
                        float cy = h - (10f * playerDensity);
                        double dur = youtubePlayerDurationSec;
                        double pos = youtubeSeekDragging ? youtubeSeekDragSec : youtubePlayerPositionSec;
                        float frac = (dur > 0.0d) ? (float) Math.max(0.0d, Math.min(1.0d, pos / dur)) : 0f;
                        float endX = padH + usableW * frac;
                        String posLabel = formatTime(pos);
                        String sepLabel = " / " + formatTime(dur);
                        float textY = cy - (11f * playerDensity);
                        float timeShiftX = padH + (84f * playerDensity);
                        canvas.drawText(posLabel, timeShiftX, textY, timePaint);
                        float posW = timePaint.measureText(posLabel);
                        canvas.drawText(sepLabel, timeShiftX + posW, textY, durPaint);
                        canvas.drawRoundRect(padH, cy - barH / 2f, w - padH, cy + barH / 2f, barH / 2f, barH / 2f, trackPaint);
                        canvas.drawRoundRect(padH, cy - barH / 2f, Math.max(padH, endX), cy + barH / 2f, barH / 2f, barH / 2f, progPaint);
                        float r = (youtubeSeekDragging ? 8f : 6f) * playerDensity;
                        canvas.drawCircle(endX, cy, r, thumbPaint);
                    }

                    @Override
                    public boolean onTouchEvent(MotionEvent event) {
                        if (youtubePlayerMinimized || youtubePipActive || youtubePlayerDurationSec <= 0.0d) {
                            return false;
                        }
                        int w = getWidth();
                        float padH = 12f * playerDensity;
                        float usableW = Math.max(1f, w - padH * 2f);
                        float frac = Math.max(0f, Math.min(1f, (event.getX() - padH) / usableW));
                        double targetSec = frac * youtubePlayerDurationSec;
                        int action = event.getActionMasked();
                        if (action == MotionEvent.ACTION_DOWN) {
                            youtubeSeekDragging = true;
                            youtubeSeekDragSec = targetSec;
                            cancelFullscreenHideRunnable();
                            getParent().requestDisallowInterceptTouchEvent(true);
                            invalidate();
                            return true;
                        } else if (action == MotionEvent.ACTION_MOVE) {
                            youtubeSeekDragSec = targetSec;
                            invalidate();
                            return true;
                        } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                            youtubeSeekDragging = false;
                            youtubePlayerPositionSec = targetSec;
                            youtubeLastProgressUpdateMs = System.currentTimeMillis();
                            invalidate();
                            if (action == MotionEvent.ACTION_UP && youtubePlayerWebView != null) {
                                String jsCmd = "window.__heYtApplyCommand && window.__heYtApplyCommand('seek',"
                                    + String.format(Locale.US, "%.2f", targetSec) + ",1200,0.25);";
                                youtubePlayerWebView.evaluateJavascript(jsCmd, null);
                                JSObject payload = new JSObject();
                                payload.put("event", "seek");
                                payload.put("positionSec", targetSec);
                                payload.put("durationSec", youtubePlayerDurationSec);
                                notifyListeners("youtubePlayerEvent", payload, true);
                            }
                            if (youtubeFullscreenControlsVisible) {
                                showPlayerControls(youtubeFullscreenActive ? 4000L : (youtubePlayerIsPlaying ? 4000L : 0L));
                            }
                            return true;
                        }
                        return super.onTouchEvent(event);
                    }
                };
                FrameLayout.LayoutParams seekLp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    (int) (46 * playerDensity)
                );
                seekBar.setVisibility(View.GONE);
                seekBar.setAlpha(0f);
                seekLp.gravity = Gravity.BOTTOM | Gravity.FILL_HORIZONTAL;
                container.addView(seekBar, seekLp);

                youtubePlayerContainer = container;
                youtubePlayerWebView = wv;
                youtubeCornerMaskView = cornerMaskView;
                youtubeFullscreenOverlayBtn = fsBackBtn;
                youtubeCaptionsBtn = ccBtn;
                youtubeCaptionsEnabled = false;
                updateYouTubeCaptionsButtonStyle();
                youtubeSeekBarView = seekBar;
                youtubePlayerPositionSec = 0.0d;
                youtubePlayerDurationSec = 0.0d;
                youtubeSeekDragging = false;
                youtubeHasShownInitialControls = false;
                youtubeControlsHideAtMs = 0L;
                youtubePlayerMinimized = Boolean.TRUE.equals(call.getBoolean("isMinimized", false));
                if (!youtubeFullscreenActive && !youtubePipActive) {
                    // Trava a aba de reprodução em pé (retrato), mesmo com rotação automática do Android ligada
                    activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                }
                updateSeekBarVisibility();
                startYouTubeProgressTicker();
                contentFrame.addView(container, new FrameLayout.LayoutParams(1, 1));
                lastYtPxLeft = Integer.MIN_VALUE;
                if (isYouTubeBrowserVisible() && !youtubePipActive) {
                    youtubePlayerMinimized = true;
                    positionMiniVisorAndPlayer(activity, contentFrame);
                }
                lastYtPxTop = Integer.MIN_VALUE;
                lastYtPxWidth = Integer.MIN_VALUE;
                lastYtPxHeight = Integer.MIN_VALUE;
                lastYtVisible = false;
                lastYtMinimized = !youtubePlayerMinimized;
                lastYtCornerRadiusDp = -1.0d;
                ytLayoutRepaintSeq.incrementAndGet();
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
        boolean nextMinimized = Boolean.TRUE.equals(call.getBoolean("isMinimized", false));
        boolean transientZeroHide = !nextMinimized && !visible && width <= 1.0d && height <= 1.0d && youtubePlayerMinimized;
        if (isYouTubeBrowserVisible()) {
            youtubePlayerMinimized = true;
            youtubePlayerHostVisible = true;
        } else if (!transientZeroHide) {
            youtubePlayerMinimized = nextMinimized;
            youtubePlayerHostVisible = visible;
        }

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
            if (youtubePlayerMinimized) {
                hideFullscreenOverlayControls();
            } else if (!youtubeFullscreenActive && !youtubePipActive) {
                activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            }
            updateSeekBarVisibility();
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
        if (!"play".equals(kind) && !"pause".equals(kind) && !"seek".equals(kind) && !"stop".equals(kind) && !"switch".equals(kind)) {
            JSObject res = new JSObject();
            res.put("sent", false);
            call.resolve(res);
            return;
        }
        final String js;
        if ("switch".equals(kind)) {
            String rawSwitchId = call.getString("videoId", "");
            String safeSwitchId = rawSwitchId != null ? rawSwitchId.replaceAll("[^A-Za-z0-9_-]", "") : "";
            if (safeSwitchId.length() != 11) {
                JSObject res = new JSObject();
                res.put("sent", false);
                call.resolve(res);
                return;
            }
            js = "window.__heYtSwitchTrack && window.__heYtSwitchTrack('" + safeSwitchId + "');";
        } else {
            double rawPos = call.getDouble("positionSec", 0.0d);
            double pos = Double.isFinite(rawPos) && rawPos >= 0.0d ? rawPos : 0.0d;
            int suppressMs = call.getInt("suppressMs", "seek".equals(kind) ? 1200 : 900);
            double driftThreshold = call.getDouble("driftThresholdSec", 5.0d);
            if (!Double.isFinite(driftThreshold) || driftThreshold <= 0.0d) {
                driftThreshold = 5.0d;
            }
            js = "window.__heYtApplyCommand && window.__heYtApplyCommand('"
                + kind + "', " + pos + ", " + suppressMs + ", " + driftThreshold + ");";
        }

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
            if ("play".equals(kind)) {
                youtubePlayerIsPlaying = true;
                updateMiniVisorPlayPauseIcon();
                refreshYouTubeAutoPipParams();
                youtubeLastProgressUpdateMs = System.currentTimeMillis();
                if (youtubeFullscreenControlsVisible && !youtubePlayerMinimized && !youtubePipActive) {
                    showPlayerControls(4000L);
                }
            } else if ("pause".equals(kind) || "stop".equals(kind)) {
                youtubePlayerIsPlaying = false;
                updateMiniVisorPlayPauseIcon();
                refreshYouTubeAutoPipParams();
                if (youtubeFullscreenControlsVisible && !youtubePlayerMinimized && !youtubePipActive) {
                    showPlayerControls(youtubeFullscreenActive ? 4000L : 0L);
                }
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

    private void applyYouTubePlayerContainerLayout(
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
        if ((isYouTubeBrowserVisible() || youtubePlayerMinimized) && !youtubePipActive) {
            positionMiniVisorAndPlayer(activity, contentFrame);
            return;
        }
        hideMiniVisorOverlay();
        if (!visible || width <= 1.0d || height <= 1.0d) {
            if (lastYtVisible || container.getVisibility() != View.GONE) {
                container.setVisibility(View.GONE);
                lastYtVisible = false;
            }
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

        boolean minChanged = (youtubePlayerMinimized != lastYtMinimized);
        boolean radiusChanged = Math.abs(cornerRadiusDp - lastYtCornerRadiusDp) > 0.01d;
        boolean boundsChanged = !lastYtVisible
            || container.getVisibility() != View.VISIBLE
            || pxLeft != lastYtPxLeft
            || pxTop != lastYtPxTop
            || pxWidth != lastYtPxWidth
            || pxHeight != lastYtPxHeight;
        boolean sizeOrVisChanged = !lastYtVisible
            || container.getVisibility() != View.VISIBLE
            || pxWidth != lastYtPxWidth
            || pxHeight != lastYtPxHeight;

        if (!radiusChanged && !boundsChanged && !minChanged) {
            if (youtubePlayerMinimized && youtubePlayerWebView != null) {
                youtubePlayerWebView.postInvalidateOnAnimation();
                container.postInvalidateOnAnimation();
            }
            return;
        }

        if (radiusChanged || minChanged) {
            container.setElevation(youtubePlayerMinimized && !youtubePipActive ? (22f * density) : 0f);
            if (youtubePlayerMinimized && cornerRadiusDp > 0.0d && !youtubePipActive) {
                // No mini-player, evita setClipToOutline(true) sobre WebView (causa tela preta quando parado) e usa mascara de canto solida #11141B
                applyCornerOutline(container, activity, 0.0d);
                if (youtubeCornerMaskView != null) {
                    youtubeCornerMaskView.setVisibility(View.VISIBLE);
                    youtubeCornerMaskView.bringToFront();
                    youtubeCornerMaskView.invalidate();
                }
            } else {
                if (youtubeCornerMaskView != null) {
                    youtubeCornerMaskView.setVisibility(View.GONE);
                }
                applyCornerOutline(container, activity, cornerRadiusDp);
            }
            lastYtCornerRadiusDp = cornerRadiusDp;
            lastYtMinimized = youtubePlayerMinimized;
        }

        if (boundsChanged) {
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(pxWidth, pxHeight);
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.leftMargin = pxLeft;
            lp.topMargin = pxTop;
            container.setLayoutParams(lp);
            container.setVisibility(View.VISIBLE);
            container.bringToFront();
            if (youtubeCornerMaskView != null && youtubeCornerMaskView.getVisibility() == View.VISIBLE) {
                youtubeCornerMaskView.bringToFront();
            }
            container.requestLayout();
            lastYtPxLeft = pxLeft;
            lastYtPxTop = pxTop;
            lastYtPxWidth = pxWidth;
            lastYtPxHeight = pxHeight;
            lastYtVisible = true;
        }

        if ((sizeOrVisChanged || minChanged || radiusChanged) && youtubePlayerWebView != null) {
            final int repaintSeq = ytLayoutRepaintSeq.incrementAndGet();
            final String repaintJs = "(function(){try{window.dispatchEvent(new Event('resize'));var f=document.querySelector('#player-slot iframe');if(f){f.style.width='99.9%';void f.offsetHeight;f.style.width='100%';}}catch(e){}})();";
            final Runnable repaintTask = () -> {
                if (ytLayoutRepaintSeq.get() != repaintSeq || container.getVisibility() != View.VISIBLE) {
                    return;
                }
                WebView yw = youtubePlayerWebView;
                if (yw == null) return;
                yw.setVisibility(View.VISIBLE);
                yw.onResume();
                yw.requestLayout();
                yw.invalidate();
                container.invalidate();
                if (youtubeCornerMaskView != null && youtubeCornerMaskView.getVisibility() == View.VISIBLE) {
                    youtubeCornerMaskView.bringToFront();
                    youtubeCornerMaskView.invalidate();
                }
                yw.evaluateJavascript(repaintJs, null);
            };
            repaintTask.run();
            container.postDelayed(repaintTask, 80L);
            container.postDelayed(repaintTask, 220L);
            container.postDelayed(repaintTask, 450L);
        }
    }

    private void destroyYouTubePlayerInternal() {
        activePlayerInstanceSeq++;
        youtubePipActive = false;
        youtubePlayerIsPlaying = false;
        youtubePlayerMinimized = false;
        youtubePlayerHostVisible = true;
        youtubeSeekDragging = false;
        youtubePlayerPositionSec = 0.0d;
        youtubePlayerDurationSec = 0.0d;
        lastYtPxLeft = Integer.MIN_VALUE;
        lastYtPxTop = Integer.MIN_VALUE;
        lastYtPxWidth = Integer.MIN_VALUE;
        lastYtPxHeight = Integer.MIN_VALUE;
        lastYtVisible = false;
        lastYtMinimized = false;
        lastYtCornerRadiusDp = -1.0d;
        ytLayoutRepaintSeq.incrementAndGet();
        cancelFullscreenHideRunnable();
        stopYouTubeProgressTicker();
        youtubeHasShownInitialControls = false;
        youtubeControlsHideAtMs = 0L;
        youtubeFullscreenControlsVisible = false;
        youtubeCornerMaskView = null;
        youtubeFullscreenOverlayBtn = null;
        youtubeCaptionsBtn = null;
        youtubeCaptionsEnabled = false;
        youtubeSeekBarView = null;
        destroyMiniVisorOverlay();
        refreshYouTubeAutoPipParams();
        Activity destroyAct = getActivity();
        if (youtubeFullscreenActive) {
            youtubeFullscreenActive = false;
            if (destroyAct != null && destroyAct.getWindow() != null) {
                WindowInsetsControllerCompat ctrl = new WindowInsetsControllerCompat(destroyAct.getWindow(), destroyAct.getWindow().getDecorView());
                ctrl.show(WindowInsetsCompat.Type.systemBars());
            }
        }
        if (destroyAct != null) {
            destroyAct.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
        final WebView wv = youtubePlayerWebView;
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
            } catch (Exception ignored) {
            }
            youtubeOverlayHandler.postDelayed(() -> {
                try {
                    wv.destroy();
                } catch (Exception ignored) {
                }
            }, 80L);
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
                    if (json.has("durationSec") && !json.isNull("durationSec")) {
                        double durVal = json.optDouble("durationSec", 0.0d);
                        if (durVal > 0.0d) {
                            youtubePlayerDurationSec = durVal;
                        }
                    }
                    if (json.has("positionSec") && !json.isNull("positionSec") && !youtubeSeekDragging) {
                        double posVal = json.optDouble("positionSec", 0.0d);
                        if (posVal >= 0.0d) {
                            youtubePlayerPositionSec = posVal;
                            youtubeLastProgressUpdateMs = System.currentTimeMillis();
                        }
                    }
                    if ("video_changed".equals(event)) {
                        youtubeHasShownInitialControls = false;
                    } else if ("play".equals(event)) {
                        youtubePlayerIsPlaying = true;
                        updateMiniVisorPlayPauseIcon();
                        refreshYouTubeAutoPipParams();
                        youtubeLastProgressUpdateMs = System.currentTimeMillis();
                        if (!youtubePlayerMinimized && !youtubePipActive && (!youtubeHasShownInitialControls || youtubeFullscreenControlsVisible)) {
                            youtubeHasShownInitialControls = true;
                            showPlayerControls(4000L);
                        }
                    } else if ("pause".equals(event)) {
                        youtubePlayerIsPlaying = false;
                        updateMiniVisorPlayPauseIcon();
                        refreshYouTubeAutoPipParams();
                        if (!youtubePlayerMinimized && !youtubePipActive) {
                            if (youtubeFullscreenActive) {
                                if (youtubeFullscreenControlsVisible) {
                                    showPlayerControls(4000L);
                                }
                            } else {
                                showPlayerControls(0L);
                            }
                        }
                    } else if ("progress".equals(event) && json.has("playing") && !json.isNull("playing")) {
                        boolean nowPlaying = json.optBoolean("playing", youtubePlayerIsPlaying);
                        boolean startedPlaying = !youtubePlayerIsPlaying && nowPlaying;
                        youtubePlayerIsPlaying = nowPlaying;
                        updateMiniVisorPlayPauseIcon();
                        refreshYouTubeAutoPipParams();
                        if (!youtubePlayerMinimized && !youtubePipActive) {
                            if ((startedPlaying && !youtubeHasShownInitialControls)
                                    || (youtubeFullscreenControlsVisible && (startedPlaying || (youtubeFullscreenActive && youtubeHideOverlayRunnable == null && !youtubeSeekDragging)))) {
                                youtubeHasShownInitialControls = true;
                                showPlayerControls(4000L);
                            }
                        }
                    }
                    if (youtubeSeekBarView != null && youtubeFullscreenControlsVisible && !youtubePlayerMinimized && !youtubePipActive) {
                        youtubeSeekBarView.invalidate();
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
                    if (json.has("videoId") && !json.isNull("videoId")) {
                        payload.put("videoId", json.optString("videoId", ""));
                    }
                    if (json.has("title") && !json.isNull("title")) {
                        payload.put("title", json.optString("title", ""));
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
        destroyMiniVisorOverlay();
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
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private int lastImeOffsetCss = -1;
    private boolean lastImeVisible = false;
    private ViewTreeObserver.OnGlobalLayoutListener imeGlobalLayoutListener = null;

    private void syncImeKeyboardToWebView(View decorView, WebView webView, WindowInsetsCompat overrideInsets) {
        if (decorView == null || webView == null) return;
        try {
            WindowInsetsCompat rootInsets = overrideInsets != null ? overrideInsets : ViewCompat.getRootWindowInsets(decorView);
            int imeBottom = rootInsets != null ? rootInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
            int navBottom = rootInsets != null ? rootInsets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom : 0;
            Rect visibleRect = new Rect();
            decorView.getWindowVisibleDisplayFrame(visibleRect);
            int[] decorScreenLoc = new int[2];
            decorView.getLocationOnScreen(decorScreenLoc);
            int decorBottom = decorScreenLoc[1] + decorView.getHeight();
            int[] wvScreenLoc = new int[2];
            webView.getLocationOnScreen(wvScreenLoc);
            int wvBottom = wvScreenLoc[1] + webView.getHeight();
            int frameBottomGap = Math.max(0, decorBottom - visibleRect.bottom);
            int effectiveBottom = Math.max(imeBottom, frameBottomGap);
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            boolean visible = effectiveBottom > Math.max(navBottom + (int) (24 * density), (int) (100 * density));
            int offsetCss = 0;
            if (visible) {
                int obscuredPx = Math.max(0, effectiveBottom - Math.max(0, decorBottom - wvBottom));
                offsetCss = (int) Math.ceil(obscuredPx / density);
            }
            if (visible != lastImeVisible || offsetCss != lastImeOffsetCss) {
                lastImeVisible = visible;
                lastImeOffsetCss = offsetCss;
                String js = "(function(){window.__heImeOffsetPx=" + offsetCss
                    + ";window.dispatchEvent(new CustomEvent('he:keyboard',{detail:{offsetPx:" + offsetCss
                    + ",visible:" + (visible ? "true" : "false") + "}}));})();";
                webView.evaluateJavascript(js, null);
            }
        } catch (Exception ignored) {
        }
    }
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(HeNativeBridgePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (HeNativeBridgePlugin.handleHardwareBackPressed()) {
                    return;
                }
                setEnabled(false);
                try {
                    getOnBackPressedDispatcher().onBackPressed();
                } finally {
                    setEnabled(true);
                }
            }
        });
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
            webView.setVerticalScrollBarEnabled(false);
            webView.setHorizontalScrollBarEnabled(false);
            webView.setScrollbarFadingEnabled(true);
            webView.setScrollBarSize(0);
            webView.setScaleX(1f);
            webView.setScaleY(1f);
            webView.scrollTo(0, 0);
        }
        final View decorView = getWindow() != null ? getWindow().getDecorView() : null;
        final ViewGroup contentRoot = findViewById(android.R.id.content);
        if (decorView != null && contentRoot != null && webView != null) {
            View imeTrackerView = new View(this);
            imeTrackerView.setClickable(false);
            imeTrackerView.setFocusable(false);
            imeTrackerView.setAlpha(0f);
            contentRoot.addView(imeTrackerView, 0, new FrameLayout.LayoutParams(1, 1));
            ViewCompat.setOnApplyWindowInsetsListener(imeTrackerView, (v, insets) -> {
                webView.post(() -> syncImeKeyboardToWebView(decorView, webView, insets));
                return insets;
            });
            ViewCompat.setWindowInsetsAnimationCallback(
                decorView,
                new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                    @NonNull
                    @Override
                    public WindowInsetsCompat onProgress(
                            @NonNull WindowInsetsCompat insets,
                            @NonNull List<WindowInsetsAnimationCompat> runningAnimations
                    ) {
                        syncImeKeyboardToWebView(decorView, webView, insets);
                        return insets;
                    }

                    @Override
                    public void onEnd(@NonNull WindowInsetsAnimationCompat animation) {
                        webView.post(() -> syncImeKeyboardToWebView(decorView, webView, null));
                    }
                }
            );
            imeGlobalLayoutListener = () -> syncImeKeyboardToWebView(decorView, webView, null);
            decorView.getViewTreeObserver().addOnGlobalLayoutListener(imeGlobalLayoutListener);
            ViewCompat.requestApplyInsets(imeTrackerView);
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
        if (!inPip) {
            HeNativeBridgePlugin.clearWasInYouTubePip();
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
        boolean screenPipActive = HeNativeBridgePlugin.isScreenSharePipEnabled();
        boolean bgAudioActive = HeNativeBridgePlugin.isBackgroundAudioEnabled();
        HeNativeBridgePlugin.notifyAppPaused(inPip || screenPipActive || bgAudioActive);
        if (inPip || screenPipActive || bgAudioActive) {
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
        boolean inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && isInPictureInPictureMode();
        boolean screenPipActive = HeNativeBridgePlugin.isScreenSharePipEnabled();
        boolean bgAudioActive = HeNativeBridgePlugin.isBackgroundAudioEnabled();
        WebView webView = bridge != null ? bridge.getWebView() : null;
        if (!inPip && !isChangingConfigurations()) {
            if (!HeNativeBridgePlugin.handleYouTubePipDismissedOnStop(webView)) {
                HeNativeBridgePlugin.notifyAppPaused(screenPipActive || bgAudioActive);
            }
        }
        super.onStop();
        if ((inPip || screenPipActive || bgAudioActive) && webView != null) {
            webView.onResume();
            webView.resumeTimers();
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
        } else if (!HeNativeBridgePlugin.isBackgroundAudioEnabled()
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !isInPictureInPictureMode()) {
            HeNativeBridgePlugin.tryAutoEnterYouTubePip(this);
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
        if (imeGlobalLayoutListener != null && getWindow() != null && getWindow().getDecorView() != null) {
            try {
                getWindow().getDecorView().getViewTreeObserver().removeOnGlobalLayoutListener(imeGlobalLayoutListener);
            } catch (Exception ignored) {
            }
            imeGlobalLayoutListener = null;
        }
        if (!isChangingConfigurations()) {
            HeNativeBridgePlugin.clearScreenSharePipState();
            HeNativeBridgePlugin.clearBackgroundAudioState(this);
        }
        super.onDestroy();
    }
}
"""



HE_AUDIO_CALL_SERVICE_JAVA = """package br.familia.he;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

public class HeAudioCallService extends Service {
    public static final String ACTION_START = "br.familia.he.action.AUDIO_CALL_START";
    public static final String ACTION_STOP = "br.familia.he.action.AUDIO_CALL_STOP";
    public static final String EXTRA_MODE = "audio_mode";

    private static final String CHANNEL_ID = "he_audio_call";
    private static final String CHANNEL_NAME = "Áudio em segundo plano";
    private static final int NOTIFICATION_ID = 4401;
    private static final long WAKE_LOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L;

    private static volatile boolean running = false;
    private PowerManager.WakeLock wakeLock = null;

    public static boolean isRunning() {
        return running;
    }

    public static void startOrUpdate(Context context, String mode) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        Intent intent = new Intent(appCtx, HeAudioCallService.class);
        intent.setAction(ACTION_START);
        intent.putExtra(EXTRA_MODE, "call".equals(mode) ? "call" : "listen");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(appCtx, intent);
            } else {
                appCtx.startService(intent);
            }
        } catch (Exception ignored) {
            // Avoid crashing on strict background launch restrictions
        }
    }

    public static void stop(Context context) {
        if (context == null || !running) return;
        Context appCtx = context.getApplicationContext();
        Intent intent = new Intent(appCtx, HeAudioCallService.class);
        intent.setAction(ACTION_STOP);
        try {
            appCtx.stopService(intent);
        } catch (Exception ignored) {
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            releaseWakeLock();
            running = false;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    stopForeground(STOP_FOREGROUND_REMOVE);
                } else {
                    stopForeground(true);
                }
            } catch (Exception ignored) {
            }
            stopSelf();
            return START_NOT_STICKY;
        }

        String mode = intent != null ? intent.getStringExtra(EXTRA_MODE) : "listen";
        if (!"call".equals(mode)) {
            mode = "listen";
        }

        ensureChannel();
        Notification notification = buildNotification(mode);
        startForegroundSafely(notification, mode);
        acquireWakeLock();
        running = true;
        return START_NOT_STICKY;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null && manager.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("Mantém o áudio da escuta ou ligação ativo em segundo plano");
                channel.setSound(null, null);
                channel.enableVibration(false);
                channel.setShowBadge(false);
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification(String mode) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int iconRes = getApplicationInfo().icon != 0
            ? getApplicationInfo().icon
            : android.R.drawable.ic_btn_speak_now;

        String title = "call".equals(mode) ? "Ligação de áudio ativa" : "Ouvindo áudio do aparelho";
        String body = "Toque para voltar ao aplicativo.";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setContentIntent(contentIntent)
            .build();
    }

    private void startForegroundSafely(Notification notification, String mode) {
        boolean hasMicPerm = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED;
        boolean wantMicType = "call".equals(mode) && hasMicPerm;

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if (wantMicType && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                }
                startForeground(NOTIFICATION_ID, notification, fgsType);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception firstErr) {
            if (wantMicType && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                    );
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HeApp::AudioCallWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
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
    AUDIO_CALL_SERVICE_PATH.write_text(HE_AUDIO_CALL_SERVICE_JAVA, encoding="utf-8")
    MAIN_ACTIVITY_PATH.write_text(MAIN_ACTIVITY_JAVA, encoding="utf-8")
    gradle_status = update_app_build_gradle()

    if "registerPlugin(HeNativeBridgePlugin.class)" not in MAIN_ACTIVITY_PATH.read_text(encoding="utf-8"):
        print("::error::MainActivity.java missing HeNativeBridgePlugin registration.", file=sys.stderr)
        return 1

    print(
        f"HeNativeBridgePlugin.java, HeAudioCallService.java and MainActivity.java configured. "
        f"app/build.gradle: {gradle_status}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
