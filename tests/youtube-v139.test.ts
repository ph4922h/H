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
  assert.match(nativePy, /TARGET_VERSION_CODE = 27/);
  assert.match(nativePy, /TARGET_VERSION_NAME = "1\.4\.4"/);

  // Fullscreen & initial controls
  assert.match(nativePy, /showPlayerControls\(4000L\);/);
  assert.match(nativePy, /youtubeHasShownInitialControls/);
  assert.match(nativePy, /youtubeControlsHideAtMs/);
  assert.match(nativePy, /btn\.animate\(\)\.cancel\(\);/);
  assert.match(nativePy, /seekBar\.animate\(\)\.cancel\(\);/);
  assert.match(nativePy, /playing: isPl/);

  // Playlist autoplay & listId support
  assert.match(nativePy, /YT_LIST_ID_PATTERN/);
  assert.match(nativePy, /player\.nextVideo\(\)/);
  assert.match(nativePy, /payload\.put\("videoId", json\.optString\("videoId", ""\)\)/);
  assert.match(nativePy, /payload\.put\("title", json\.optString\("title", ""\)\)/);

  // Minimized Home visor uses live native video (no static img thumb overlay) + concentric 12dp rounding + 4dp padding
  assert.doesNotMatch(playerView, /<img/);
  assert.match(playerView, /rounded-2xl bg-\[#11141B\] border border-white\/\[0\.14\] shadow-2xl overflow-hidden select-none p-1/);
  assert.match(playerView, /w-full h-full rounded-xl overflow-hidden bg-black relative pointer-events-none select-none/);
  assert.match(playerView, /cornerRadiusDp: isFullscreenLandscape \? 0 : isMinimized \? 12 : 16/);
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
  assert.match(nativePy, /SOFT_INPUT_ADJUST_RESIZE/);
  assert.match(nativePy, /youtubeKeyboardVisible/);
  assert.match(nativePy, /dialogRoot\.setFocusableInTouchMode\(false\)/);
  assert.doesNotMatch(nativePy, /'https:\/\/www\.youtube\.com\/watch\?list='/);
  assert.doesNotMatch(nativePy, /'https:\/\/www\.youtube\.com\/playlist\?list='/);

  // Erro 4a, 4b, 5: Floating Playlist badge (no layout shift) + Home YouTube button always opens browser cleanly
  assert.match(playerView, /bottom-full left-0 pb-2 pointer-events-none z-10/);
  assert.match(appSrc, /open_youtube_button[\s\S]*?yt\.openBrowser\(\)/);
  assert.match(appSrc, /key=\{yt\.browserOpenSeq\}/);
  assert.match(browserView, /payload\.reason !== 'reopen' && payload\.reason !== 'programmatic'/);

  // Timeout during active video keeps video & app open
  assert.doesNotMatch(sessionHook, /errorCode: 'preparing_timeout'/);
  assert.match(sessionHook, /if \(phaseRef\.current !== 'waiting_auth' && phaseRef\.current !== 'idle'\)/);
  assert.match(sessionHook, /if \(isTimeoutErr && hasActiveVideo\)/);
  assert.match(sessionHook, /if \(hasActiveVideo && \(isTimeoutErr \|\| normalizedCode === 'api_load_failed'\)\)/);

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
  assert.match(playerView, /if \(!video\.listId && video\.videoId\)/);
  assert.match(sessionHook, /extractYouTubeListId\(signal\.videoUrl\)/);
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
