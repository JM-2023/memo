import { Check, Copy, Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { downloadBlob } from "../lib/download";
import { useI18n } from "../lib/i18n";

/** The recovery code, shown once: in groups to write down, with a copy and a file to keep. */
export function RecoveryCode({ code }: { code: string }) {
  const { tr } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return; // Refused: the code is on screen, and the file is beside it.
    }
    setCopied(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopied(false), 2_000);
  }

  function save() {
    const text = tr(
      `MEMO recovery code\n${window.location.host}\n\n${code}\n\nThis code opens your notebook if you forget the passcode. Anyone who has it can do the same, so keep it private.\n`,
      `MEMO 恢复码\n${window.location.host}\n\n${code}\n\n忘记密码时，可用它重新打开笔记本。任何拿到它的人也能做到，请妥善保管。\n`
    );
    downloadBlob(new Blob([text], { type: "text/plain" }), "memo-recovery-code.txt");
  }

  return (
    <div className="recovery-code">
      <p className="recovery-code__text" aria-label={tr("Recovery code", "恢复码")}>
        {code.split("-").map((group, index) => (
          <span key={index}>
            {index > 0 ? <i>-</i> : null}
            {group}
          </span>
        ))}
      </p>
      <div className="recovery-code__actions">
        <button type="button" className="ghost-button" onClick={() => void copy()}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span aria-live="polite">{copied ? tr("Copied", "已复制") : tr("Copy", "复制")}</span>
        </button>
        <button type="button" className="ghost-button" onClick={save}>
          <Download size={14} aria-hidden="true" />
          {tr("Save as file", "保存为文件")}
        </button>
      </div>
    </div>
  );
}
