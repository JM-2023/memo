import { Loader2, NotebookPen } from "lucide-react";
import type { Boot } from "../app/useBoot";
import { useI18n } from "../lib/i18n";

interface SplashScreenProps {
  boot: Boot;
  failed: boolean;
  /** What went wrong, where the first answer said. */
  error: string | null;
}

/**
 * The start, while the notebook opens or when it can't. One element either way:
 * the mark holds still at the centre and a retry runs in place, where a remount
 * used to replay the mark's entrance and blank the line and button.
 */
export function SplashScreen({ boot, failed, error }: SplashScreenProps) {
  const { tr } = useI18n();
  const { bootFailures, bootRefocusRef, bootRetryButtonRef, bootRetrying, bootStill, retryBoot } = boot;
  const bootLine = bootStill
    ? tr("Still can’t reach the server. Check your connection and try again.", "仍然无法连接服务器，请检查网络后重试")
    : (error ?? tr("Couldn’t load your memos", "加载失败"));

  return (
    <div className="splash" role={failed ? undefined : "status"} aria-busy={bootRetrying || undefined}>
      <div className="splash-logo">
        <NotebookPen size={26} aria-hidden="true" />
      </div>
      {failed ? (
        <div className="splash-status">
          {/* Keyed by the failure, so one said again arrives again. */}
          <p className="splash-line" role="alert">
            <span key={bootFailures}>{bootLine}</span>
          </p>
          <button
            ref={bootRetryButtonRef}
            type="button"
            className={`ghost-button splash-retry${bootRetrying ? " is-busy" : ""}`}
            onClick={() => {
              bootRefocusRef.current = document.activeElement === bootRetryButtonRef.current;
              retryBoot();
            }}
            disabled={bootRetrying}
          >
            {/* Both labels share one cell, so going busy never resizes it;
                the busy one shows after the hold (app.css, "busy-swap"). */}
            <span className="busy-swap">
              <span aria-hidden={bootRetrying || undefined}>{tr("Retry", "重试")}</span>
              <span aria-hidden={!bootRetrying || undefined}>
                <Loader2 size={14} className="spin busy-spinner" aria-hidden="true" />
                {tr("Retrying…", "正在重试…")}
              </span>
            </span>
          </button>
        </div>
      ) : (
        <div className="splash-status">
          <span className="sr-only">{tr("Opening your notebook…", "正在打开笔记本…")}</span>
          <Loader2 size={20} className="spin splash-spinner" aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
