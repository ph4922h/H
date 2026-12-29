import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

function read(rel: string): string {
  return fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
}

test('v1.3.9 invariants: auto-hide fullscreen controls, Biblioteca folders, timeout safety, tap highlight removal, 74f6305 mini visor, touch reinit', () => {
  const nativePy = read('.github/scripts/configure-he-native.py');
  const playerView = read('src/components/YouTubePlayerView.tsx');
  const sessionHook = read('src/hooks/useYouTubeSession.ts');

  // Version bump
  assert.match(nativePy, /TARGET_VERSION_CODE = 26/);
  assert.match(nativePy, /TARGET_VERSION_NAME = "1\.4\.3"/);

  // 1. Fullscreen controls auto-hide increased to 4 seconds
  assert.match(nativePy, /showPlayerControls\(4000L\);/);
  // Playlist autoplay & listId support
  assert.match(nativePy, /YT_LIST_ID_PATTERN/);
  assert.match(nativePy, /player\.nextVideo\(\)/);
  // Thumb leak removed (only visible when minimized, not leaking on transitions/expanded)
  assert.match(playerView, /isMinimized && video \?/);
  assert.doesNotMatch(playerView, /!playerReadyLocal && video \? \(\s*<div[^>]*>\s*<img/);
  // Useless sync failure banner removed
  assert.doesNotMatch(sessionHook, /'Falha ao sincronizar com o aparelho E\.'/);
  // Discard audio outside PiP
  assert.match(playerView, /addNativePauseListener/);
  assert.match(nativePy, /ytWv\.pauseTimers\(\);/);

  assert.match(nativePy, /showPlayerControls\((?:3000L|4000L)\)/);
  assert.match(nativePy, /btn\.animate\(\)\.cancel\(\);/);
  assert.match(nativePy, /seekBar\.animate\(\)\.cancel\(\);/);
  assert.match(nativePy, /playing: isPl/);

  // 2. Biblioteca folders (/playlist) never blocked or trapped in overlay
  assert.match(nativePy, /isYouTubeWatchOnlyUrl/);
  assert.doesNotMatch(nativePy, /isYouTubeWatchOrPlaylistUrl/);
  assert.match(nativePy, /isPlaylistHref/);
  assert.doesNotMatch(nativePy, /'https:\/\/www\.youtube\.com\/playlist\?list='/);

  // 3. Timeout during active video keeps video & app open
  assert.doesNotMatch(sessionHook, /errorCode: 'preparing_timeout'/);
  assert.match(sessionHook, /if \(phaseRef\.current !== 'waiting_auth' && phaseRef\.current !== 'idle'\)/);
  assert.match(sessionHook, /if \(isTimeoutErr && hasActiveVideo\)/);
  assert.match(sessionHook, /if \(hasActiveVideo && \(isTimeoutErr \|\| normalizedCode === 'api_load_failed'\)\)/);

  // 4. Duplicate gray hold/release highlight removed
  assert.match(nativePy, /he-no-tap-highlight/);
  assert.match(nativePy, /-webkit-tap-highlight-color:transparent!important/);
  assert.match(nativePy, /wv\.setLongClickable\(false\)/);
  assert.match(nativePy, /wv\.setOnLongClickListener\(v -> true\)/);

  // 5. Minimized visor: no setClipToOutline black-box on WebView, compositor keepalive, delayed post-resize repaint, non-clickable visor preserved
  assert.doesNotMatch(nativePy, /performMarginNudge/);
  assert.match(nativePy, /#he-compositor-keepalive/);
  assert.match(nativePy, /youtubeCornerMaskView/);
  assert.match(nativePy, /container\.setBackground\(null\)/);
  assert.match(nativePy, /ytLayoutRepaintSeq/);
  assert.match(nativePy, /if \(!radiusChanged && !boundsChanged && !minChanged\)/);
  assert.match(nativePy, /if \(youtubePlayerMinimized\) \{\s*return false;/);
  assert.match(playerView, /h-full aspect-video rounded-2xl overflow-hidden bg-black shrink-0 relative pointer-events-none select-none/);
  assert.match(playerView, /flex-1 flex items-center justify-center px-2/);

  // 7. Touch identification always re-initialized across SPA & page events
  assert.match(nativePy, /window\.__heYtReinitTouch/);
  assert.match(nativePy, /yt-navigate-finish/);
  assert.match(nativePy, /YTM-MEDIA-ITEM/);
  assert.doesNotMatch(nativePy, /if\(window\.__heShortsBlocked\)\{if\(window\.__heApplyShortsBlock\)window\.__heApplyShortsBlock\(\);return;\}/);

  // 8. Regressão: sem TDZ de handleManualPlayPause e sem tela ErrorBoundary
  const declIdx = playerView.indexOf('const handleManualPlayPause =');
  const listenerIdx = playerView.indexOf('addNativePauseListener(');
  assert.ok(declIdx > 0 && listenerIdx > declIdx, 'addNativePauseListener deve ficar após handleManualPlayPause');
  assert.match(playerView, /handleManualPlayPauseRef\.current = handleManualPlayPause/);
  const appSrc = read('src/App.tsx');
  assert.doesNotMatch(appSrc, /ErrorBoundary/);
  assert.equal(fs.existsSync(new URL('../src/components/ErrorBoundary.tsx', import.meta.url)), false);

  // 9. Playlist propagation, auto-next queue fix, and clean square thumbnails
  assert.match(nativePy, /extractYouTubeListIdNative/);
  assert.match(nativePy, /extractYouTubeListIndexNative/);
  assert.match(nativePy, /if \(!listId && videoId\) \{ pConfig\.videoId = videoId; \}/);
  assert.match(nativePy, /he-clean-thumbs/);
  assert.match(nativePy, /object-fit:contain!important/);
  assert.match(playerView, /if \(!video\.listId && video\.videoId\)/);
  assert.match(playerView, /object-contain bg-transparent/);
  assert.match(sessionHook, /extractYouTubeListId\(signal\.videoUrl\)/);

  // 10. Pause keep-position (no seekTo(0)), visor on top of YouTube browser, transparent browse button, seamless switch
  assert.match(nativePy, /pause_keep/);
  assert.doesNotMatch(nativePy, /window\.__heYtApplyCommand\('pause',0,900,1\.5\)/);
  assert.match(nativePy, /youtubeBrowserContainer/);
  assert.match(nativePy, /youtubeMiniVisorOverlay/);
  assert.match(playerView, /data-testid="youtube_browse_button"/);
  assert.match(playerView, /expand_from_browser/);
  assert.match(sessionHook, /pendingSwitchRef/);
  assert.match(sessionHook, /openBrowserFromPlayer/);

  // 11. v1.4.3: divider between Home and red YouTube, Playlist badge above left, concentric 12dp native visor mask, auto-PiP, seek ping-pong guard, H-master playlist sync
  assert.match(playerView, /text-\[#FF0000\]/);
  assert.match(nativePy, /tryAutoEnterYouTubePip/);
  assert.match(nativePy, /refreshYouTubeAutoPipParams/);
  assert.match(nativePy, /maskRadiusPx = 12f/);
  assert.match(sessionHook, /lastLocalSeekAtMsRef/);
  assert.match(sessionHook, /reportLocalVideoChanged/);
});
