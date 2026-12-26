import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button, cn } from './index';

export interface ErrorBoundaryProps {
  children: ReactNode;
  label?: string;
  compact?: boolean;
  resetKey?: string | number;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary:${this.props.label ?? 'App'}]`, error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = () => {
    this.props.onReset?.();
    this.setState({ hasError: false });
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { compact = false, label } = this.props;
    const heading = label
      ? `Không thể hiển thị ${label.toLowerCase()}`
      : 'Đã xảy ra sự cố hiển thị';

    return (
      <div
        role="alert"
        className={cn(
          'flex items-center justify-center',
          compact ? 'py-4' : 'min-h-[260px] px-4 py-8',
        )}
      >
        <div
          className={cn(
            'w-full rounded-xl border border-[#DCE6DF] bg-white text-[#111827]',
            compact ? 'p-4 sm:p-5' : 'max-w-md p-6 text-center shadow-2xs',
          )}
        >
          <div
            className={cn(
              'flex gap-3',
              compact ? 'items-start justify-between flex-col sm:flex-row sm:items-center' : 'flex-col items-center',
            )}
          >
            <div className={cn('flex gap-3', compact ? 'items-start' : 'flex-col items-center')}>
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]">
                <AlertTriangle className="size-5" aria-hidden />
              </div>
              <div className={cn('space-y-1', !compact && 'text-center')}>
                <h2 className="text-sm sm:text-base font-bold text-[#111827]">{heading}</h2>
                <p className="text-xs sm:text-sm text-[#5B6860]">
                  Thành phần này vừa gặp lỗi ngoài ý muốn. Bạn có thể thử lại hoặc tải lại trang.
                </p>
              </div>
            </div>

            <div className={cn('flex flex-wrap items-center gap-2 shrink-0', !compact && 'mt-2 justify-center')}>
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={this.handleRetry}
                icon={<RefreshCw className="size-3.5" aria-hidden />}
              >
                Thử lại
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={this.handleReload}
              >
                Tải lại
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
