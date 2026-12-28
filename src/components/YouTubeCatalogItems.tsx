import { ListVideo } from 'lucide-react';
import {
  formatCompactPublishedDate,
  formatDurationBadge,
  type YouTubeCatalogPlaylist,
  type YouTubeCatalogVideo,
} from '../lib/youtubeCatalogHelpers';

export function YouTubeVideoRowCard({
  video,
  onSelect,
}: {
  video: YouTubeCatalogVideo;
  onSelect: (video: YouTubeCatalogVideo) => void;
}) {
  const durationLabel = formatDurationBadge(video.durationSec);
  const dateLabel = formatCompactPublishedDate(video.publishedAt);
  const metaText = [video.channelTitle, dateLabel].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      data-testid={`youtube_catalog_video_${video.videoId}`}
      onClick={() => onSelect(video)}
      className="w-full text-left flex gap-3 p-2 rounded-xl hover:bg-white/[0.06] active:bg-white/[0.1] transition-colors cursor-pointer"
    >
      <div className="relative w-36 sm:w-44 aspect-video rounded-lg overflow-hidden bg-[#1E1E1E] shrink-0">
        {video.thumbnailUrl ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        ) : null}
        {durationLabel ? (
          <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
            {durationLabel}
          </span>
        ) : null}
      </div>
      <div className="min-w-0 flex-1 flex flex-col justify-start py-0.5">
        <p className="text-[13px] font-medium leading-snug text-[#F1F1F1] line-clamp-2">
          {video.title}
        </p>
        <p className="mt-1 text-[11px] text-[#AAAAAA] truncate">{metaText}</p>
        {!video.embeddable ? (
          <p className="mt-1 text-[10px] text-amber-300/90">
            Pode restringir reprodução incorporada
          </p>
        ) : null}
      </div>
    </button>
  );
}

export function YouTubePlaylistRowCard({
  playlist,
  onSelect,
}: {
  playlist: YouTubeCatalogPlaylist;
  onSelect: (playlist: YouTubeCatalogPlaylist) => void;
}) {
  return (
    <button
      type="button"
      data-testid={`youtube_catalog_playlist_${playlist.playlistId}`}
      onClick={() => onSelect(playlist)}
      className="w-full text-left flex gap-3 p-2 rounded-xl hover:bg-white/[0.06] active:bg-white/[0.1] transition-colors cursor-pointer items-center"
    >
      <div className="relative w-32 sm:w-40 aspect-video rounded-lg overflow-hidden bg-[#1E1E1E] shrink-0">
        {playlist.thumbnailUrl ? (
          <img
            src={playlist.thumbnailUrl}
            alt={playlist.title}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#717171]">
            <ListVideo className="w-6 h-6" aria-hidden="true" />
          </div>
        )}
        <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold text-white inline-flex items-center gap-1">
          <ListVideo className="w-3 h-3" aria-hidden="true" />
          {playlist.itemCount}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium leading-snug text-[#F1F1F1] line-clamp-2">
          {playlist.title}
        </p>
        <p className="mt-1 text-[11px] text-[#AAAAAA]">
          {playlist.itemCount} {playlist.itemCount === 1 ? 'vídeo' : 'vídeos'}
        </p>
      </div>
    </button>
  );
}
