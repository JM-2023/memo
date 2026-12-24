import type { PasscodeIssue } from "./passcodeRules";

type Translate = (en: string, zh: string) => string;

/** What each refused format says, on the setup screen and in Change passcode. */
export function passcodeIssueText(issue: PasscodeIssue, tr: Translate): string {
  switch (issue) {
    case "PASSCODE_SPACE":
      return tr("Passcodes can’t contain spaces.", "密码不能包含空格");
    case "PASSCODE_CHARACTER":
      return tr("Use English letters, digits and symbols only.", "只能使用英文字母、数字和符号");
    case "PASSCODE_TOO_SHORT":
      return tr("Use at least 10 characters.", "至少需要 10 位");
    case "PASSCODE_TOO_LONG":
      return tr("Use at most 64 characters.", "最多 64 位");
    case "PASSCODE_ALL_DIGITS":
      return tr("Digits alone are too easy to guess. Add letters or symbols.", "纯数字太容易被猜到，请加入字母或符号");
  }
}

/** The rule, said before anything is refused. */
export function passcodeRuleText(tr: Translate): string {
  return tr("10–64 letters, digits or symbols, not digits alone. Case-sensitive.", "10–64 位字母、数字或符号，不能只有数字，区分大小写");
}
