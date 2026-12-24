import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";

export type Language = "en" | "zh-CN";
export type CountUnit = "memo" | "day" | "character" | "image" | "tag" | "item" | "group";

interface I18nContextValue {
  language: Language;
  locale: "en-US" | "zh-CN";
  setLanguage: (language: Language) => void;
  tr: (en: string, zh: string) => string;
  formatNumber: (value: number) => string;
  count: (value: number, unit: CountUnit) => string;
  errorMessage: (cause: unknown, fallbackEn?: string, fallbackZh?: string) => string;
}

const STORAGE_KEY = "memo:language";
const I18nContext = createContext<I18nContextValue | null>(null);

const ENGLISH_UNITS: Record<CountUnit, readonly [singular: string, plural: string]> = {
  memo: ["memo", "memos"],
  day: ["day", "days"],
  character: ["character", "characters"],
  image: ["image", "images"],
  tag: ["tag", "tags"],
  item: ["item", "items"],
  group: ["group", "groups"]
};

const CHINESE_UNITS: Record<CountUnit, string> = {
  memo: "条笔记",
  day: "天",
  character: "字",
  image: "张图片",
  tag: "个标签",
  item: "项",
  group: "组"
};

interface ErrorTranslation {
  en: string;
  zh: string;
}

const KNOWN_ERRORS: Record<string, ErrorTranslation> = {
  "Authentication required": { en: "Your session has expired. Enter your passcode again.", zh: "登录已过期，请重新输入密码" },
  "Invalid login": { en: "Incorrect passcode. Please try again.", zh: "密码错误，请重试" },
  "Wrong current passcode": { en: "The current passcode is incorrect. Please try again.", zh: "当前密码不正确，请重试" },
  "Passcode already configured": { en: "A passcode has already been configured.", zh: "访问密码已经设置" },
  "Invalid origin": { en: "This request came from an invalid origin.", zh: "请求来源无效" },
  "Invalid request body": { en: "The request data is invalid.", zh: "请求数据无效" },
  "Memo not found": { en: "Memo not found.", zh: "笔记不存在" },
  "Image not found": { en: "Image not found.", zh: "图片不存在" },
  "SESSION_SECRET is missing": { en: "The server is missing SESSION_SECRET.", zh: "服务器缺少 SESSION_SECRET 配置" },
  "Setup failed": { en: "Setup failed. Please try again.", zh: "设置失败，请重试" },
  "Change failed": { en: "The change failed. Please try again.", zh: "修改失败，请重试" },
  "Auth failed": { en: "Authentication failed. Please try again.", zh: "身份验证失败，请重试" },
  "无效的标签": { en: "Invalid tag.", zh: "无效的标签" },
  "无效的标签名": { en: "Invalid tag name.", zh: "无效的标签名" },
  "新旧名称相同": { en: "The new tag name is the same as the current name.", zh: "新旧名称相同" },
  "标签不存在": { en: "Tag not found.", zh: "标签不存在" },
  "内容不能为空": { en: "Content cannot be empty.", zh: "内容不能为空" },
  "笔记在回收站中，请先恢复": { en: "Restore this memo before editing it.", zh: "笔记在回收站中，请先恢复" },
  "无法读取图片": { en: "The image could not be read.", zh: "无法读取图片" },
  "无法处理图片": { en: "The image could not be processed.", zh: "无法处理图片" },
  "图片压缩后仍然过大": { en: "The image is still too large after compression.", zh: "图片压缩后仍然过大" },
  "Unable to read image": { en: "The image could not be read.", zh: "无法读取图片" },
  "Unable to process image": { en: "The image could not be processed.", zh: "无法处理图片" },
  "Image is still too large after compression": { en: "The image is still too large after compression.", zh: "图片压缩后仍然过大" },
  "图片过大": { en: "The image is too large.", zh: "图片过大" },
  "不支持的图片格式": { en: "This image format is not supported.", zh: "不支持的图片格式" }
};

/**
 * With no stored choice, follow the browser's first preferred language:
 * any Chinese variant opens in Simplified Chinese, everything else in
 * English. public/theme-init.js applies the same rule before first paint.
 */
export function defaultLanguage(): Language {
  try {
    const preferred = navigator.languages?.[0] ?? navigator.language ?? "";
    return preferred.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
  } catch {
    return "en";
  }
}

function parseLanguage(value: string | null): Language {
  return value === "zh-CN" || value === "en" ? value : defaultLanguage();
}

function loadLanguage(): Language {
  try {
    return parseLanguage(localStorage.getItem(STORAGE_KEY));
  } catch {
    return defaultLanguage();
  }
}

