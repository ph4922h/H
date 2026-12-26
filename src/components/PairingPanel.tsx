import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Link2,
  LogIn,
  LogOut,
  Smartphone,
  Unlink,
} from 'lucide-react';
import type { DeviceRole, PairingRoomDoc } from '../services/roomService';

interface PairingPanelProps {
  user: User | null;
  authReady: boolean;
  role: DeviceRole | null;
  room: PairingRoomDoc | null;
  defaultDeviceNameH: string;
  defaultDeviceNameE: string;
  busy: boolean;
  feedback: string | null;
  errorMessage: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onCreateRoomH: () => Promise<void>;
  onJoinRoomE: (code: string) => Promise<void>;
  onUnpair: () => Promise<void>;
}

export function PairingPanel({
  user,
  authReady,
  role,
  room,
  defaultDeviceNameH,
  defaultDeviceNameE,
  busy,
  feedback,
  errorMessage,
  onSignIn,
  onSignOut,
  onCreateRoomH,
  onJoinRoomE,
  onUnpair,
}: PairingPanelProps) {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const handleJoinSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!joinCode.trim()) return;
    await onJoinRoomE(joinCode);
  };

  const handleCopyCode = async () => {
    if (!room?.roomCode) return;
    try {
      await navigator.clipboard.writeText(room.roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#11141B] border border-white/[0.08] p-5 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-white/[0.07]">
        <div>
          <p className="text-xs font-medium text-[#8D98AD]">
            Firebase gratuito · acesso restrito a 2 contas
          </p>
          <h2 className="text-base font-semibold text-[#F2F4F8] mt-1">
            Pareamento privado H &amp; E
          </h2>
          <p className="text-sm text-[#9AA5B8] mt-1 leading-relaxed max-w-2xl">
            Cada celular entra com sua própria conta Google. Nenhuma outra conta
            consegue listar ou acessar a sala depois de pareada.
          </p>
        </div>

        {authReady && user ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSignOut()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#C5CDDC] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sair</span>
          </button>
        ) : null}
      </div>

      {!authReady ? (
        <p className="text-sm text-[#8D98AD]">Verificando sessão Google…</p>
      ) : !user ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-sm text-[#9AA5B8] leading-relaxed">
            Entre com sua conta Google para criar o código no celular{' '}
            <strong className="text-[#F2F4F8]">H</strong> ou digitar o código no
            celular <strong className="text-[#F2F4F8]">E</strong>.
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSignIn()}
            className="w-full sm:w-auto min-h-[46px] px-5 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Entrar com Google</span>
          </button>
        </div>
      ) : room ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-4 space-y-1.5">
              <p className="text-xs text-[#7C879C]">Código da sala privada</p>
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-2xl font-medium tracking-wider text-[#F2F4F8]">
                  {room.roomCode}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.08] text-xs font-medium text-[#C5CDDC] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#5C94FF]" aria-hidden="true" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-xs text-[#8D98AD]">
                {room.status === 'paired'
                  ? `Pareado entre ${room.hostName} e ${room.guestName ?? defaultDeviceNameE}.`
                  : 'Envie este código ao celular E para concluir o pareamento.'}
              </p>
            </div>

            <div className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#7C879C]">Papel deste aparelho</span>
                <span className="font-medium text-[#7AA8FF]">
                  {role === 'E' ? 'Dispositivo E (Pareado)' : 'Dispositivo H (Responsável)'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#7C879C]">Conta ativa</span>
                <span className="text-[#C5CDDC] truncate max-w-[200px]">
                  {user.displayName || user.email || 'Google'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#7C879C]">Situação</span>
                <span className="text-[#F2F4F8] font-medium">
                  {room.status === 'paired' ? 'Conectado' : 'Aguardando celular E'}
                </span>
              </div>
            </div>
          </div>

          {room.status === 'paired' ? (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onUnpair()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.1] text-xs font-medium text-[#E2E6EF] inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Desfazer pareamento</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F2F4F8]">
                <Smartphone className="w-4 h-4 text-[#5C94FF]" aria-hidden="true" />
                <span>Este é o celular H (Responsável)</span>
              </div>
              <p className="text-xs text-[#9AA5B8] mt-2 leading-relaxed">
                Gera um código privado único para conectar apenas o seu celular{' '}
                {defaultDeviceNameE}.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onCreateRoomH()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Criar código para {defaultDeviceNameH}</span>
            </button>
          </div>

          <form
            onSubmit={(event) => void handleJoinSubmit(event)}
            className="rounded-xl bg-[#0D1017] border border-white/[0.07] p-4 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F2F4F8]">
                <Link2 className="w-4 h-4 text-[#A6B0C2]" aria-hidden="true" />
                <span>Este é o celular E (Conectado)</span>
              </div>
              <p className="text-xs text-[#9AA5B8] leading-relaxed">
                Use uma segunda conta Google e digite o código criado no celular
                H.
              </p>
              <input
                type="text"
                value={joinCode}
                onChange={(event) =>
                  setJoinCode(event.target.value.toUpperCase().slice(0, 12))
                }
                placeholder="Ex.: HE4K92MP"
                aria-label="Código de pareamento do celular H"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#11141B] border border-white/[0.12] font-mono text-sm tracking-wider text-[#F2F4F8] placeholder:text-[#667188] focus:border-[#5C94FF] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busy || joinCode.trim().length < 6}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#171B24] hover:bg-[#1D222E] border border-white/[0.12] text-sm font-medium text-[#F2F4F8] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Conectar como {defaultDeviceNameE}
            </button>
          </form>
        </div>
      )}

      {feedback ? (
        <p className="text-xs text-[#7AA8FF]">{feedback}</p>
      ) : null}
      {errorMessage ? (
        <p className="text-xs text-amber-300">{errorMessage}</p>
      ) : null}
    </section>
  );
}
