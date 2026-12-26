import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Flashlight,
  FlashlightOff,
  SwitchCamera,
} from 'lucide-react';

interface FullscreenScreenViewerProps {
  stream: MediaStream | null;
  label?: string;
  showCameraControls?: boolean;
  torchOn?: boolean;
  onToggleTorch?: () => void;
  onSwitchCamera?: () => void;
  onExit: () => void;
}

export function FullscreenScreenViewer({
  stream,
  label = 'Transmissão de tela em tela cheia',
  showCameraControls = false,
  torchOn = false,
  onToggleTorch,
  onSwitchCamera,
  onExit,
}: FullscreenScreenViewerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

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
        className="w-full h-full object-contain pointer-events-none"
      />

      {/* Controles alternados apenas por toque na tela (sem temporizador) */}
      <div
        className={`fixed inset-0 pointer-events-none transition-opacity duration-200 ${
          controlsVisible ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Seta esquerda (sair / voltar) */}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onExit();
          }}
          aria-label="Sair"
          title="Voltar"
          className={`absolute top-4 left-4 min-h-[44px] min-w-[44px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer ${
            controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Flash e inverter câmera exibidos apenas na opção Câmera */}
        {showCameraControls ? (
          <div
            className={`absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-3 ${
              controlsVisible ? 'pointer-events-auto' : 'pointer-events-none'
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => onToggleTorch?.()}
              aria-label={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
              aria-pressed={torchOn}
              title={torchOn ? 'Desligar lanterna' : 'Ligar lanterna'}
              className={`min-h-[42px] min-w-[42px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors cursor-pointer ${
                torchOn
                  ? 'bg-amber-400/90 border-amber-200/70 text-[#0A0C10]'
                  : 'bg-black/65 hover:bg-black/85 border-white/20 text-white'
              }`}
            >
              {torchOn ? (
                <Flashlight className="w-4 h-4" aria-hidden="true" />
              ) : (
                <FlashlightOff className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onSwitchCamera?.()}
              aria-label="Inverter câmera"
              title="Inverter câmera"
              className="min-h-[42px] min-w-[42px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <SwitchCamera className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
