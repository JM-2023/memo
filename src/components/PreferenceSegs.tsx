import { useI18n } from "../lib/i18n";
import type { ThemeChoice } from "../lib/theme";
import { LiveIcon, type LiveMark } from "./LiveIcon";
import { useTip } from "./Tip";

/* One cell per choice, in the order the eye reads them: follow the system,
   then the two fixed looks. */
const THEME_OPTIONS: ({ choice: ThemeChoice; en: string; zh: string } & LiveMark)[] = [
  { choice: "system", live: "monitor", hue: "sky", en: "Follow system", zh: "跟随系统" },
  { choice: "light", live: "sun", hue: "amber", en: "Light", zh: "浅色" },
  { choice: "dark", live: "moon", hue: "indigo", en: "Dark", zh: "深色" }
];

interface SegProps {
  /** In a menu its choices are menu items; anywhere else, plain radios. */
  inMenu?: boolean;
}

/** Theme, a choice among three shown as one: a track with a glyph per look. */
export function ThemeSeg({ theme, onSetTheme, inMenu }: SegProps & { theme: ThemeChoice; onSetTheme: (choice: ThemeChoice) => void }) {
  const { tr } = useI18n();
  const tip = useTip();
  return (
    <span className="lang-seg theme-seg" data-theme-choice={theme}>
      <span className="lang-seg-thumb" aria-hidden="true" />
      {THEME_OPTIONS.map((option) => {
        const active = theme === option.choice;
        return (
          <button
            key={option.choice}
            type="button"
            role={inMenu ? "menuitemradio" : "radio"}
            className={active ? "is-active" : ""}
            data-hue={option.hue}
            aria-checked={active}
            aria-label={tr(option.en, option.zh)}
            {...tip.bind({ text: tr(option.en, option.zh) })}
            onClick={() => onSetTheme(option.choice)}
          >
            <LiveIcon name={option.live} on={active} size={16} />
          </button>
        );
      })}
    </span>
  );
}

const LANGUAGES = [
  { id: "en", label: "EN", en: "English interface", zh: "英文界面" },
  { id: "zh-CN", label: "中文", en: "Simplified Chinese interface", zh: "简体中文界面" }
] as const;

export function LanguageSeg({ inMenu }: SegProps) {
  const { language, setLanguage, tr } = useI18n();
  return (
    <span className="lang-seg" data-lang={language}>
      <span className="lang-seg-thumb" aria-hidden="true" />
      {LANGUAGES.map((option) => {
        const active = language === option.id;
        return (
          <button
            key={option.id}
            type="button"
            lang={option.id}
            role={inMenu ? "menuitemradio" : "radio"}
            className={active ? "is-active" : ""}
            aria-checked={active}
            aria-label={tr(option.en, option.zh)}
            onClick={() => setLanguage(option.id)}
          >
            {option.label}
          </button>
        );
      })}
    </span>
  );
}
