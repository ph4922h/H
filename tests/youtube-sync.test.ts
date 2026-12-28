import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MAX_ACTION_SEQ,
  YOUTUBE_AUTH_EXPIRED_MESSAGE,
  YOUTUBE_AUTH_PROMPT_TEXT,
  YOUTUBE_AUTH_TIMEOUT_MS,
  YOUTUBE_H_APP_HOST,
  YOUTUBE_OFFICIAL_HOME_URL,
  YOUTUBE_PLAYER_PAGE_PATH,
  YOUTUBE_PREFERRED_QUALITY,
  YOUTUBE_READY_TIMEOUT_MS,
  YOUTUBE_REFERRER_POLICY,
  YOUTUBE_SHORTS_BLOCKED_MESSAGE,
  buildOfficialYouTubeWatchUrl,
  buildSelectedVideoFromUrlOrId,
  buildYouTubeEmbedOrigin,
  buildYouTubeEmbedReferer,
  buildYouTubeOfficialEmbedUrl,
  buildYouTubePlayerPageUrl,
  buildYouTubeThumbnailUrl,
  computeExpectedPositionSec,
  decideRemotePlaybackCommand,
  evaluateIncomingYouTubeSignal,
  extractYouTubeVideoId,
  formatPlaybackTime,
  formatYouTubeQualityLabel,
  generateUniqueYouTubeId,
  getYouTubePhaseLabel,
  isAllowedYouTubePlayerNavigation,
  isGoogleAuthUrl,
  isOfficialYouTubeHost,
  isYouTubeShortsUrl,
  mapYouTubeIFrameError,
  mergeYouTubeSignalTransaction,
  resolveHandshakeStartPositionSec,
  resolveYouTubeEmbedAppHost,
  shouldExpireYouTubeAuth,
  shouldSeekForDrift,
  shouldTimeoutPreparing,
  validateYouTubeSignalPayload,
  type YouTubeSignalDoc,
} from '../src/lib/youtubeHelpers.ts';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function makeSignal(overrides: Partial<YouTubeSignalDoc> = {}): YouTubeSignalDoc {
  return {
    type: 'youtube_sync',
    status: 'waiting_auth',
    fromUid: 'uid-h',
    toUid: 'uid-e',
    originUid: 'uid-e',
    requestId: 'yt_req_1',
    sessionId: 'yt_ses_1',
    actionSeq: 2,
    videoId: 'dQw4w9WgXcQ',
    videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    videoTitle: 'Teste Oficial',
    promptText: YOUTUBE_AUTH_PROMPT_TEXT,
    positionSec: 12,
    playbackRate: 1,
    preferredQuality: YOUTUBE_PREFERRED_QUALITY,
    hReady: true,
    eReady: true,
    hPlaying: false,
    ePlaying: false,
    errorCode: null,
    errorMessage: null,
    expiresAtMs: Date.now() + 30_000,
    refTimeMs: Date.now(),
    ...overrides,
  };
}

