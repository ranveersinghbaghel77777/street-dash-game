import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let friendly = 'Something went wrong while syncing game data. Please reload and try again.';
    if (error.message.includes('permission') || error.message.includes('Missing or insufficient')) {
      friendly = 'Access was blocked by security rules. Please sign in with a verified Google account and retry.';
    } else if (error.message.includes('Quota exceeded')) {
      friendly = 'Daily cloud database quota reached. Your local progress is safe—please try again tomorrow.';
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Street Dash ErrorBoundary caught:', error.message, info.componentStack);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090D1A] p-4 text-white">
        <div className="w-full max-w-md rounded-3xl border-[3px] border-[#0F172A] bg-[#172038] p-6 text-center shadow-[0_10px_0_#0B1020]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#0F172A] bg-[#451A1A]">
            <AlertTriangle className="h-6 w-6 text-[#FB7185]" aria-hidden="true" />
          </div>
          <h1 className="font-display mt-4 text-xl font-extrabold text-white">
            Oops — Quick Pit Stop
          </h1>
          <p className="mt-2 text-sm text-slate-300">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="font-display mt-5 inline-flex min-h-[46px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-[#0F172A] bg-[#22C55E] px-6 py-2 text-base font-extrabold text-[#052E16] shadow-[0_4px_0_#0F172A] hover:bg-[#4ADE80]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reload Game</span>
          </button>
        </div>
      </div>
    );
  }
}
