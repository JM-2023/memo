import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

/** IHDR: width, height, then colour type (2 = RGB, 6 = RGBA). */
function pngHeader(path: string) {
  const png = readFileSync(resolve(root, "public", path.slice(1)));
  expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), colour: png[25] };
}

describe("home screen icon", () => {
  it("links an opaque 180x180 PNG under the static /assets/ route", () => {
    const html = readFileSync(resolve(root, "index.html"), "utf8");
    const href = html.match(/<link rel="apple-touch-icon" href="([^"]+)"/)?.[1];
    expect(href).toBe("/assets/icons/apple-touch-icon.png");

    const png = readFileSync(resolve(root, "public", href!.slice(1)));
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    // IHDR: width, height, then colour type. iOS fills transparent pixels
    // with black, so the icon carries no alpha channel (type 2 = RGB).
    expect(png.readUInt32BE(16)).toBe(180);
    expect(png.readUInt32BE(20)).toBe(180);
    expect(png[25]).toBe(2);
  });
});

describe("web app manifest", () => {
  const html = readFileSync(resolve(root, "index.html"), "utf8");
  const manifest = JSON.parse(readFileSync(resolve(root, "public/manifest.webmanifest"), "utf8"));

  it("makes the whole origin one installable app on the light ground", () => {
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials" />');
    expect(manifest).toMatchObject({ id: "/", name: "MEMO", short_name: "MEMO", start_url: "/", scope: "/", display: "standalone" });
    const ground = html.match(/name="theme-color" content="([^"]+)" media="\(prefers-color-scheme: light\)"/)?.[1];
    expect([manifest.theme_color, manifest.background_color]).toEqual([ground, ground]);
  });

  it("names icons that exist at the size they claim, the maskable one without a transparent edge", () => {
    const icons = manifest.icons as { src: string; sizes: string; purpose: string }[];
    expect(icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`)).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
    for (const { src, sizes, purpose } of icons) {
      const { width, height, colour } = pngHeader(src);
      expect(`${width}x${height}`).toBe(sizes);
      if (purpose === "maskable") expect(colour).toBe(2);
    }
  });

  it("does not invite search engines in", () => {
    expect(html).toContain('<meta name="robots" content="noindex, nofollow, noarchive, noimageindex" />');
    expect(readFileSync(resolve(root, "public/_headers"), "utf8")).toContain("X-Robots-Tag: noindex, nofollow, noarchive, noimageindex");
    expect(readFileSync(resolve(root, "public/robots.txt"), "utf8")).toContain("Disallow: /");
  });
});