function messageOf(cause: unknown): string | null {
  if (typeof cause === "string") return cause.trim() || null;
  if (cause instanceof Error) return cause.message.trim() || null;
  if (cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string") {
    return cause.message.trim() || null;
  }
  return null;
}

function fieldOf(cause: unknown, field: string): unknown {
  return cause && typeof cause === "object" && field in cause ? (cause as Record<string, unknown>)[field] : undefined;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(loadLanguage);
  const locale = language === "zh-CN" ? "zh-CN" : "en-US";

  useLayoutEffect(() => {
    document.documentElement.lang = language;
    try {
      // The browser-derived default needs no durable record, so a device keeps
      // following its system language until the owner picks one. A storage
      // event that removes the key resets peers to that same default, whose
      // effect then leaves the key absent instead of writing it back.
      if (language === defaultLanguage()) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, language);
    } catch {
      // Private browsing or disabled storage: retain the in-memory choice.
    }
  }, [language]);

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      setLanguage(parseLanguage(event.key === null ? null : event.newValue));
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const tr = useCallback((en: string, zh: string) => (language === "zh-CN" ? zh : en), [language]);
  /* Group separators from five digits on. Every number this app shows is a
     tally — memos, tags, active days, characters — read at a glance beside
     its label, and the counts are set tabular so they line up down a list:
     a comma at 1,000 would push a four-digit row out of the column the rest
     of the list holds, for no gain in reading. Past four digits the reader
     starts counting digits to get the size (15880 or 158800?), so from
     there the separator earns its place: 15,880. */
  const formatters = useMemo(
    () => ({ plain: new Intl.NumberFormat(locale, { useGrouping: false }), grouped: new Intl.NumberFormat(locale, { useGrouping: true }) }),
    [locale]
  );
  const formatNumber = useCallback(
    (value: number) => (Math.abs(value) >= 10_000 ? formatters.grouped : formatters.plain).format(value),
    [formatters]
  );

  const count = useCallback(
    (value: number, unit: CountUnit) => {
      const number = formatNumber(value);
      if (language === "zh-CN") return `${number} ${CHINESE_UNITS[unit]}`;
      const [singular, plural] = ENGLISH_UNITS[unit];
      return `${number} ${Math.abs(value) === 1 ? singular : plural}`;
    },
    [language, formatNumber]
  );

  const errorMessage = useCallback(
    (cause: unknown, fallbackEn = "Something went wrong. Please try again.", fallbackZh = "操作失败，请重试") => {
      const codeValue = fieldOf(cause, "code");
      const code = typeof codeValue === "string" ? codeValue : null;
      const paramsValue = fieldOf(cause, "params");
      const params = paramsValue && typeof paramsValue === "object" && !Array.isArray(paramsValue) ? (paramsValue as Record<string, unknown>) : null;
      const localized = (en: string, zh: string) => (language === "zh-CN" ? zh : en);

      switch (code) {
        case "AUTH_REQUIRED":
          return localized("Your session has expired. Enter your passcode again.", "登录已过期，请重新输入密码");
        case "INVALID_LOGIN":
          return localized("Incorrect passcode. Please try again.", "密码错误，请重试");
        case "WRONG_CURRENT_PASSCODE":
          return localized("The current passcode is incorrect. Please try again.", "当前密码不正确，请重试");
        case "RECOVERY_CODE_WRONG":
          return localized("This recovery code doesn’t open the notebook. Check it and try again.", "这个恢复码打不开笔记本，请核对后重试");
        case "CLIENT_OUTDATED":
          return localized("This page is out of date. Reload it and sign in again.", "页面版本过旧，请刷新后重新登录");
        case "E2EE_SETUP_REQUIRED":
        case "E2EE_NOT_FINISHED":
          return localized("Your notebook isn’t fully encrypted yet. Reload the page to finish.", "笔记本尚未完成加密，请刷新页面继续");
        case "E2EE_IN_PROGRESS":
          return localized(
            "Encryption has already begun. Continue with the new passcode chosen then.",
            "加密已经开始，请用当时设置的新密码继续"
          );
        case "E2EE_REPLACED":
          return localized(
            "Another device started this over, so the passcode and recovery code you chose here were not used. Continue with the ones chosen there.",
            "另一台设备重新开始了加密，你在这里设置的密码和恢复码没有生效，请用那台设备上设置的继续"
          );
        case "BACKUP_INCOMPLETE":
          return localized(
            "Another device has started encrypting, so a backup from here would be incomplete.",
            "另一台设备已经开始加密，现在保存的备份会不完整"
          );
        case "E2EE_ALREADY_ACTIVE":
          return localized("Your notebook is encrypted now. Sign in with the new passcode chosen for it.", "笔记本已经完成加密，请用当时设置的新密码登录");
        case "NOT_ENCRYPTED":
          return localized("The server refused data that wasn’t encrypted. Reload the page and try again.", "服务器拒绝了未加密的数据，请刷新页面后重试");
        case "KEY_MISMATCH":
          return localized("This memo changed elsewhere. Reload the page and try again.", "这条笔记已在别处更新，请刷新页面后重试");
        case "MEMO_UNREADABLE":
          return localized("This memo could not be decrypted, so it can’t be edited.", "这条笔记无法解密，不能编辑");
        case "NOTEBOOK_LOADING":
          return localized("Your older memos are still loading. Try again in a moment.", "较早的笔记仍在载入，请稍后再试");
        case "ACCESS_KEY_NOT_FOUND":
          return localized("This access key no longer exists.", "这个访问密钥已不存在");
        case "ACCESS_LIMIT_EXCEEDED":
          return localized("There are too many access keys. Revoke one you no longer use.", "访问密钥数量已达上限，请先撤销不再使用的密钥");
        case "PASSCODE_ALREADY_CONFIGURED":
          return localized("A passcode has already been configured.", "访问密码已经设置");
        case "INVALID_REQUEST_BODY":
          return localized("The request data is invalid.", "请求数据无效");
        case "MEMO_NOT_FOUND":
          return localized("Memo not found.", "笔记不存在");
        case "MEMO_ID_RETIRED":
          return localized(
            "That memo was permanently deleted. Your draft is safe — save again to create it with a new id.",
            "原笔记已被永久删除，草稿仍然保留，再次保存会使用新的编号创建"
          );
        case "MEMO_TRASHED":
          return localized("Restore this memo before editing it.", "笔记在回收站中，请先恢复");
        case "MEMO_NOT_TRASHED":
          return localized("Move this memo to Trash before permanently deleting it.", "请先将笔记移入回收站，再彻底删除");
        case "VERSION_CONFLICT":
          return localized("This memo changed elsewhere. Review the latest version and try again.", "这条笔记已在别处更新，请确认最新版本后重试");
        case "DECRYPTION_FAILED":
          return localized(
            "The memos could not be decrypted. Check the server MEMO_ENC_KEY; no data will be written until it is fixed.",
            "无法解密笔记，请检查服务器 MEMO_ENC_KEY，修复前不会写入数据"
          );
        case "MEMO_EMPTY":
          return localized("A memo must contain text or at least one image.", "笔记需要包含文字或至少一张图片");
        case "MEMO_CONTENT_TOO_LONG": {
          const rawMax = params?.max;
          const max = typeof rawMax === "number" ? rawMax : typeof rawMax === "string" && rawMax.trim() ? Number(rawMax) : Number.NaN;
          if (!Number.isFinite(max)) return localized("This memo is too long.", "这条笔记内容过长");
          const formattedMax = formatNumber(max);
          return localized(`A memo can contain up to ${formattedMax} characters.`, `每条笔记最多可包含 ${formattedMax} 个字符`);
        }
        case "IMAGE_LIMIT_EXCEEDED": {
          const rawMax = params?.max;
          const max = typeof rawMax === "number" ? rawMax : typeof rawMax === "string" && rawMax.trim() ? Number(rawMax) : Number.NaN;
          if (!Number.isFinite(max)) return localized("This memo contains too many images.", "这条笔记包含的图片过多");
          const formattedMax = formatNumber(max);
          return localized(
            `A memo can contain up to ${formattedMax} ${Math.abs(max) === 1 ? "image" : "images"}.`,
            `每条笔记最多可包含 ${formattedMax} 张图片`
          );
        }
        case "IMAGE_TOO_LARGE":
          return localized("The image is too large.", "图片过大");
        case "IMAGE_TYPE_UNSUPPORTED":
          return localized("This image format is not supported.", "不支持的图片格式");
        case "BACKUP_MEMO_INVALID":
          return localized("The backup contains an invalid memo. Nothing from this chunk was imported.", "备份中包含无效笔记，本批次未导入任何内容");
        case "BACKUP_IMAGE_INVALID":
          return localized("The backup contains an invalid image attachment. Nothing from this chunk was imported.", "备份中包含无效图片，本批次未导入任何内容");
        case "BACKUP_CHANGED":
          return localized(
            "Your notebook changed while the backup was exporting. Export again for a copy that matches one moment.",
            "导出期间笔记有改动，请重新导出，以得到同一时刻的完整备份"
          );
        case "EXPORT_FORMAT_UNSUPPORTED":
          return localized(
            "The server sent the backup in a format this page can’t read. Reload the page and export again.",
            "无法识别服务器返回的备份格式，请刷新页面后重新导出"
          );
        case "TAG_INVALID":
          return localized("The tag name is invalid.", "无效的标签名");
        case "TAG_NAME_UNCHANGED":
          return localized("The new tag name is the same as the current name.", "新旧名称相同");
        case "TAG_NOT_FOUND":
          return localized("Tag not found.", "标签不存在");
        case "TAG_SYNC_FAILED":
          return localized("Couldn’t sync every memo. Sync again before changing tags.", "笔记未同步完整，请同步后再修改标签");
        case "TAG_ACCESS_UNREADABLE":
          return localized("Couldn’t verify all AI access rules. Review the access keys before changing tags.", "无法核对所有 AI 访问规则，请检查访问密钥后再修改标签");
        case "TAG_UNREADABLE":
          return localized("Some memos couldn’t be decrypted. Resolve them before changing tags across the notebook.", "有笔记无法解密，请先处理这些笔记，再批量修改标签");
        case "TAG_UNDO_CHANGED":
          return localized("The tags or memos changed since the rename. Undo was cancelled.", "重命名后标签或笔记有变化，已取消撤销");
        case "TAG_REWRITE_PARTIAL":
          return localized(
            `Updated ${params?.updated}, failed ${params?.failed}. Pins and filters were kept. Sync and try again.`,
            `已更新 ${params?.updated} 条，失败 ${params?.failed} 条。置顶和筛选已保留，请同步后重试`
          );
        case "TAG_REWRITE_BLOCKED":
          return localized(
            "Some memos would be left empty or too long. Edit them first — nothing was changed.",
            "部分笔记会变成空白或超出长度上限，请先编辑这些笔记，本次未做任何修改"
          );
        case "IMAGE_NOT_FOUND":
          return localized("Image not found.", "图片不存在");
        case "INVALID_ORIGIN":
          return localized("This request came from an invalid origin.", "请求来源无效");
        case "STORAGE_FULL":
          return localized(
            "The D1 database is full, so nothing new can be saved. Empty Trash or permanently delete memos with images to free space.",
            "D1 数据库已满，暂时无法保存新内容。清空回收站或彻底删除带图片的笔记即可释放空间"
          );
        case "NETWORK_ERROR":
          return localized("Couldn’t reach the server. Check your connection and try again.", "无法连接服务器，请检查网络后重试");
        case "REQUEST_TIMEOUT":
          return localized("The server took too long to respond. Try again.", "服务器响应超时，请重试");
        case "SETUP_DISABLED":
          return localized(
            "This address can’t create the first passcode. Set APP_PASSWORD_HASH when you deploy, then reload.",
            "这个地址不能创建首个密码。请在部署时设置 APP_PASSWORD_HASH，然后刷新页面"
          );
        case "SERVER_MISCONFIGURED":
          return localized(
            "The server is missing SESSION_SECRET. Add it with wrangler secret put SESSION_SECRET (on Pages: wrangler pages secret put), then redeploy.",
            "服务器缺少 SESSION_SECRET。请用 wrangler secret put SESSION_SECRET（Pages 上是 wrangler pages secret put）添加后重新部署"
          );
        case "INTERNAL_ERROR":
          return localized("The server could not complete the request. Please try again.", "服务器无法完成请求，请重试");
        case "REQUEST_FAILED": {
          const statusValue = fieldOf(cause, "status");
          return typeof statusValue === "number"
            ? localized(`Request failed (${statusValue})`, `请求失败 (${statusValue})`)
            : localized(fallbackEn, fallbackZh);
        }
      }

      const message = messageOf(cause);
      if (!message) return language === "zh-CN" ? fallbackZh : fallbackEn;

      const known = KNOWN_ERRORS[message];
      if (known) return language === "zh-CN" ? known.zh : known.en;

      const requestStatus = message.match(/^(?:请求失败|Request failed)\s*\((\d{3})\)$/i);
      if (requestStatus) {
        return language === "zh-CN" ? `请求失败 (${requestStatus[1]})` : `Request failed (${requestStatus[1]})`;
      }

      const imageLimit = message.match(/^最多\s*(\d+)\s*张图片$/);
      if (imageLimit) {
        return language === "zh-CN" ? `最多 ${imageLimit[1]} 张图片` : `A maximum of ${imageLimit[1]} images is allowed.`;
      }

      const containsChinese = /[\u3400-\u9fff]/u.test(message);
      if (language === "en" && containsChinese) return fallbackEn;
      if (language === "zh-CN" && !containsChinese) return fallbackZh;
      return message;
    },
    [language, formatNumber]
  );

  const value = useMemo<I18nContextValue>(
    () => ({ language, locale, setLanguage, tr, formatNumber, count, errorMessage }),
    [language, locale, tr, formatNumber, count, errorMessage]
  );

  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside <LanguageProvider>");
  return context;
}
