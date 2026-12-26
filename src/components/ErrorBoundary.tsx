import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Erro inesperado na aplicação.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro capturado pelo ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#0A0C10] text-[#F2F4F8] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#11141B] border border-white/[0.1] p-6 space-y-4">
            <div className="w-11 h-11 rounded-xl bg-[#171B24] flex items-center justify-center">
              <ShieldAlert className="w-5 h-5 text-amber-400" aria-hidden="true" />
            </div>
            <h1 className="text-lg font-semibold">
              Ocorreu um problema de comunicação
            </h1>
            <p className="text-sm text-[#9AA5B8] leading-relaxed">
              Não foi possível concluir a operação. Recarregue o aplicativo e
              confirme se você está conectado à sua conta Google autorizada.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-xl bg-[#5C94FF] hover:bg-[#407EF5] text-[#070A10] text-sm font-semibold transition-colors cursor-pointer"
            >
              Recarregar aplicativo
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
