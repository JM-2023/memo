import { ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { useI18n } from "../../lib/i18n";
import { PasscodePane } from "./PasscodePane";
import { RecoveryPane } from "./RecoveryPane";
import { PaneHead, useSettingsPane, type SettingsPage } from "./SettingsShell";

export interface SecurityPaneProps {
  page?: SettingsPage;
  onPage: (page: SettingsPage | undefined) => void;
  /** The passcode was changed; the panel has already gone. */
  onPasscodeChanged: () => void;
  onRecoveryRenewed: () => void;
  onAuthLost: () => void;
}

/** What opens the notebook: the passcode, and the recovery code for when it is forgotten. */
export function SecurityPane({ page, onPage, onPasscodeChanged, onRecoveryRenewed, onAuthLost }: SecurityPaneProps) {
  // Back from a page, focus returns to the row that opened it.
  const cameFromRef = useRef<SettingsPage | null>(null);
  useEffect(() => {
    if (page) cameFromRef.current = page;
  }, [page]);
  if (page === "passcode") return <PasscodePane onBack={() => onPage(undefined)} onDone={onPasscodeChanged} onAuthLost={onAuthLost} />;
  if (page === "recovery") return <RecoveryPane onBack={() => onPage(undefined)} onRenewed={onRecoveryRenewed} onAuthLost={onAuthLost} />;
  return <SecurityList cameFrom={cameFromRef} onPage={onPage} />;
}

function SecurityList({ cameFrom, onPage }: { cameFrom: { current: SettingsPage | null }; onPage: (page: SettingsPage) => void }) {
  const { tr } = useI18n();
  useSettingsPane();
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = cameFrom.current;
    cameFrom.current = null;
    if (from) listRef.current?.querySelector<HTMLElement>(`[data-page="${from}"]`)?.focus({ preventScroll: true });
  }, [cameFrom]);
  const rows: { page: SettingsPage; label: string; note: string }[] = [
    { page: "passcode", label: tr("Change passcode", "修改密码"), note: tr("Your other signed-in devices will ask for the new one.", "修改后，其他已登录的设备需要输入新密码。") },
    { page: "recovery", label: tr("Recovery code", "恢复码"), note: tr("Opens your memos if you forget the passcode. Replace it if the one you saved is lost.", "忘记密码时用它打开笔记。保存的那份丢了，可以换一个新的。") }
  ];
  return (
    <>
      <PaneHead title={tr("Security", "安全")} />
      <div ref={listRef} className="settings-body scroll-edges">
        <div className="settings-group">
          {rows.map((row) => (
            <button key={row.page} type="button" className="settings-row settings-link" data-page={row.page} aria-describedby={`settings-${row.page}-note`} aria-label={row.label} onClick={() => onPage(row.page)}>
              <span className="settings-row-text">
                <span className="settings-row-label">{row.label}</span>
                <span id={`settings-${row.page}-note`} className="settings-row-note">
                  {row.note}
                </span>
              </span>
              <ChevronRight size={16} className="settings-chevron" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
