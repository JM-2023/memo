import type { BootstrapLoad } from "../app/useBootstrapLoad";
import type { Records } from "../app/useRecords";
import { useI18n } from "../lib/i18n";
import type { SyncStatus } from "../lib/useSync";
import { RollingText } from "./RollingText";
import { SyncNotice } from "./SyncNotice";

interface ConnectionNoticeProps {
  records: Records;
  coldLoad: BootstrapLoad;
  retrySync: () => Promise<boolean>;
  syncStatus: SyncStatus;
  syncNotice: string | null;
}

/**
 * What stands between this page and the whole notebook, when something does: a
 * cold start still loading, or no line to the server.
 */
export function ConnectionNotice({ records, coldLoad, retrySync, syncStatus, syncNotice }: ConnectionNoticeProps) {
  const { formatNumber, tr } = useI18n();
  const { bootstrapLoad, loadedMemoCount } = records;
  const { retryBootstrap } = coldLoad;

  return (
    <SyncNotice
      notice={
        bootstrapLoad
          ? // A cold start shows its first page at once; this line counts
            // the rest in, and says so plainly if a page keeps failing
            // (the next attempt resumes where loading stopped). Not a
            // live region: the count ticks per page, so only a failure
            // is spoken (see above).
            bootstrapLoad.failed
            ? {
                kind: "load-failed",
                text:
                  bootstrapLoad.total === null
                    ? tr(`Couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} loaded`, `其余笔记载入失败 · 已载入 ${formatNumber(loadedMemoCount)} 条`)
                    : tr(
                        `Couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} of ${formatNumber(bootstrapLoad.total)} loaded`,
                        `其余笔记载入失败 · 已载入 ${formatNumber(loadedMemoCount)} / ${formatNumber(bootstrapLoad.total)}`
                      ),
                failedText:
                  bootstrapLoad.total === null
                    ? tr(`Still couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} loaded`, `其余笔记仍未载入 · 已载入 ${formatNumber(loadedMemoCount)} 条`)
                    : tr(
                        `Still couldn’t load the rest of your memos · ${formatNumber(loadedMemoCount)} of ${formatNumber(bootstrapLoad.total)} loaded`,
                        `其余笔记仍未载入 · 已载入 ${formatNumber(loadedMemoCount)} / ${formatNumber(bootstrapLoad.total)}`
                      ),
                onRetry: retryBootstrap
              }
            : {
                kind: "loading",
                text:
                  bootstrapLoad.total === null
                    ? tr(`Loading memos · ${formatNumber(loadedMemoCount)} loaded`, `正在载入笔记 · 已载入 ${formatNumber(loadedMemoCount)} 条`)
                    : tr(
                        `Loading memos · ${formatNumber(loadedMemoCount)} of ${formatNumber(bootstrapLoad.total)}`,
                        `正在载入笔记 · ${formatNumber(loadedMemoCount)} / ${formatNumber(bootstrapLoad.total)}`
                      ),
                // The same words with the count on the odometer, so each
                // page rolls its figures on instead of re-printing them.
                line:
                  bootstrapLoad.total === null ? (
                    <>
                      {tr("Loading memos · ", "正在载入笔记 · 已载入 ")}
                      <RollingText value={loadedMemoCount} />
                      {tr(" loaded", " 条")}
                    </>
                  ) : (
                    <>
                      {tr("Loading memos · ", "正在载入笔记 · ")}
                      <RollingText value={loadedMemoCount} />
                      {tr(` of ${formatNumber(bootstrapLoad.total)}`, ` / ${formatNumber(bootstrapLoad.total)}`)}
                    </>
                  )
              }
          : syncNotice
            ? // Offline, or pulls failing while online. Until it clears,
              // the feed is the last good sync — which is still the
              // whole notebook (see syncNotice).
              syncStatus.online
              ? {
                  kind: "unreachable",
                  text: syncNotice,
                  failedText: tr("Still can’t reach the server · showing your last synced memos", "仍无法连接服务器 · 显示上次同步的笔记"),
                  onRetry: retrySync
                }
              : { kind: "offline", text: syncNotice }
            : null
      }
    />
  );
}