test('identificação de IDs e URLs oficiais do YouTube (watch, youtu.be, shorts, live, embed, ID puro)', () => {
  assert.equal(YOUTUBE_OFFICIAL_HOME_URL, 'https://www.youtube.com/');
  assert.equal(extractYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42'),
    'dQw4w9WgXcQ',
  );
  assert.equal(
    extractYouTubeVideoId('https://m.youtube.com/watch?v=AbC123_-xyz'),
    'AbC123_-xyz',
  );
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?si=abc'), 'dQw4w9WgXcQ');
  // Shorts são estritamente bloqueados
  assert.equal(isYouTubeShortsUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ'), true);
  assert.equal(isYouTubeShortsUrl('https://m.youtube.com/shorts/dQw4w9WgXcQ?feature=share'), true);
  assert.equal(isYouTubeShortsUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), false);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');

  // Rejeita hosts não oficiais, protocolos inválidos ou IDs malformados
  assert.equal(extractYouTubeVideoId('https://evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeVideoId('javascript:alert(1)'), null);
  assert.equal(extractYouTubeVideoId('curto'), null);
  assert.equal(extractYouTubeVideoId(''), null);

  assert.equal(
    buildOfficialYouTubeWatchUrl('dQw4w9WgXcQ'),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  );
  assert.throws(() => buildOfficialYouTubeWatchUrl('invalido'));
  assert.equal(
    buildYouTubeThumbnailUrl('dQw4w9WgXcQ'),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  );
  assert.deepEqual(
    buildSelectedVideoFromUrlOrId('https://youtu.be/dQw4w9WgXcQ', '  Meu Vídeo  '),
    {
      videoId: 'dQw4w9WgXcQ',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Meu Vídeo',
    },
  );
});

test('detecção de URLs de autenticação Google e hosts oficiais do YouTube', () => {
  assert.equal(isGoogleAuthUrl('https://accounts.google.com/ServiceLogin'), true);
  assert.equal(isGoogleAuthUrl('https://accounts.youtube.com/accounts/SetSID'), true);
  assert.equal(isGoogleAuthUrl('https://m.youtube.com/signin?action=1'), true);
  assert.equal(isGoogleAuthUrl('http://accounts.google.com/ServiceLogin'), false);
  assert.equal(isGoogleAuthUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), false);
  assert.equal(isOfficialYouTubeHost('https://www.youtube.com/'), true);
  assert.equal(isOfficialYouTubeHost('https://m.youtube.com/'), true);
  assert.equal(isOfficialYouTubeHost('https://notyoutube.com/'), false);
});

test('IDs únicos e expiração estrita de 30 segundos (conexão perdida nunca aceita)', () => {
  assert.equal(YOUTUBE_AUTH_TIMEOUT_MS, 30_000);
  assert.equal(YOUTUBE_AUTH_PROMPT_TEXT, 'Quer assistir a um vídeo?');
  assert.equal(YOUTUBE_AUTH_EXPIRED_MESSAGE, 'Não foi possível obter confirmação de E.');

  const r1 = generateUniqueYouTubeId('yt_req');
  const r2 = generateUniqueYouTubeId('yt_req');
  assert.ok(r1.startsWith('yt_req_'));
  assert.notEqual(r1, r2);

  const s1 = generateUniqueYouTubeId('yt_ses');
  assert.ok(s1.startsWith('yt_ses_'));

  const base = 1_700_000_000_000;
  assert.equal(
    shouldExpireYouTubeAuth({ status: 'waiting_auth', expiresAtMs: base + 30_000, nowMs: base + 29_999 }),
    false,
  );
  assert.equal(
    shouldExpireYouTubeAuth({ status: 'waiting_auth', expiresAtMs: base + 30_000, nowMs: base + 30_000 }),
    true,
  );
  assert.equal(
    shouldExpireYouTubeAuth({ status: 'authorized', expiresAtMs: base + 30_000, nowMs: base + 60_000 }),
    false,
  );
  assert.equal(
    shouldExpireYouTubeAuth({ status: 'waiting_auth', expiresAtMs: null, nowMs: base + 60_000 }),
    false,
  );
});

test('compensação temporal, limiar de seek e prevenção de loops/eco/respostas antigas', () => {
  const ref = 1_700_000_000_000;
  assert.equal(
    computeExpectedPositionSec({ positionSec: 10, refTimeMs: ref, isPlaying: true, playbackRate: 1, nowMs: ref + 2500 }),
    12.5,
  );
  assert.equal(
    computeExpectedPositionSec({ positionSec: 10, refTimeMs: ref, isPlaying: false, playbackRate: 1, nowMs: ref + 8000 }),
    10,
  );
  assert.equal(shouldSeekForDrift(10, 11.2), false);
  assert.equal(shouldSeekForDrift(10, 16.0), true);

  // Ignora eco próprio
  const selfEval = evaluateIncomingYouTubeSignal({
    signal: makeSignal({ originUid: 'uid-h', status: 'playing', actionSeq: 5 }),
    myUid: 'uid-h',
    activeRequestId: 'yt_req_1',
    activeSessionId: 'yt_ses_1',
    lastAppliedSeq: 2,
    lastAppliedKey: null,
  });
  assert.equal(selfEval.action, 'ignore_self');

  // Ignora resposta antiga com requestId diferente
  const staleReq = evaluateIncomingYouTubeSignal({
    signal: makeSignal({ originUid: 'uid-e', requestId: 'yt_req_OLD', status: 'authorized', actionSeq: 9 }),
    myUid: 'uid-h',
    activeRequestId: 'yt_req_1',
    activeSessionId: 'yt_ses_1',
    lastAppliedSeq: 2,
    lastAppliedKey: null,
  });
  assert.equal(staleReq.action, 'ignore_stale_id');

  // Ignora mensagem duplicada exata
  const dupSig = makeSignal({ originUid: 'uid-e', status: 'paused', actionSeq: 4 });
  const firstPass = evaluateIncomingYouTubeSignal({
    signal: dupSig,
    myUid: 'uid-h',
    activeRequestId: 'yt_req_1',
    activeSessionId: 'yt_ses_1',
    lastAppliedSeq: 2,
    lastAppliedKey: null,
  });
  assert.equal(firstPass.action, 'apply');
  const secondPass = evaluateIncomingYouTubeSignal({
    signal: dupSig,
    myUid: 'uid-h',
    activeRequestId: 'yt_req_1',
    activeSessionId: 'yt_ses_1',
    lastAppliedSeq: 4,
    lastAppliedKey: firstPass.dedupeKey,
  });
  assert.equal(secondPass.action, 'ignore_duplicate');

  // Ignora ação fora de ordem (actionSeq menor)
  const outOfOrder = evaluateIncomingYouTubeSignal({
    signal: makeSignal({ originUid: 'uid-e', status: 'playing', actionSeq: 3 }),
    myUid: 'uid-h',
    activeRequestId: 'yt_req_1',
    activeSessionId: 'yt_ses_1',
    lastAppliedSeq: 5,
    lastAppliedKey: 'other',
  });
  assert.equal(outOfOrder.action, 'ignore_duplicate');

  // Pedido recebido pelo E abre prompt de autorização
  const incomingReq = evaluateIncomingYouTubeSignal({
    signal: makeSignal({ originUid: 'uid-h', fromUid: 'uid-h', toUid: 'uid-e', status: 'waiting_auth' }),
    myUid: 'uid-e',
    activeRequestId: null,
    activeSessionId: null,
    lastAppliedSeq: -1,
    lastAppliedKey: null,
  });
  assert.equal(incomingReq.action, 'incoming_auth_request');
});

test('rótulos obrigatórios, qualidade honesta, erros IFrame, tempo e validação de payload', () => {
  assert.equal(getYouTubePhaseLabel('waiting_auth'), 'Aguardando autorização');
  assert.equal(getYouTubePhaseLabel('authorized'), 'Autorizado');
  assert.equal(getYouTubePhaseLabel('preparing'), 'Preparando reprodução');
  assert.equal(getYouTubePhaseLabel('playing'), 'Reproduzindo');
  assert.equal(getYouTubePhaseLabel('paused'), 'Pausado');
  assert.equal(getYouTubePhaseLabel('syncing'), 'Sincronizando');
  assert.equal(getYouTubePhaseLabel('playing', true), 'Minimizado');
  assert.equal(getYouTubePhaseLabel('ending'), 'Encerrando');
  assert.equal(getYouTubePhaseLabel('ended'), 'Encerrado');
  assert.equal(getYouTubePhaseLabel('error'), 'Erro');
  assert.equal(getYouTubePhaseLabel('rejected'), 'Recusado por E');
  assert.equal(getYouTubePhaseLabel('expired'), 'Expirado');

  assert.equal(formatYouTubeQualityLabel('hd1080'), '1080p HD');
  assert.equal(formatYouTubeQualityLabel('hd720'), '720p HD');
  assert.equal(formatYouTubeQualityLabel('auto'), 'Qualidade automática (até 1080p)');

  assert.equal(mapYouTubeIFrameError(100).code, 'video_not_found');
  assert.equal(mapYouTubeIFrameError(101).code, 'embed_restricted');
  assert.equal(mapYouTubeIFrameError(150).code, 'embed_restricted');
  assert.equal(mapYouTubeIFrameError(152).code, 'embedder_identity_denied');
  assert.match(mapYouTubeIFrameError(152).message, /152/);
  assert.doesNotMatch(mapYouTubeIFrameError(152).message, /proprietário/i);
  assert.equal(mapYouTubeIFrameError(153).code, 'embedder_identity_missing_referrer');
  assert.match(mapYouTubeIFrameError(153).message, /153/);
  assert.doesNotMatch(mapYouTubeIFrameError(153).message, /proprietário/i);
  assert.equal(mapYouTubeIFrameError(5).code, 'html5_error');
  assert.equal(mapYouTubeIFrameError(2).code, 'invalid_video_id');

  assert.equal(formatPlaybackTime(0), '0:00');
  assert.equal(formatPlaybackTime(65), '1:05');
  assert.equal(formatPlaybackTime(3661), '1:01:01');

  assert.deepEqual(validateYouTubeSignalPayload(makeSignal()), { ok: true });
  assert.equal(
    validateYouTubeSignalPayload(makeSignal({ fromUid: 'same', toUid: 'same' })).ok,
    false,
  );
  assert.equal(
    validateYouTubeSignalPayload(makeSignal({ videoId: 'bad' })).ok,
    false,
  );
  assert.equal(
    validateYouTubeSignalPayload(makeSignal({ positionSec: -5 })).ok,
    false,
  );
});

test('contratos estáticos: firestore.rules, App.tsx, YouTubePlayerView, YouTubeBrowserView e bloqueio estrito de PiP nativo', () => {
  const rules = readProjectFile('firestore.rules');
  assert.match(rules, /function isValidYoutubeSignal\(data\)/);
  assert.match(rules, /'youtube'/);
  assert.match(rules, /function isValidMessageChunk\(data\)/);
  assert.match(rules, /200000/);

  const app = readProjectFile('src/App.tsx');
  assert.match(app, /data-testid="open_youtube_button"/);
  assert.match(app, /setNativeYouTubeSessionActive/);
  assert.match(app, /if \(youtubeActive\) \{\s*void setNativeScreenSharePipState\(\{ active: false \}\);/);
  assert.match(app, /Localização mais recente confirmada\./);
  assert.match(app, /<YouTubeBrowserView/);
  assert.match(app, /<YouTubeIncomingPrompt/);
  assert.match(app, /<YouTubePlayerView/);

  const player = readProjectFile('src/components/YouTubePlayerView.tsx');
  assert.match(player, /https:\/\/www\.youtube\.com\/iframe_api/);
  assert.match(player, /data-youtube-pip-disabled/);
  assert.match(player, /data-pip-root=\{isInPip \? 'true' : undefined\}/);
  assert.match(player, /Tent(?:e|ar) novamente/);
  assert.match(player, /youtube_minimize_button/);
  assert.match(player, /youtube_expand_button/);
  assert.match(player, /suppressLocalUntilRef/);

  const browser = readProjectFile('src/components/YouTubeBrowserView.tsx');
  assert.match(browser, /YOUTUBE_OFFICIAL_HOME_URL/);
  assert.match(browser, /return null;/);
  assert.doesNotMatch(browser, /Navegador oficial do YouTube aberto em tela cheia/);
  assert.doesNotMatch(browser, /Selecionar vídeo por link oficial ou ID/);
  assert.doesNotMatch(browser, /sem extração de streams/);

  const nativePy = readProjectFile('.github/scripts/configure-he-native.py');
  assert.match(nativePy, /youtubeSessionActive/);
  assert.match(nativePy, /screenSharePipEnabled && !youtubeSessionActive/);
  assert.match(nativePy, /CookieManager/);
  assert.match(nativePy, /accounts\.google\.com/);
  assert.match(nativePy, /wv\.destroy\(\)/);
  assert.doesNotMatch(nativePy, /setUserAgentString\(/);
  assert.doesNotMatch(nativePy, /import java\.util\.regex\.Matcher;/);

  const service = readProjectFile('src/services/youtubeService.ts');
  assert.match(service, /runTransaction\(/);
  assert.match(service, /mergeYouTubeSignalTransaction/);

  const hook = readProjectFile('src/hooks/useYouTubeSession.ts');
  assert.match(hook, /result\.effectiveSeq/);
  assert.match(hook, /shouldTimeoutPreparing/);
  assert.match(hook, /decideRemotePlaybackCommand/);
  assert.match(hook, /pushSignal\('syncing'/);

  assert.match(player, /getPlayerState/);
  assert.match(player, /if \(playerState !== 1\)/);
  assert.match(player, /if \(remoteCommand\.kind === 'seek'\)/);
});

test('auditoria 1-4: handshake E→H, H→E, preservação de flags verdadeiras e incremento monotônico de actionSeq', () => {
  // 1. E fica pronto antes de H
  const afterE = mergeYouTubeSignalTransaction({
    existing: makeSignal({
      requestId: 'yt_req_A',
      sessionId: 'yt_ses_A',
      status: 'preparing',
      actionSeq: 2,
      hReady: false,
      eReady: false,
    }),
    incoming: makeSignal({
      requestId: 'yt_req_A',
      sessionId: 'yt_ses_A',
      status: 'preparing',
      actionSeq: 3,
      originUid: 'uid-e',
      hReady: false,
      eReady: true,
    }),
  });
  assert.equal(afterE.merged.eReady, true);
  assert.equal(afterE.merged.hReady, false);
  assert.equal(afterE.effectiveSeq, 4);

  const afterHWhenEWasFirst = mergeYouTubeSignalTransaction({
    existing: afterE.merged,
    incoming: makeSignal({
      requestId: 'yt_req_A',
      sessionId: 'yt_ses_A',
      status: 'preparing',
      actionSeq: 2, // atrasado
      originUid: 'uid-h',
      hReady: true,
      eReady: false, // atrasado tentando apagar eReady
    }),
  });
  assert.equal(afterHWhenEWasFirst.merged.hReady, true);
  assert.equal(afterHWhenEWasFirst.merged.eReady, true);
  assert.equal(afterHWhenEWasFirst.effectiveSeq, 5);

  // 2. H fica pronto antes de E
  const afterH = mergeYouTubeSignalTransaction({
    existing: makeSignal({
      requestId: 'yt_req_B',
      sessionId: 'yt_ses_B',
      status: 'preparing',
      actionSeq: 5,
      hReady: false,
      eReady: false,
    }),
    incoming: makeSignal({
      requestId: 'yt_req_B',
      sessionId: 'yt_ses_B',
      status: 'preparing',
      actionSeq: 6,
      originUid: 'uid-h',
      hReady: true,
      eReady: false,
    }),
  });
  assert.equal(afterH.merged.hReady, true);
  assert.equal(afterH.merged.eReady, false);

  const afterEWhenHWasFirst = mergeYouTubeSignalTransaction({
    existing: afterH.merged,
    incoming: makeSignal({
      requestId: 'yt_req_B',
      sessionId: 'yt_ses_B',
      status: 'preparing',
      actionSeq: 6, // colisão simultânea
      originUid: 'uid-e',
      hReady: false, // atrasado tentando apagar hReady
      eReady: true,
    }),
  });
  assert.equal(afterEWhenHWasFirst.merged.hReady, true);
  assert.equal(afterEWhenHWasFirst.merged.eReady, true);
  assert.equal(afterEWhenHWasFirst.effectiveSeq, 8);

  // 3. Novo requestId reinicia flags corretamente
  const newSession = mergeYouTubeSignalTransaction({
    existing: afterEWhenHWasFirst.merged,
    incoming: makeSignal({
      requestId: 'yt_req_NEW',
      sessionId: null,
      status: 'waiting_auth',
      actionSeq: 1,
      hReady: false,
      eReady: false,
    }),
  });
  assert.equal(newSession.merged.hReady, false);
  assert.equal(newSession.merged.eReady, false);
  assert.equal(newSession.merged.sessionId, null);
  assert.equal(newSession.effectiveSeq, 9);
});

test('auditoria 5-6: heartbeat durante pausa local e heartbeat sem disparar PLAY', () => {
  const now = 1_700_000_010_000;

  // Heartbeat ('syncing') recebido enquanto local está pausado: nunca reativa
  const syncDuringPause = decideRemotePlaybackCommand({
    status: 'syncing',
    signalPositionSec: 40,
    signalRefTimeMs: now - 1000,
    signalPlaybackRate: 1,
    signalPeerPlaying: true,
    localPositionSec: 40.5,
    localIsPlaying: false,
    lastLocalUserPauseAtMs: now - 3000,
    nowMs: now,
  });
  assert.equal(syncDuringPause.kind, 'none');
  assert.equal(syncDuringPause.nextIsPlaying, false);
  assert.equal(syncDuringPause.isHeartbeat, true);
  assert.equal(syncDuringPause.ignoredStaleOverLocalPause, true);

  // Heartbeat ('playing' repetido ou 'syncing') quando local já toca sem drift: nunca chama PLAY
  const playHeartbeatNoDrift = decideRemotePlaybackCommand({
    status: 'playing',
    signalPositionSec: 20,
    signalRefTimeMs: now - 500,
    signalPlaybackRate: 1,
    signalPeerPlaying: true,
    localPositionSec: 20.3,
    localIsPlaying: true,
    lastLocalUserPauseAtMs: 0,
    nowMs: now,
  });
  assert.equal(playHeartbeatNoDrift.kind, 'none');
  assert.equal(playHeartbeatNoDrift.isHeartbeat, true);

  // Heartbeat com drift > 1.5s: emite apenas 'seek' (nunca 'play')
  const playHeartbeatWithDrift = decideRemotePlaybackCommand({
    status: 'syncing',
    signalPositionSec: 30,
    signalRefTimeMs: now - 500,
    signalPlaybackRate: 1,
    signalPeerPlaying: true,
    localPositionSec: 25,
    localIsPlaying: true,
    lastLocalUserPauseAtMs: 0,
    nowMs: now,
  });
  assert.equal(playHeartbeatWithDrift.kind, 'seek');
  assert.equal(playHeartbeatWithDrift.nextIsPlaying, true);
  assert.equal(playHeartbeatWithDrift.isHeartbeat, true);

  // 'playing' atrasado logo após pausa local: ignorado (não engole a pausa)
  const stalePlayAfterPause = decideRemotePlaybackCommand({
    status: 'playing',
    signalPositionSec: 15,
    signalRefTimeMs: now - 800,
    signalPlaybackRate: 1,
    signalPeerPlaying: true,
    localPositionSec: 15,
    localIsPlaying: false,
    lastLocalUserPauseAtMs: now - 500,
    nowMs: now,
  });
  assert.equal(stalePlayAfterPause.kind, 'none');
  assert.equal(stalePlayAfterPause.ignoredStaleOverLocalPause, true);

  // Novo 'playing' explícito após a pausa local: retoma normalmente
  const explicitResume = decideRemotePlaybackCommand({
    status: 'playing',
    signalPositionSec: 15,
    signalRefTimeMs: now - 100,
    signalPlaybackRate: 1,
    signalPeerPlaying: true,
    localPositionSec: 15,
    localIsPlaying: false,
    lastLocalUserPauseAtMs: now - 5000,
    nowMs: now,
  });
  assert.equal(explicitResume.kind, 'play');
  assert.equal(explicitResume.nextIsPlaying, true);
});

test('auditoria 7-10: ending/ended sem inversão, compensação no handshake, timeout PREPARING e schema 24 campos/13 estados', () => {
  // 7. ending atrasado nunca sobrescreve ended
  const endingRes = mergeYouTubeSignalTransaction({
    existing: makeSignal({ requestId: 'yt_req_END', status: 'playing', actionSeq: 10 }),
    incoming: makeSignal({ requestId: 'yt_req_END', status: 'ending', actionSeq: 11 }),
  });
  const endedRes = mergeYouTubeSignalTransaction({
    existing: endingRes.merged,
    incoming: makeSignal({ requestId: 'yt_req_END', status: 'ended', actionSeq: 12 }),
  });
  assert.equal(endedRes.merged.status, 'ended');
  const delayedEnding = mergeYouTubeSignalTransaction({
    existing: endedRes.merged,
    incoming: makeSignal({ requestId: 'yt_req_END', status: 'ending', actionSeq: 11 }),
  });
  assert.equal(delayedEnding.suppressedOverwrite, true);
  assert.equal(delayedEnding.merged.status, 'ended');
  assert.equal(delayedEnding.effectiveSeq, endedRes.effectiveSeq);

  // 8. Compensação de posição durante o handshake
  const ref = 1_700_000_000_000;
  const compensated = resolveHandshakeStartPositionSec({
    existingPositionSec: 42,
    existingRefTimeMs: ref,
    existingPlaybackRate: 1,
    peerAlreadyPlaying: true,
    nowMs: ref + 3500,
  });
  assert.equal(compensated, 45.5);

  const notPlayingYet = resolveHandshakeStartPositionSec({
    existingPositionSec: 10,
    existingRefTimeMs: ref,
    existingPlaybackRate: 1,
    peerAlreadyPlaying: false,
    nowMs: ref + 5000,
  });
  assert.equal(notPlayingYet, 10);

  // 9. Timeout de PREPARING
  assert.equal(
    shouldTimeoutPreparing({
      phase: 'preparing',
      preparingStartedAtMs: ref,
      nowMs: ref + YOUTUBE_READY_TIMEOUT_MS - 1,
    }),
    false,
  );
  assert.equal(
    shouldTimeoutPreparing({
      phase: 'preparing',
      preparingStartedAtMs: ref,
      nowMs: ref + YOUTUBE_READY_TIMEOUT_MS,
    }),
    true,
  );
  assert.equal(
    shouldTimeoutPreparing({
      phase: 'playing',
      preparingStartedAtMs: ref,
      nowMs: ref + YOUTUBE_READY_TIMEOUT_MS * 2,
    }),
    false,
  );

  // 10. Invariante exato de 24 campos e 13 estados em firestore.rules
  const rules = readProjectFile('firestore.rules');
  const fnBlock = rules.slice(
    rules.indexOf('function isValidYoutubeSignal(data)'),
    rules.indexOf('function isValidMessageChunk(data)'),
  );
  const hasOnlyMatch = fnBlock.match(/hasOnly\(\[([\s\S]*?)\]\)/);
  assert.ok(hasOnlyMatch, 'hasOnly list missing');
  const fields = hasOnlyMatch[1].match(/'[^']+'/g) ?? [];
  assert.equal(fields.length, 24, `expected 24 fields, got ${fields.length}`);

  const statusesMatch = fnBlock.match(/data\.status in \[([\s\S]*?)\]/);
  assert.ok(statusesMatch, 'status list missing');
  const statuses = statusesMatch[1].match(/'[^']+'/g) ?? [];
  assert.equal(statuses.length, 13, `expected 13 states, got ${statuses.length}`);
});

test('auditoria MAX_ACTION_SEQ: abaixo do limite, exatamente no limite, tentativa acima do limite e paridade H/E', () => {
  assert.equal(MAX_ACTION_SEQ, 100_000_000);

  // 1. Imediatamente abaixo do limite: 99_999_998 -> 99_999_999, e 99_999_999 -> 100_000_000
  const toAlmostMax = mergeYouTubeSignalTransaction({
    existing: makeSignal({ requestId: 'yt_req_LIM', status: 'playing', actionSeq: MAX_ACTION_SEQ - 2 }),
    incoming: makeSignal({ requestId: 'yt_req_LIM', status: 'syncing', actionSeq: MAX_ACTION_SEQ - 2 }),
  });
  assert.equal(toAlmostMax.reason, 'applied');
  assert.equal(toAlmostMax.exhausted, false);
  assert.equal(toAlmostMax.suppressedOverwrite, false);
  assert.equal(toAlmostMax.effectiveSeq, MAX_ACTION_SEQ - 1);

  const toExactMax = mergeYouTubeSignalTransaction({
    existing: toAlmostMax.merged,
    incoming: makeSignal({ requestId: 'yt_req_LIM', status: 'paused', actionSeq: MAX_ACTION_SEQ - 1 }),
  });
  assert.equal(toExactMax.reason, 'applied');
  assert.equal(toExactMax.exhausted, false);
  assert.equal(toExactMax.suppressedOverwrite, false);
  assert.equal(toExactMax.effectiveSeq, MAX_ACTION_SEQ);
  assert.deepEqual(validateYouTubeSignalPayload(toExactMax.merged), { ok: true });

  // 2. Exatamente no limite (mesma sessão): falha explícita, SEM clamp silencioso nem colisão
  const atLimitSameReq = mergeYouTubeSignalTransaction({
    existing: toExactMax.merged,
    incoming: makeSignal({ requestId: 'yt_req_LIM', status: 'playing', actionSeq: MAX_ACTION_SEQ }),
  });
  assert.equal(atLimitSameReq.reason, 'action_seq_exhausted');
  assert.equal(atLimitSameReq.exhausted, true);
  assert.equal(atLimitSameReq.suppressedOverwrite, true);
  assert.equal(atLimitSameReq.effectiveSeq, MAX_ACTION_SEQ);
  assert.equal(atLimitSameReq.merged.status, 'paused'); // estado existente preservado sem colisão

  // 3. Tentativa de incremento acima do limite (incoming = MAX_ACTION_SEQ + 1 ou existente = MAX_ACTION_SEQ)
  const aboveLimitIncoming = mergeYouTubeSignalTransaction({
    existing: toExactMax.merged,
    incoming: makeSignal({ requestId: 'yt_req_LIM', status: 'playing', actionSeq: MAX_ACTION_SEQ + 1 }),
  });
  assert.equal(aboveLimitIncoming.reason, 'action_seq_exhausted');
  assert.equal(aboveLimitIncoming.exhausted, true);
  assert.equal(aboveLimitIncoming.suppressedOverwrite, true);
  assert.equal(validateYouTubeSignalPayload(makeSignal({ actionSeq: MAX_ACTION_SEQ + 1 })).ok, false);
  assert.equal(validateYouTubeSignalPayload(makeSignal({ actionSeq: -1 })).ok, false);

  const aboveLimitNoExisting = mergeYouTubeSignalTransaction({
    existing: null,
    incoming: makeSignal({ requestId: 'yt_req_NEW', status: 'waiting_auth', actionSeq: MAX_ACTION_SEQ + 1 }),
  });
  assert.equal(aboveLimitNoExisting.reason, 'action_seq_exhausted');
  assert.equal(aboveLimitNoExisting.exhausted, true);
  assert.equal(aboveLimitNoExisting.suppressedOverwrite, true);

  // 4. Paridade de política canônica H/E: mesma requestId ou não-waiting_auth falha;
  //    nova sessão (waiting_auth com novo requestId) reinicia explicitamente para 1.
  const otherReqNotWaitingAuth = mergeYouTubeSignalTransaction({
    existing: toExactMax.merged,
    incoming: makeSignal({ requestId: 'yt_req_OTHER', status: 'playing', actionSeq: 1 }),
  });
  assert.equal(otherReqNotWaitingAuth.reason, 'action_seq_exhausted');
  assert.equal(otherReqNotWaitingAuth.exhausted, true);

  const recoveryNewSession = mergeYouTubeSignalTransaction({
    existing: toExactMax.merged,
    incoming: makeSignal({ requestId: 'yt_req_RECOVERY', sessionId: null, status: 'waiting_auth', actionSeq: 1 }),
  });
  assert.equal(recoveryNewSession.reason, 'applied');
  assert.equal(recoveryNewSession.exhausted, false);
  assert.equal(recoveryNewSession.resetForNewSession, true);
  assert.equal(recoveryNewSession.effectiveSeq, 1);

  // Contrato no serviço e hook (abortar transação sem gravar acima do limite nem fazer clamp)
  const service = readProjectFile('src/services/youtubeService.ts');
  assert.match(service, /YouTubeActionSeqExhaustedError/);
  assert.match(service, /result\.exhausted \|\| result\.reason === 'action_seq_exhausted'/);
  const hook = readProjectFile('src/hooks/useYouTubeSession.ts');
  assert.match(hook, /actionSeqRef\.current >= MAX_ACTION_SEQ/);
  assert.match(hook, /result\.resetForNewSession/);
});

test('auditoria 11: diagnóstico real de erros Firestore, Custom Tabs e receptor oficial Compartilhar do YouTube', () => {
  const fb = readProjectFile('src/lib/firebase.ts');
  assert.match(fb, /failed-precondition/);
  assert.match(fb, /aborted/);
  assert.match(fb, /deadline-exceeded/);
  assert.match(fb, /not-found/);
  assert.match(fb, /Confirme se as regras atualizadas do Firestore estão publicadas/);

  const hook = readProjectFile('src/hooks/useYouTubeSession.ts');
  assert.match(hook, /lastPushErrorRef/);
  assert.match(hook, /lastPushErrorRef\.current \|\|/);
  assert.doesNotMatch(
    hook,
    /Não foi possível enviar a solicitação ao E\. Verifique a conexão e tente novamente\./,
  );

  const player = readProjectFile('src/components/YouTubePlayerView.tsx');
  assert.match(player, /data-testid="youtube_error_message"/);
  assert.match(player, /connectionWarning && connectionWarning !== errorMessage/);

  const roomSvc = readProjectFile('src/services/roomService.ts');
  assert.match(roomSvc, /deleteDoc\(doc\(db, 'rooms', safeCode, 'signals', 'youtube'\)\)/);

  const manifestPy = readProjectFile('.github/scripts/configure-android-permissions.py');
  assert.match(manifestPy, /configure_youtube_share_and_queries/);
  assert.match(manifestPy, /android\.intent\.action\.SEND/);
  assert.match(manifestPy, /com\.google\.android\.youtube/);
  assert.match(manifestPy, /CustomTabsService/);

  const nativePy = readProjectFile('.github/scripts/configure-he-native.py');
  assert.match(nativePy, /TARGET_VERSION_CODE = 15/);
  assert.match(nativePy, /TARGET_VERSION_NAME = "1\.3\.2"/);
  assert.match(nativePy, /androidx\.browser:browser:1\.8\.0/);
  assert.match(nativePy, /CustomTabsIntent/);
  assert.match(nativePy, /request\.isForMainFrame\(\)/);
  assert.match(nativePy, /handleIncomingIntent/);
  assert.match(nativePy, /consumePendingSharedYouTubeVideo/);
  assert.match(nativePy, /openYouTubeCustomTab/);
  assert.match(nativePy, /openOfficialYouTubeApp/);
  assert.doesNotMatch(nativePy, /setUserAgentString\(/);
  assert.doesNotMatch(nativePy, /import java\.util\.regex\.Matcher;/);

  const bridge = readProjectFile('src/lib/heNativeBridge.ts');
  assert.match(bridge, /openYouTubeCustomTab/);
  assert.match(bridge, /openOfficialYouTubeApp/);
  assert.match(bridge, /consumePendingSharedYouTubeVideo/);
  assert.match(bridge, /addNativeSharedYouTubeVideoListener/);

  const browser = readProjectFile('src/components/YouTubeBrowserView.tsx');
  assert.match(browser, /return null;/);
  assert.match(browser, /isYouTubeShortsUrl/);
  assert.doesNotMatch(browser, /Voltar ao H/);
  assert.doesNotMatch(browser, /youtube_open_custom_tab/);
  assert.doesNotMatch(browser, />Aba integrada</);
  assert.doesNotMatch(browser, /Navegador oficial do YouTube aberto em tela cheia/);

  const app = readProjectFile('src/App.tsx');
  assert.match(app, /consumePendingSharedYouTubeVideo/);
  assert.match(app, /addNativeSharedYouTubeVideoListener/);
  assert.match(app, /queuedSharedVideo/);
});

test('auditoria 12: correção erro 152-4 YouTube WebView (origem br.familia.he, Referer, Referrer-Policy, cookies 3P e allowlist)', () => {
  assert.equal(YOUTUBE_H_APP_HOST, 'br.familia.he');
  assert.equal(YOUTUBE_PLAYER_PAGE_PATH, '/youtube-player.html');
  assert.equal(YOUTUBE_REFERRER_POLICY, 'strict-origin-when-cross-origin');

  // Rejeita origens proibidas, localhost e pacote do E; mantém br.familia.he
  assert.equal(resolveYouTubeEmbedAppHost('br.familia.he'), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost('br.familia.e'), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost('www.youtube.com'), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost('youtu.be'), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost('localhost'), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost('app.localhost'), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost(''), 'br.familia.he');
  assert.equal(resolveYouTubeEmbedAppHost(null), 'br.familia.he');

  assert.equal(buildYouTubeEmbedOrigin('br.familia.he'), 'https://br.familia.he');
  assert.equal(buildYouTubeEmbedReferer('br.familia.he'), 'https://br.familia.he/');
  assert.equal(
    buildYouTubePlayerPageUrl('br.familia.he'),
    'https://br.familia.he/youtube-player.html',
  );

  const embedUrl = buildYouTubeOfficialEmbedUrl('dQw4w9WgXcQ', 'br.familia.he');
  assert.ok(embedUrl.startsWith('https://www.youtube.com/embed/dQw4w9WgXcQ?'));
  assert.ok(embedUrl.includes('enablejsapi=1'));
  assert.ok(embedUrl.includes('playsinline=1'));
  assert.ok(embedUrl.includes('fs=0'));
  assert.ok(embedUrl.includes('origin=https%3A%2F%2Fbr.familia.he'));
  assert.ok(embedUrl.includes('widget_referrer=https%3A%2F%2Fbr.familia.he%2F'));
  assert.ok(!embedUrl.includes('origin=https%3A%2F%2Fwww.youtube.com'));
  assert.ok(!embedUrl.includes('br.familia.e'));

  // Allowlist de navegação no WebView dedicado do player
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'https',
      host: 'br.familia.he',
      path: '/youtube-player.html',
      isForMainFrame: true,
      packageName: 'br.familia.he',
    }),
    true,
  );
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'https',
      host: 'br.familia.e',
      path: '/youtube-player.html',
      isForMainFrame: true,
      packageName: 'br.familia.he',
    }),
    false,
  );
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'https',
      host: 'www.youtube.com',
      path: '/watch',
      isForMainFrame: true,
      packageName: 'br.familia.he',
    }),
    false,
  );
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'file',
      host: '',
      path: '/data/local/tmp/x.html',
      isForMainFrame: true,
      packageName: 'br.familia.he',
    }),
    false,
  );
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'https',
      host: 'www.youtube.com',
      path: '/embed/dQw4w9WgXcQ',
      isForMainFrame: false,
      packageName: 'br.familia.he',
    }),
    true,
  );
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'https',
      host: 'consent.youtube.com',
      path: '/m',
      isForMainFrame: false,
      packageName: 'br.familia.he',
    }),
    true,
  );
  assert.equal(
    isAllowedYouTubePlayerNavigation({
      scheme: 'https',
      host: 'evil.example.com',
      path: '/',
      isForMainFrame: false,
      packageName: 'br.familia.he',
    }),
    false,
  );

  // Contratos nativos em configure-he-native.py, heNativeBridge.ts e YouTubePlayerView.tsx
  const nativePy = readProjectFile('.github/scripts/configure-he-native.py');
  assert.match(nativePy, /DEFAULT_YOUTUBE_APP_HOST = "br\.familia\.he"/);
  assert.match(nativePy, /YOUTUBE_PLAYER_PAGE_PATH = "\/youtube-player\.html"/);
  assert.match(nativePy, /REFERRER_POLICY_VALUE = "strict-origin-when-cross-origin"/);
  assert.match(nativePy, /TARGET_VERSION_CODE = 15/);
  assert.match(nativePy, /TARGET_VERSION_NAME = "1\.3\.2"/);
  // DIV gerenciado pela YouTube IFrame Player API (sem iframe criado manualmente)
  assert.match(nativePy, /new YT\.Player\('player-slot'/);
  assert.match(nativePy, /videoId: videoId/);
  assert.match(nativePy, /origin: embedOrigin/);
  assert.match(nativePy, /widget_referrer: embedReferrer/);
  assert.doesNotMatch(nativePy, /document\.createElement\('iframe'\)/);
  // loadDataWithBaseURL oficial sem Referrer-Policy em headers de requisição
  assert.match(nativePy, /wv\.loadDataWithBaseURL\(referer, htmlContent, "text\/html", "UTF-8", playerPageUrl\)/);
  assert.doesNotMatch(nativePy, /headers\.put\(REFERRER_POLICY_HEADER/);
  assert.doesNotMatch(nativePy, /buildYouTubeLoadHeaders/);
  assert.match(nativePy, /<meta name=\\\\"referrer\\\\" content=\\\\"" \+ REFERRER_POLICY_VALUE/);
  // Instrumentação completa de diagnóstico
  assert.match(nativePy, /onConsoleMessage/);
  assert.match(nativePy, /onReceivedHttpError/);
  assert.match(nativePy, /recordYouTubeRefererObservation/);
  assert.match(nativePy, /"<MISSING>"/);
  assert.match(nativePy, /"<EMPTY>"/);
  assert.match(nativePy, /lastPlayerUserAgent/);
  assert.match(nativePy, /lastEmbedReferer/);
  assert.match(nativePy, /lastPlayerPageDiag/);
  assert.match(nativePy, /setAcceptThirdPartyCookies\(wv, true\)/);
  assert.match(nativePy, /setAcceptThirdPartyCookies\(webView, true\)/);
  assert.match(nativePy, /onCustomViewHidden\(\)/);
  assert.match(nativePy, /mountYouTubePlayer/);
  assert.match(nativePy, /updateYouTubePlayerLayout/);
  assert.match(nativePy, /sendYouTubePlayerCommand/);
  assert.match(nativePy, /destroyYouTubePlayer/);
  assert.match(nativePy, /getYouTubeEmbedDebugInfo/);
  assert.match(nativePy, /lastVerifiedYouTubeReferer/);
  assert.doesNotMatch(nativePy, /allowfullscreen/);
  assert.doesNotMatch(nativePy, /picture-in-picture/);
  assert.doesNotMatch(nativePy, /setUserAgentString\(/);
  assert.doesNotMatch(nativePy, /https:\/\/br\.familia\.e/);

  const bridge = readProjectFile('src/lib/heNativeBridge.ts');
  assert.match(bridge, /mountNativeYouTubePlayer/);
  assert.match(bridge, /updateNativeYouTubePlayerLayout/);
  assert.match(bridge, /sendNativeYouTubePlayerCommand/);
  assert.match(bridge, /destroyNativeYouTubePlayer/);
  assert.match(bridge, /getNativeYouTubeEmbedDebugInfo/);
  assert.match(bridge, /YouTubeEmbedDebugInfo/);
  assert.match(bridge, /addNativeYouTubePlayerEventListener/);

  const player = readProjectFile('src/components/YouTubePlayerView.tsx');
  assert.match(player, /mountNativeYouTubePlayer/);
  assert.match(player, /updateNativeYouTubePlayerLayout/);
  assert.match(player, /sendNativeYouTubePlayerCommand/);
  assert.match(player, /destroyNativeYouTubePlayer/);
  assert.match(player, /getNativeYouTubeEmbedDebugInfo/);
  assert.match(player, /youtube_diag_toggle/);
  assert.match(player, /youtube_diag_copy/);
  assert.match(player, /addNativeYouTubePlayerEventListener/);
  assert.match(player, /YOUTUBE_REFERRER_POLICY/);
  assert.match(player, /origin: window\.location\.origin/);
  assert.match(player, /widget_referrer: window\.location\.href/);
});

test('auditoria 13: tela intermediária removida, cabeçalho #0F0F0F com seta transparente, bloqueio de Shorts, controles limpos, sair da tela cheia e Miniplayer PiP oficial sem SYSTEM_ALERT_WINDOW', () => {
  assert.match(YOUTUBE_SHORTS_BLOCKED_MESSAGE, /Shorts/i);

  const browser = readProjectFile('src/components/YouTubeBrowserView.tsx');
  assert.match(browser, /return null;/);
  assert.match(browser, /isYouTubeShortsUrl\(candidateUrl\)/);
  assert.doesNotMatch(browser, /Voltar ao H/);
  assert.doesNotMatch(browser, /Aba integrada/);
  assert.doesNotMatch(browser, /Navegador oficial do YouTube aberto em tela cheia/);
  assert.doesNotMatch(browser, /Selecionar vídeo por link oficial ou ID/);
  assert.doesNotMatch(browser, /O login Google segue as políticas oficiais do Android/);

  const player = readProjectFile('src/components/YouTubePlayerView.tsx');
  // Botão Minimizar agora é apenas ícone Home transparente sem rótulo "Minimizar"
  assert.match(player, /data-testid="youtube_minimize_button"[\s\S]*?bg-transparent[\s\S]*?<Home/);
  assert.doesNotMatch(player, />Minimizar</);
  // Texto "H: pronto · E: aguardando" removido da UI
  assert.doesNotMatch(player, /H:\s*\{/);
  // Palavras Pausado/Reproduzindo (phaseLabel) removidas durante o vídeo (expanded e minimized)
  const playerBody = player.slice(player.indexOf('// Player oficial do YouTube'));
  assert.doesNotMatch(playerBody, /\{phaseLabel\}/);
  // Botão Encerrar vermelho sem fundo e sem ícone X no cabeçalho
  assert.match(player, /data-testid="youtube_end_button"[\s\S]*?bg-transparent[\s\S]*?text-rose-500[\s\S]*?>\s*Encerrar\s*<\/button>/);
  // Barra inferior antiga removida
  assert.doesNotMatch(player, /input[\s\S]*type="range"/);
  assert.doesNotMatch(player, /formatPlaybackTime/);
  assert.doesNotMatch(player, /formatYouTubeQualityLabel/);
  // Controles abaixo do vídeo + sair da tela cheia no canto inferior esquerdo + pausa no direito
  assert.match(player, /data-testid="youtube_fullscreen_expand_button"/);
  assert.match(player, /data-testid="youtube_floating_miniplayer_button"/);
  assert.match(player, /'youtube_player_fullscreen'/);
  assert.match(player, /data-testid="youtube_fullscreen_exit_button"[\s\S]*?top-4 left-4/);
  assert.match(player, /data-testid="youtube_fullscreen_pause_button"[\s\S]*?bottom-4 right-4/);
  assert.match(player, /enterNativeYouTubePictureInPicture/);
  assert.match(player, /<PictureInPicture2/);

  const bridge = readProjectFile('src/lib/heNativeBridge.ts');
  assert.match(bridge, /setYouTubeFullscreenLandscape/);
  assert.match(bridge, /setNativeYouTubeFullscreenLandscape/);
  assert.match(bridge, /enterYouTubePictureInPicture/);
  assert.match(bridge, /enterNativeYouTubePictureInPicture/);

  const nativePy = readProjectFile('.github/scripts/configure-he-native.py');
  assert.match(nativePy, /createBackArrowDrawable/);
  assert.match(nativePy, /LinearLayout topBar = new LinearLayout\(activity\)/);
  assert.match(nativePy, /Color\.parseColor\("#0F0F0F"\)/);
  assert.match(nativePy, /backBtn\.setBackgroundColor\(Color\.TRANSPARENT\)/);
  assert.match(nativePy, /window\.setLayout\(ViewGroup\.LayoutParams\.MATCH_PARENT, ViewGroup\.LayoutParams\.MATCH_PARENT\)/);
  assert.match(nativePy, /enterYouTubePictureInPicture/);
  assert.match(nativePy, /buildYouTubePipParams/);
  assert.match(nativePy, /youtubePipActive/);
  assert.doesNotMatch(nativePy, /glassLayer\.setRenderEffect/);
  assert.doesNotMatch(nativePy, /topBar\.addView\(glassLayer/);
  assert.match(nativePy, /WindowCompat\.setDecorFitsSystemWindows\(window, false\)/);
  assert.match(nativePy, /WindowInsetsCompat\.Type\.systemBars\(\)/);
  assert.match(nativePy, /injectYouTubeShortsBlocker/);
  assert.match(nativePy, /isYouTubeShortsUri/);
  assert.match(nativePy, /CookieManager\.getInstance\(\)\.flush\(\)/);
  assert.match(nativePy, /setDatabaseEnabled\(true\)/);
  assert.match(nativePy, /setYouTubeFullscreenLandscape/);
  assert.match(nativePy, /SCREEN_ORIENTATION_SENSOR_LANDSCAPE/);
  assert.match(nativePy, /youtubeSessionActive/);
  assert.doesNotMatch(nativePy, /SYSTEM_ALERT_WINDOW/);

  const manifestPy = readProjectFile('.github/scripts/configure-android-permissions.py');
  assert.match(manifestPy, /if "android\.permission\.SYSTEM_ALERT_WINDOW" in verified_perms:/);
});
