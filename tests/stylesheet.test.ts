import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { sheet } from "./appCss";

const index = sheet("app.css");
const code = (name: string) => sheet(name).replace(/\/\*[\s\S]*?\*\//g, "");

describe("the stylesheet's layers", () => {
  it("puts every sheet in a layer: a rule outside them would win over all of them", () => {
    const layered = [...index.matchAll(/^@import "\.\/([\w-]+\.css)" layer\((app|still)\)/gm)].map((match) => match[1]);
    // The share card is on its own in the exported picture; the dialog's preview layers it.
    expect(sheet("shareDialog.css")).toContain('@import "./shareCard.css" layer(app);');
    const rest = ["app.css", "shareCard.css", "shareDialog.css"];
    expect([...layered, ...rest].sort()).toEqual(readdirSync(resolve(import.meta.dirname, "../src/styles")).sort());
  });

  it("loads what reduced motion changes last, and only then", () => {
    expect(index).toMatch(/^@layer app, still;$/m);
    expect(index.trimEnd().endsWith('@import "./still.css" layer(still) (prefers-reduced-motion: reduce);')).toBe(true);
    for (const name of readdirSync(resolve(import.meta.dirname, "../src/styles"))) {
      if (name !== "app.css") expect(code(name), name).not.toMatch(/prefers-reduced-motion: reduce\)/);
    }
  });

  it("needs !important only where something other than a rule has to be outranked", () => {
    const counts = Object.fromEntries(
      readdirSync(resolve(import.meta.dirname, "../src/styles"))
        .map((name) => [name, code(name).split("!important").length - 1] as const)
        .filter(([, count]) => count > 0)
    );
    expect(counts).toEqual({ "tokens.css": 1, "feed.css": 3, "still.css": 1 });
  });
});
