// Draws the installed app's icons from public/favicon.svg, the one source of
// the mark, into public/assets/icons/. Run it by hand after changing the
// mark and commit the PNGs: the build does not need a browser.
//
//   npm install --no-save playwright && npx playwright install chromium
//   npm run icons
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

// require(), unlike import, also finds a globally installed Playwright (NODE_PATH).
const { chromium } = createRequire(import.meta.url)("playwright");

const root = resolve(import.meta.dirname, "..");
const mark = readFileSync(resolve(root, "public/favicon.svg"), "utf8");

// The favicon is a rounded tile with a margin. The system cuts an installed
// icon to its own shape, so there the tile's colour runs to the edges and the
// drawing grows with it. It stays inside the middle 80%, which is all a
// maskable icon is sure to show.
const fullBleed = mark
  .replace('<rect x="4" y="4" width="56" height="56" rx="14"', '<rect width="64" height="64"')
  .replace('<g transform="', '<g transform="translate(32 32) scale(1.143) translate(-32 -32) ');
if (!fullBleed.includes('<rect width="64" height="64"') || !fullBleed.includes("scale(1.143)")) {
  throw new Error("public/favicon.svg no longer has the tile and the drawing this script widens.");
}

const ICONS = [
  { file: "icon-192.png", size: 192, svg: mark, transparent: true },
  { file: "icon-512.png", size: 512, svg: mark, transparent: true },
  { file: "icon-maskable-512.png", size: 512, svg: fullBleed },
  // iOS paints transparent pixels black, so this one has none.
  { file: "apple-touch-icon.png", size: 180, svg: fullBleed }
];

const browser = await chromium.launch();
try {
  for (const { file, size, svg, transparent = false } of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    writeFileSync(resolve(root, "public/assets/icons", file), await page.screenshot({ omitBackground: transparent }));
    await page.close();
    console.log(`public/assets/icons/${file} (${size}×${size})`);
  }
} finally {
  await browser.close();
}
