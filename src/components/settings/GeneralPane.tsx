import { useI18n } from "../../lib/i18n";
import type { ThemeChoice } from "../../lib/theme";
import { LanguageSeg, ThemeSeg } from "../PreferenceSegs";
import { PaneHead, useSettingsPane } from "./SettingsShell";

export interface GeneralPaneProps {
  theme: ThemeChoice;
  onSetTheme: (choice: ThemeChoice) => void;
  /** Both start once the panel has gone: their progress and questions stand where it was. */
  onExportData: () => void;
  onImportData: () => void;
}

/** How the app looks and reads, and the notebook's way out and back in. */
export function GeneralPane({ theme, onSetTheme, onExportData, onImportData }: GeneralPaneProps) {
  const { tr } = useI18n();
  const { leave } = useSettingsPane();
  return (
    <>
      <PaneHead title={tr("General", "通用")} />
      <div className="settings-body scroll-edges">
        <section className="settings-group">
          <h3 className="settings-group-title">{tr("Appearance", "外观")}</h3>
          <div className="settings-row">
            <span className="settings-row-label">{tr("Theme", "主题")}</span>
            <span role="radiogroup" aria-label={tr("Theme", "主题")}>
              <ThemeSeg theme={theme} onSetTheme={onSetTheme} />
            </span>
          </div>
          <div className="settings-row">
            <span className="settings-row-label">{tr("Language", "语言")}</span>
            <span role="radiogroup" aria-label={tr("Language", "语言")}>
              <LanguageSeg />
            </span>
          </div>
        </section>
        <section className="settings-group">
          <h3 className="settings-group-title">{tr("Backup", "备份")}</h3>
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-label">{tr("Export data", "导出数据")}</span>
              <p>{tr("All memos and pictures in one file, readable without the passcode.", "全部笔记和图片存成一个文件，打开它不需要密码。")}</p>
            </div>
            <button type="button" className="ghost-button" onClick={() => leave(onExportData)}>
              {tr("Export", "导出")}
            </button>
          </div>
          <div className="settings-row">
            <div className="settings-row-text">
              <span className="settings-row-label">{tr("Import data", "导入数据")}</span>
              <p>{tr("Adds the memos of a backup to this notebook.", "把备份里的笔记加进这个笔记本。")}</p>
            </div>
            <button type="button" className="ghost-button" onClick={() => leave(onImportData)}>
              {tr("Import…", "导入…")}
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
