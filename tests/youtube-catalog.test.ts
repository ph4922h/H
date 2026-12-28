import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  YOUTUBE_READONLY_SCOPE,
  buildCatalogSelectedVideo,
  classifyYouTubeApiError,
  deriveUploadsPlaylistId,
  formatDurationBadge,
  isLikelyShortVideo,
  isYouTubeAuthCanceledError,
  parseIsoDurationSec,
  pickBestThumbnail,
  sanitizeYouTubeErrorText,
} from '../src/lib/youtubeCatalogHelpers';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

test('parseIsoDurationSec e formatDurationBadge tratam durações oficiais do YouTube', () => {
  assert.equal(parseIsoDurationSec('PT45S'), 45);
  assert.equal(parseIsoDurationSec('PT3M12S'), 192);
  assert.equal(parseIsoDurationSec('PT1H2M5S'), 3725);
  assert.equal(parseIsoDurationSec('P1DT1H'), 90000);
  assert.equal(parseIsoDurationSec('invalid'), null);
  assert.equal(parseIsoDurationSec(null), null);

  assert.equal(formatDurationBadge(45), '0:45');
  assert.equal(formatDurationBadge(192), '3:12');
  assert.equal(formatDurationBadge(3725), '1:02:05');
  assert.equal(formatDurationBadge(0), null);
  assert.equal(formatDurationBadge(null), null);
});

test('isLikelyShortVideo filtra Shorts por duração ou hashtag sem bloquear vídeos normais', () => {
  assert.equal(isLikelyShortVideo({ durationSec: 38, title: 'Dica rápida' }), true);
  assert.equal(isLikelyShortVideo({ durationSec: 120, title: 'Vlog #Shorts' }), true);
  assert.equal(
    isLikelyShortVideo({ durationSec: 150, title: 'Vídeo vertical', description: 'Veja #shorts' }),
    true,
  );
  assert.equal(
    isLikelyShortVideo({ durationSec: 642, title: 'Documentário completo', description: 'Sem tag' }),
    false,
  );
  assert.equal(
    isLikelyShortVideo({ durationSec: 240, title: 'Análise curta mas normal' }),
    false,
  );
});

test('deriveUploadsPlaylistId, pickBestThumbnail e buildCatalogSelectedVideo', () => {
  assert.equal(
    deriveUploadsPlaylistId('UC_x5XG1OV2P6uZZ5FSM9Ttw'),
    'UU_x5XG1OV2P6uZZ5FSM9Ttw',
  );
  assert.equal(deriveUploadsPlaylistId('INVALID'), null);

  assert.equal(
    pickBestThumbnail({ medium: { url: 'https://i.ytimg.com/m.jpg' } }, 'dQw4w9WgXcQ'),
    'https://i.ytimg.com/m.jpg',
  );
  assert.equal(
    pickBestThumbnail(null, 'dQw4w9WgXcQ'),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  );

  const selected = buildCatalogSelectedVideo({
    videoId: 'dQw4w9WgXcQ',
    title: 'Teste oficial',
    channelTitle: 'Canal',
    channelId: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
    thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    publishedAt: '2026-12-28T00:00:00Z',
    durationSec: 212,
    embeddable: true,
  });
  assert.deepEqual(selected, {
    videoId: 'dQw4w9WgXcQ',
    videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Teste oficial',
  });
});

test('classifyYouTubeApiError e sanitizeYouTubeErrorText nunca vazam tokens', () => {
  const err401 = classifyYouTubeApiError(401, '{"error":{"message":"Invalid Credentials"}}');
  assert.equal(err401.kind, 'unauthorized');

  const errDisabled = classifyYouTubeApiError(
    403,
    JSON.stringify({
      error: {
        message: 'YouTube Data API v3 has not been used in project 123',
        errors: [{ reason: 'accessNotConfigured' }],
      },
    }),
  );
  assert.equal(errDisabled.kind, 'api_disabled');
  assert.match(errDisabled.message, /YouTube Data API v3/);

  const errQuota = classifyYouTubeApiError(
    403,
    JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }),
  );
  assert.equal(errQuota.kind, 'quota_exceeded');

  const errScope = classifyYouTubeApiError(
    403,
    JSON.stringify({ error: { errors: [{ reason: 'insufficientPermissions' }] } }),
  );
  assert.equal(errScope.kind, 'insufficient_scope');

  assert.equal(
    sanitizeYouTubeErrorText('Authorization: Bearer ya29.abc123_secret token'),
    'Authorization: Bearer [oculto] token',
  );
  assert.equal(isYouTubeAuthCanceledError(new Error('SIGN_IN_CANCELED')), true);
});

test('contratos estáticos: YouTube Data API v3 oficial com youtube.readonly, #0F0F0F, sem Shorts e sem token no localStorage', () => {
  assert.equal(
    YOUTUBE_READONLY_SCOPE,
    'https://www.googleapis.com/auth/youtube.readonly',
  );

  const api = readProjectFile('src/services/youtubeDataApi.ts');
  assert.match(api, /skipNativeAuth:\s*true/);
  assert.match(api, /scopes:\s*\[YOUTUBE_READONLY_SCOPE\]/);
  assert.match(api, /FirebaseAuthentication\.signInWithGoogle/);
  assert.match(api, /enrichAndFilterVideos/);
  assert.doesNotMatch(api, /localStorage\.setItem\([^,]+,\s*token\)/);
  assert.doesNotMatch(api, /setUserAgentString/);

  const view = readProjectFile('src/components/YouTubeCatalogView.tsx');
  assert.match(view, /bg-\[#0F0F0F\]/);
  assert.match(view, /data-testid="youtube_catalog_back_button"[\s\S]*?bg-transparent[\s\S]*?<ArrowLeft/);
  assert.match(view, /data-testid="youtube_catalog_connect_btn"/);
  assert.match(view, /data-testid="youtube_catalog_fallback_browser_btn"/);
  assert.doesNotMatch(view, /id:\s*'shorts'/i);
  assert.doesNotMatch(view, /Voltar ao H/);

  const app = readProjectFile('src/App.tsx');
  assert.match(app, /<YouTubeCatalogView/);
  assert.match(app, /<YouTubeBrowserView/);
});
