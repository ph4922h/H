import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Flashlight,
  FlashlightOff,
  SwitchCamera,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { describeRtcPhaseLabel, type PeerConnPhase } from '../lib/rtcHelpers';

interface FullscreenScreenViewerProps {
  stream: MediaStream | null;
  label?: string;
  showCameraControls?: boolean;
  controlsReady?: boolean;
  controlFeedback?: string | null;
  connectionPhase?: PeerConnPhase;
  torchOn?: boolean;
  onToggleTorch?: () => void;
  onSwitchCamera?: () => void;
  onExit: () => void;
}

export function FullscreenScreenViewer({
  stream,
  label = 'Transmissão de tela em tela cheia',
  showCameraControls = false,
  controlsReady = false,
  controlFeedback = null,
  connectionPhase = 'connected',
  torchOn = false,
  onToggleTorch,
  onSwitchCamera,
  onExit,
}: FullscreenScreenViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [hasAudioTrack, setHasAudioTrack] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    setHasFirstFrame(false);
    if (!el) return;

    el.srcObject = stream;
    setHasAudioTrack(Boolean(stream?.getAudioTracks().length));

    if (!stream) return;

    const markReadyIfHasFrame = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setHasFirstFrame(true);
      }
    };

    if (el.readyState >= 2) {
      markReadyIfHasFrame();
    }

    const onLoadedData = () => markReadyIfHasFrame();
    const onCanPlay = () => markReadyIfHasFrame();
    const onPlaying = () => markReadyIfHasFrame();
    const onResize = () => markReadyIfHasFrame();
    const onTimeUpdate = () => markReadyIfHasFrame();

    el.addEventListener('loadeddata', onLoadedData);
    el.addEventListener('canplay', onCanPlay);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('resize', onResize);
    el.addEventListener('timeupdate', onTimeUpdate);

    // Garante decodificação sem mostrar player cinza caso WebView bloqueie autoplay com som
    void el.play().catch(() => {
      el.muted = true;
      setRemoteMuted(true);
      void el.play().catch(() => {});
    });

    let frameCallbackId: number | null = null;
    const videoWithRvfc = el as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    if (typeof videoWithRvfc.requestVideoFrameCallback === 'function') {
      frameCallbackId = videoWithRvfc.requestVideoFrameCallback(() => {
        markReadyIfHasFrame();
      });
    }

    return () => {
      el.removeEventListener('loadeddata', onLoadedData);
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('resize', onResize);
      el.removeEventListener('timeupdate', onTimeUpdate);
      if (
        frameCallbackId !== null &&
        typeof videoWithRvfc.cancelVideoFrameCallback === 'function'
      ) {
        videoWithRvfc.cancelVideoFrameCallback(frameCallbackId);
      }
    };
  }, [stream]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = remoteMuted;
    }
  }, [remoteMuted]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onExit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onExit]);

  const handleSurfaceClick = () => {
    const el = videoRef.current;
    if (el && el.paused && stream) {
      void el.play().catch(() => {});
    }
    setControlsVisible((prev) => !prev);
  };

  const showStatusPill =
    connectionPhase === 'connecting' ||
    connectionPhase === 'reconnecting' ||
    connectionPhase === 'failed';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={handleSurfaceClick}
      className="fixed inset-0 z-[60] h-dvh w-screen bg-black flex items-center justify-center p-1 sm:p-1.5 overflow-hidden select-none touch-manipulation"
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={remoteMuted}
        className={`w-full h-full object-contain pointer-events-none transition-opacity duration-150 ${
          hasFirstFrame ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Camada preta sólida até os primeiros quadros reais de vídeo chegarem */}
      {!hasFirstFrame ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[5] bg-black pointer-events-none"
        />
      ) : null}

      {/* Cabeçalho alinhado abaixo da barra de status do Android */}
      <div
        style={{ top: 'max(2.25rem, calc(env(safe-area-inset-top) + 1rem))' }}
        className="fixed inset-x-4 z-20 flex items-center justify-between gap-3 pointer-events-none"
      >
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onExit();
          }}
          aria-label="Sair e encerrar"
          title="Voltar e encerrar"
          className={`min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-all duration-200 cursor-pointer shrink-0 ${
            controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        {showStatusPill ? (
          <div
            role="status"
            aria-live="polite"
            className={`px-3.5 py-1.5 rounded-full backdrop-blur-md border text-[11px] font-medium truncate ${
              connectionPhase === 'failed'
                ? 'bg-rose-950/80 border-rose-400/50 text-rose-100'
                : 'bg-black/70 border-amber-300/40 text-amber-200'
            }`}
          >
            {describeRtcPhaseLabel(connectionPhase)}
          </div>
        ) : (
          <span aria-hidden="true" />
        )}
      </div>

      {/* Controles inferiores (áudio remoto + flash/inverter câmera quando aplicável) */}
      {showCameraControls || hasAudioTrack ? (
        <div
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          onClick={(event) => event.stopPropagation()}
        >
          {showCameraControls && controlFeedback ? (
            <p className="px-3 py-1 rounded-full bg-black/75 border border-white/15 text-[11px] text-[#C5CDDC] whitespace-nowrap">
              {controlFeedback}
            </p>
          ) : null}

          <div className="flex items-center gap-3">
            {hasAudioTrack ? (
              <button
                type="button"
                onClick={() => setRemoteMuted((prev) => !prev)}
                aria-label={remoteMuted ? 'Ativar áudio recebido' : 'Silenciar áudio recebido'}
                aria-pressed={remoteMuted}
                title={remoteMuted ? 'Ativar áudio recebido' : 'Silenciar áudio recebido'}
                className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                {remoteMuted ? (
                  <VolumeX className="w-5 h-5 text-amber-300" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-5 h-5" aria-hidden="true" />
                )}
              </button>
            ) : null}

            {showCameraControls ? (
              <>
                <button
                  type="button"
                  disabled={!controlsReady}
                  onClick={() => onToggleTorch?.()}
                  aria-label={torchOn ? 'Desligar lanterna em E' : 'Ligar lanterna em E'}
                  aria-pressed={torchOn}
                  title={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
                  className={`min-h-[48px] min-w-[48px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    torchOn
                      ? 'bg-amber-400/90 border-amber-200/70 text-[#0A0C10]'
                      : 'bg-black/65 hover:bg-black/85 border-white/20 text-white'
                  }`}
                >
                  {torchOn ? (
                    <Flashlight className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <FlashlightOff className="w-5 h-5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={!controlsReady}
                  onClick={() => onSwitchCamera?.()}
                  aria-label="Inverter câmera em E"
                  title="Inverter câmera"
                  className="min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <SwitchCamera className="w-5 h-5" aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
