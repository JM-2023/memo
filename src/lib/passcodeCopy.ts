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
      return tr("Use at least 4 characters.", "至少需要 4 位");
    case "PASSCODE_TOO_LONG":
      return tr("Use at most 64 characters.", "最多 64 位");
  }
}

/** The rule, said before anything is refused. */
export function passcodeRuleText(tr: Translate): string {
  return tr("4–64 letters, digits or symbols. Case-sensitive.", "4–64 位，可用字母、数字和符号，区分大小写");
}
