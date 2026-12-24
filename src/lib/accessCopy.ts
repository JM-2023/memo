// What an access key may do, in words: the key list, the form's own summary
// and the setup page all say it the same way.

import type { AccessPolicy, PolicyProblem } from "./accessPolicy";
import { formatDayLabel, dateKeyOf } from "./dates";

type Tr = (en: string, zh: string) => string;

const names = (tags: readonly string[]) => tags.map((tag) => `#${tag}`);

export function describeReading(policy: AccessPolicy, tr: Tr, locale: string): string {
  const since = policy.since === null ? "" : tr(` written since ${formatDayLabel(dateKeyOf(policy.since), locale)}`, `（${formatDayLabel(dateKeyOf(policy.since), locale)}起写的）`);
  const except = policy.exclude.length === 0 ? "" : tr(`, never ${names(policy.exclude).join(", ")}`, `，${names(policy.exclude).join("、")} 除外`);
  switch (policy.read) {
    case "none":
      return tr("Can’t read anything", "不能读取任何笔记");
    case "own":
      return tr("Reads only what it wrote", "只能读自己写的笔记");
    case "tags":
      return tr(`Reads ${names(policy.tags).join(", ")}${since}${except}`, `可读 ${names(policy.tags).join("、")}${since}${except}`);
    case "all":
      return tr(`Reads all memos${since}${except}`, `可读全部笔记${since}${except}`);
  }
}

/** One phrase per permission, the reading rule first. */
export function describePolicy(policy: AccessPolicy, tr: Tr, locale: string): string[] {
  const phrases = [describeReading(policy, tr, locale)];
  if (policy.images) phrases.push(tr("sees images", "可看图片"));
  if (policy.create) {
    phrases.push(policy.stampTag === null ? tr("adds memos", "可新建笔记") : tr(`adds memos tagged #${policy.stampTag}`, `可新建笔记（自动加 #${policy.stampTag}）`));
  }
  if (policy.edit !== "none") phrases.push(policy.edit === "own" ? tr("edits what it wrote", "可改自己写的") : tr("edits what it reads", "可改读得到的"));
  if (policy.trash !== "none") {
    phrases.push(policy.trash === "own" ? tr("trashes what it wrote", "可删自己写的（进回收站）") : tr("trashes what it reads", "可删读得到的（进回收站）"));
  }
  if (policy.dailyWrites !== null) phrases.push(tr(`up to ${policy.dailyWrites} writes a day`, `每天最多写 ${policy.dailyWrites} 次`));
  return phrases;
}

export function policyProblemText(problem: PolicyProblem, tr: Tr): string {
  switch (problem) {
    case "tags-missing":
      return tr("Choose at least one tag it may read", "请至少选择一个可读的标签");
    case "tag-invalid":
      return tr("A tag name isn’t valid", "有标签名称不符合规则");
    case "nothing-allowed":
      return tr("It can’t do anything yet", "还没有给它任何权限");
    case "daily-invalid":
      return tr("The daily limit must be a whole number from 1", "每日上限需为大于 0 的整数");
    case "expired":
      return tr("The end date has passed", "到期时间已过");
    case "stamp-hidden":
      return tr("Its own tag is one it may never see", "自动加的标签在它不能看的标签里");
  }
}
