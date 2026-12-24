import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const styles = resolve(import.meta.dirname, "../src/styles");

export function sheet(name: string): string {
  return readFileSync(resolve(styles, name), "utf8");
}

/** The app's own rules: every file app.css puts in its `app` layer, in order. What reduced motion changes is sheet("still.css"). */
export function appCss(): string {
  return [...sheet("app.css").matchAll(/^@import "\.\/([\w-]+\.css)" layer\(app\);$/gm)].map((match) => sheet(match[1])).join("\n");
}
