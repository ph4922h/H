import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function read(rel: string): string {
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
}

test('v1.4.4 invariants: search/chips/library fixes, floating Playlist badge, live minimized visor, H-master sync, seekbar countdown, render crash guard, PiP X end session', () => {
  const nativePy = read('.github/scripts/configure-he-native.py');
  const playerView = read('src/components/YouTubePlayerView.tsx');
  const browserView = read('src/components/YouTubeBrowserView.tsx');
  const sessionHook = read('src/hooks/useYouTubeSession.ts');
  const appSrc = read('src/App.tsx');

  // Version bump
  assert.match(nativePy, /TARGET_VERSION_CODE = 32/);
  assert.match(nativePy, /TARGET_VERSION_NAME = "1\.4\.9"/);

  // Fullscreen & initial controls
  assert.match(nativePy, /showPlayerControls\(4000L\);/);
  assert.match(nativePy, /youtubeHasShownInitialControls/);
  assert.match(nativePy, /youtubeControlsHideAtMs/);
  assert.match(nativePy, /btn\.animate\(\)\.cancel\(\);/);
  assert.match(nativePy, /seekBar\.animate\(\)\.cancel\(\);/);
  assert.match(nativePy, /playing: isPl/);

  // Playlist autoplay & listId support
  assert.match(nativePy, /YT_LIST_ID_PATTERN/);
  assert.match(nativePy, /target\.nextVideo\(\)/);
  assert.match(nativePy, /payload\.put\("videoId", json\.optString\("videoId", ""\)\)/);
  assert.match(nativePy, /payload\.put\("title", json\.optString\("title", ""\)\)/);

  // Minimized Home visor uses live native video (no static img thumb overlay) + concentric 12dp rounding + 4dp padding
  assert.doesNotMatch(playerView, /<img/);
  assert.match(playerView, /rounded-2xl bg-\[#11141B\] border border-white\/\[0\.14\] shadow-2xl overflow-hidden select-none p-1/);
  assert.match(playerView, /w-full h-full rounded-xl overflow-hidden bg-black relative pointer-events-none select-none/);
  assert.match(playerView, /cornerRadiusDp: curFullscreen \? 0 : curMinimized \? 12 : 16/);
  assert.match(nativePy, /maskRadiusPx = 12f/);

  // Useless sync failure banner removed
  assert.doesNotMatch(sessionHook, /'Falha ao sincronizar com o aparelho E\.'/);

  // Discard audio outside PiP WITHOUT global WebView.pauseTimers()
  assert.match(playerView, /addNativePauseListener/);
  assert.doesNotMatch(nativePy, /ytWv\.pauseTimers\(\);/);

  // Erro 1, 2, 3: Search focus/IME, filter chips, and Biblioteca playlists (/playlist without v=) never blocked/frozen
  assert.match(nativePy, /isYouTubeWatchOnlyUrl/);
  assert.doesNotMatch(nativePy, /isYouTubeWatchOrPlaylistUrl/);
  assert.match(nativePy, /isPlaylistHref/);
  assert.match(nativePy, /isEditableOrSearch/);
  assert.match(nativePy, /isNonVideoUiNode/);
  assert.match(nativePy, /VIDEO_CARD_TAGS/);
  assert.match(nativePy, /SOFT_INPUT_ADJUST_NOTHING/);
  assert.match(nativePy, /youtubeKeyboardVisible/);
  assert.match(nativePy, /dialogRoot\.setFocusableInTouchMode\(false\)/);
  assert.doesNotMatch(nativePy, /'https:\/\/www\.youtube\.com\/watch\?list='/);
  assert.doesNotMatch(nativePy, /'https:\/\/www\.youtube\.com\/playlist\?list='/);

  // Erro 4a, 4b, 5: Floating Playlist badge (no layout shift) + Home YouTube button always opens browser cleanly
  assert.doesNotMatch(playerView, />\s*Playlist\s*</);
  assert.match(appSrc, /open_youtube_button[\s\S]*?yt\.openBrowser\(\)/);
  assert.match(appSrc, /key=\{yt\.browserOpenSeq\}/);
  assert.match(browserView, /payload\.reason !== 'reopen' && payload\.reason !== 'programmatic'/);

  // Timeout during active video keeps video & app open
  assert.doesNotMatch(sessionHook, /errorCode: 'preparing_timeout'/);
  assert.match(sessionHook, /if \(phaseRef\.current !== 'waiting_auth' && phaseRef\.current !== 'idle'\)/);
  assert.match(sessionHook, /if \(!hasActiveVideo\)/);
  assert.match(sessionHook, /if \(hasActiveVideo\)/);

  // Tap highlight removal & touch reinit
  assert.match(nativePy, /he-no-tap-highlight/);
  assert.match(nativePy, /-webkit-tap-highlight-color:transparent!important/);
  assert.match(nativePy, /wv\.setLongClickable\(false\)/);
  assert.match(nativePy, /wv\.setOnLongClickListener\(v -> true\)/);
  assert.match(nativePy, /window\.__heYtReinitTouch/);
  assert.match(nativePy, /yt-navigate-finish/);
  assert.match(nativePy, /YTM-MEDIA-ITEM/);

  // No compositor black-box & non-clickable minimized visor
  assert.doesNotMatch(nativePy, /performMarginNudge/);
  assert.match(nativePy, /#he-compositor-keepalive/);
  assert.match(nativePy, /youtubeCornerMaskView/);
  assert.match(nativePy, /container\.setBackground\(null\)/);
  assert.match(nativePy, /ytLayoutRepaintSeq/);
  assert.match(nativePy, /if \(!radiusChanged && !boundsChanged && !minChanged\)/);
  assert.match(nativePy, /if \(youtubePlayerMinimized\) \{\s*return false;/);

  // Regressão: sem TDZ de handleManualPlayPause e sem tela ErrorBoundary
  const declIdx = playerView.indexOf('const handleManualPlayPause =');
  const listenerIdx = playerView.indexOf('addNativePauseListener(');
  assert.ok(declIdx > 0 && listenerIdx > declIdx, 'addNativePauseListener deve ficar após handleManualPlayPause');
  assert.match(playerView, /handleManualPlayPauseRef\.current = handleManualPlayPause/);
  assert.doesNotMatch(appSrc, /ErrorBoundary/);
  assert.equal(fs.existsSync(new URL('../src/components/ErrorBoundary.tsx', import.meta.url)), false);

  // Playlist propagation, pause keep-position, mini visor over YouTube, auto-PiP, H-master playlist sync
  assert.match(nativePy, /extractYouTubeListIdNative/);
  assert.match(nativePy, /extractYouTubeListIndexNative/);
  assert.match(nativePy, /if \(!listId && videoId\) \{ pConfig\.videoId = videoId; \}/);
  assert.match(nativePy, /he-clean-thumbs/);
  assert.match(nativePy, /object-fit:contain!important/);
  assert.match(playerView, /if \(video\.videoId\)/);
  assert.doesNotMatch(sessionHook, /extractYouTubeListId\(signal\.videoUrl\)/);
  assert.match(nativePy, /pause_keep/);
  assert.doesNotMatch(nativePy, /window\.__heYtApplyCommand\('pause',0,900,1\.5\)/);
  assert.match(nativePy, /youtubeBrowserContainer/);
  assert.match(nativePy, /youtubeMiniVisorOverlay/);
  assert.match(playerView, /data-testid="youtube_browse_button"/);
  assert.match(playerView, /expand_from_browser/);
  assert.match(sessionHook, /pendingSwitchRef/);
  assert.match(sessionHook, /openBrowserFromPlayer/);
  assert.match(playerView, /text-\[#FF0000\]/);
  assert.match(nativePy, /tryAutoEnterYouTubePip/);
  assert.match(nativePy, /refreshYouTubeAutoPipParams/);
  assert.match(sessionHook, /lastLocalSeekAtMsRef/);
  assert.match(sessionHook, /reportLocalVideoChanged/);

  // Erro 9 & 10: Safe render process handling + async destroy + PiP X end session
  assert.match(nativePy, /onRenderProcessGone/);
  assert.match(nativePy, /postDelayed\(\(\) -> \{\s*try \{\s*wv\.destroy\(\);/);
  assert.match(nativePy, /handleYouTubePipDismissedOnStop/);
  assert.match(nativePy, /wasInYouTubePip/);
});

test('v1.4.5 invariants: Erros 1-9 (no Tempo esgotado/error popup, playlist order guard, Home icon, unified visor, IME safe resize, library block, drag from buttons, call rejection feedback)', () => {
  const nativePy = read('.github/scripts/configure-he-native.py');
  const playerView = read('src/components/YouTubePlayerView.tsx');
  const browserView = read('src/components/YouTubeBrowserView.tsx');
  const sessionHook = read('src/hooks/useYouTubeSession.ts');
  const rtcHook = read('src/hooks/useHeRtcSession.ts');

  // Erro 1 & 7: Zero "Tempo esgotado" / "Vídeo indisponível" overlay/modal and silent render process recovery
  assert.doesNotMatch(nativePy, /Tempo esgotado/);
  assert.doesNotMatch(nativePy, /Vídeo indisponível/);
  assert.doesNotMatch(playerView, /'Tempo esgotado'/);
  assert.doesNotMatch(playerView, /'Vídeo indisponível'/);
  assert.match(browserView, /phase === 'expired' \|\| phase === 'error'/);
  assert.match(playerView, /if \(phase === 'expired' \|\| phase === 'error'\)/);
  assert.doesNotMatch(nativePy, /O player do YouTube falhou ao reproduzir/);

  // Erro 2: Playlist positioning never emits premature index 0 video_changed
  assert.match(nativePy, /awaitingPlaylistTargetId/);
  assert.match(playerView, /awaitingPlaylistTargetId/);

  // Erro 3: House icon replaces back arrow inside YouTube browser
  assert.match(nativePy, /createHomeDrawable/);
  assert.match(nativePy, /backBtn\.setImageDrawable\(createHomeDrawable/);

  // Erro 4: Home-screen minimized visor unified with native overlay while keeping playerHostRef mounted
  assert.match(nativePy, /youtubePlayerHostVisible/);
  assert.match(nativePy, /\(isYouTubeBrowserVisible\(\) \|\| youtubePlayerMinimized\) && !youtubePipActive/);
  assert.match(playerView, /if \(useNativePlayer && isMinimized && !isInPip\)/);
  assert.match(playerView, /w-0 h-0 overflow-hidden opacity-0 pointer-events-none/);
  assert.match(nativePy, /if \(browserVis\) \{\s*youtubePlayerMinimized = true;/);

  // Erro 5: SOFT_INPUT_ADJUST_NOTHING + clamped bottom padding so WebView never collapses
  assert.match(nativePy, /SOFT_INPUT_ADJUST_NOTHING/);
  assert.match(nativePy, /maxSafeBottom/);

  // Erro 6: "You" / Library tab allowed, only playlists inside it blocked
  assert.match(nativePy, /isYouTubeLibraryOrPlaylistUri/);
  assert.match(nativePy, /isBlockedLibraryOrPlaylistHref/);
  assert.doesNotMatch(nativePy, /"\/feed\/you"\.equals/);
  assert.doesNotMatch(nativePy, /isLibNav=/);

  // Erro 8: Visor shifted right + drag allowed even from buttons
  assert.match(nativePy, /int visorLeft = 0;/);
  assert.match(nativePy, /public boolean onInterceptTouchEvent\(MotionEvent ev\)/);
  assert.doesNotMatch(playerView, /if \(target\?\.closest\('button'\)\) return;/);
  assert.match(playerView, /onClickCapture=/);

  // Erro 9: Surface rejected call feedback instead of silent disappearance
  assert.match(rtcHook, /hadPendingOutgoing/);
  assert.match(sessionHook, /setErrorMessage\(null\)/);
});


test('v1.4.7 invariants: remote screen touch control icon + DataChannel, Home visor stability fix, single-video playlist removal', () => {
  const nativePy = read('.github/scripts/configure-he-native.py');
  const playerView = read('src/components/YouTubePlayerView.tsx');
  const browserView = read('src/components/YouTubeBrowserView.tsx');
  const sessionHook = read('src/hooks/useYouTubeSession.ts');
  const rtcHook = read('src/hooks/useHeRtcSession.ts');
  const viewer = read('src/components/FullscreenScreenViewer.tsx');

  // Screen share remote touch control (button with finger pointing left + phone, tap/swipe DataChannel)
  assert.match(viewer, /export function RemoteTouchControlIcon/);
  assert.match(viewer, /data-testid="screen_share_remote_control_toggle"/);
  assert.match(viewer, /data-testid="screen_share_remote_touch_layer"/);
  assert.match(rtcHook, /dc\.label !== 'screen_controls'/);
  assert.match(rtcHook, /sendScreenRemoteCommand/);

  // Home screen miniplayer visor stability: ref-backed layout polling + native transientZeroHide guard
  assert.match(playerView, /measureNativeHostLayoutRef\.current\(\)/);
  assert.match(nativePy, /transientZeroHide/);
  assert.match(nativePy, /else if \(!youtubePlayerMinimized\)/);

  // Playlist mode & badge completely removed; playlists resolve to first video only + prev/next hidden
  assert.doesNotMatch(playerView, />\s*Playlist\s*</);
  assert.match(nativePy, /\.ytp-prev-button, \.ytp-next-button/);
  assert.match(nativePy, /resolveAndPlayFirstPlaylistVideo/);
  assert.match(browserView, /null,\s*null,/);
  assert.doesNotMatch(sessionHook, /extractYouTubeListId/);
});

test('v1.4.8 invariants: keyboard message box offset, no touch ripples/phrases, 3-button Android nav bar, PiP retention, flush-left visor with #11141B mask', () => {
  const nativePy = read('.github/scripts/configure-he-native.py');
  const viewer = read('src/components/FullscreenScreenViewer.tsx');
  const rtcHook = read('src/hooks/useHeRtcSession.ts');

  // 1. Message box rises above native Android IME keyboard via WindowInsets + visualViewport
  assert.match(nativePy, /WindowInsetsCompat\.Type\.ime\(\)/);
  assert.match(nativePy, /window\.__heImeOffsetPx=/);
  assert.match(viewer, /useKeyboardOffset/);
  assert.match(viewer, /keyboardOffsetPx > 0/);

  // 2. Huge blue touch ripple circle removed + "Controle por toque ativo" phrase removed
  assert.doesNotMatch(viewer, /touchRipples|animate-ping/);
  assert.doesNotMatch(viewer, /Controle por toque ativo/);

  // 3. New upright hand+concentric rings icon + 3-button Android nav bar without background/gray press states
  assert.match(viewer, /data-testid="screen_share_android_nav_bar"/);
  assert.match(viewer, /data-testid="remote_nav_back"/);
  assert.match(viewer, /data-testid="remote_nav_home"/);
  assert.match(viewer, /data-testid="remote_nav_recents"/);
  assert.match(viewer, /bg-transparent border-0 shadow-none/);
  assert.match(viewer, /remote_nav/);
  assert.match(rtcHook, /type: 'remote_nav'/);

  // 4. Leaving app during screen share keeps WebRTC live in native Android PiP
  assert.doesNotMatch(rtcHook, /bgScreenRetryPendingRef\.current = true;[\s\S]{0,80}markScreenRecoveryTimedOut\(\);[\s\S]{0,40}\}, \[markScreenRecoveryTimedOut\]\);/);
  assert.match(nativePy, /boolean screenPipActive = HeNativeBridgePlugin\.isScreenSharePipEnabled\(\);/);

  // 5. Visor extends flush-left with right-only rounding, video shifted right, and #11141B paper-mat mask
  assert.match(nativePy, /int visorLeft = 0;/);
  assert.match(nativePy, /int videoLeftPad = \(int\) Math\.round\(12 \* density\);/);
  assert.match(nativePy, /visorBg\.setCornerRadius\(16f \* density\)/);
  assert.match(nativePy, /maskInsetPx = 2f \* maskDensity/);
});

test('v1.4.9 invariants: SimpleModal keyboard lift, isolated screen-share input lift, rounded-left visor, matching touch button colors, no unavailable control banner', () => {
  const nativePy = read('.github/scripts/configure-he-native.py');
  const viewer = read('src/components/FullscreenScreenViewer.tsx');
  const modals = read('src/components/SimpleActionModals.tsx');
  const rtcHook = read('src/hooks/useHeRtcSession.ts');
  const kbHook = read('src/lib/useKeyboardOffset.ts');

  assert.match(kbHook, /he:keyboard/);
  assert.match(modals, /useKeyboardOffset/);
  assert.match(modals, /paddingBottom: `\$\{keyboardOffsetPx\}px`/);
  assert.match(nativePy, /WindowInsetsAnimationCompat\.Callback/);
  assert.match(nativePy, /visorBg\.setCornerRadius\(16f \* density\)/);
  assert.doesNotMatch(rtcHook, /Canal de controle indisponível no momento\./);
  assert.match(viewer, /data-testid="screen_share_android_nav_bar"/);
  assert.match(viewer, /screen_share_remote_control_toggle[\s\S]*?bg-\[#5C94FF\] border-\[#7AA8FF\] text-\[#070A10\]/);
});
