import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Flashlight,
  FlashlightOff,
  Play,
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
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [remoteMuted, setRemoteMuted] = useState(false);
  const [hasAudioTrack, setHasAudioTrack] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    setHasAudioTrack(Boolean(stream?.getAudioTracks().length));
    if (stream) {
      void el.play().then(
        () => setAutoplayBlocked(false),
        () => setAutoplayBlocked(true),
      );
    } else {
      setAutoplayBlocked(false);
    }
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
    setControlsVisible((prev) => !prev);
  };

  const handleManualPlay = () => {
    const el = videoRef.current;
    if (!el) return;
    void el.play().then(
      () => setAutoplayBlocked(false),
      () => setAutoplayBlocked(true),
    );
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
        className="w-full h-full object-contain pointer-events-none"
      />

      {autoplayBlocked ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            handleManualPlay();
          }}
          className="absolute z-20 min-h-[48px] px-5 rounded-full bg-[#5C94FF] text-[#070A10] text-sm font-semibold inline-flex items-center gap-2 shadow-xl cursor-pointer"
        >
          <Play className="w-4 h-4" aria-hidden="true" />
          <span>Tocar para iniciar vídeo</span>
        </button>
      ) : null}

      {showStatusPill ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed top-4 right-4 z-10 px-3 py-1.5 rounded-full backdrop-blur-md border text-[11px] font-medium ${
            connectionPhase === 'failed'
              ? 'bg-rose-950/80 border-rose-400/50 text-rose-100'
              : 'bg-black/70 border-amber-300/40 text-amber-200'
          }`}
        >
          {describeRtcPhaseLabel(connectionPhase)}
        </div>
      ) : null}

      {/* Controles alternados apenas por toque na tela (sem temporizador) */}
      <div
        className={`fixed inset-0 pointer-events-none transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Seta esquerda (sair / encerrar) */}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onExit();
          }}
          aria-label="Sair e encerrar"
          title="Voltar e encerrar"
          className={`absolute top-4 left-4 min-h-[48px] min-w-[48px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer ${
            controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Controles inferiores (áudio remoto + flash/inverter câmera quando aplicável) */}
        {showCameraControls || hasAudioTrack ? (
          <div
            className={`absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 ${
              controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            {showCameraControls && (!controlsReady || controlFeedback) ? (
              <p className="px-3 py-1 rounded-full bg-black/75 border border-white/15 text-[11px] text-[#C5CDDC] whitespace-nowrap">
                {controlFeedback ?? 'Controles remotos aguardando canal com E'}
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
                    title={
                      controlsReady
                        ? torchOn
                          ? 'Desligar lanterna'
                          : 'Ligar lanterna'
                        : 'Aguardando canal de controle aberto com E'
                    }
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
                    title={
                      controlsReady
                        ? 'Inverter câmera'
                        : 'Aguardando canal de controle aberto com E'
                    }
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
    </div>
  );
}
