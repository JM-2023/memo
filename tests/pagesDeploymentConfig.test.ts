import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

function read(path: string): string {
  return readFileSync(resolve(root, path), "utf8");
}

function tomlArrayBlock(source: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp(`\\[\\[${escaped}\\]\\]\\s*([\\s\\S]*?)(?=\\n\\[|$)`));
  if (!match) throw new Error(`Missing [[${name}]] block`);
  return match[1];
}

describe("deployment configuration", () => {
  it.each([
    ["wrangler.example.toml", "your-worker.your-subdomain.workers.dev"],
    ["wrangler.pages.example.toml", "your-pages-project.pages.dev"]
  ])("keeps deployment identifiers out of %s", (file, secondHost) => {
    const config = read(file);
    const database = tomlArrayBlock(config, "d1_databases");

    expect(database).toContain('binding = "DB"');
    expect(database).toContain('database_name = "your-d1-database"');
    expect(database).toContain('database_id = "00000000-0000-0000-0000-000000000000"');
    expect(config).toContain('CANONICAL_HOST = "notes.example"');
    expect(config).toContain(`PRODUCTION_PAGES_HOST = "${secondHost}"`);
    expect(config).toContain('compatibility_flags = ["nodejs_compat"]');
    expect(config).not.toContain("[[env.preview.d1_databases]]");
  });

  it("keeps the filled-in configs and the compiled Worker out of Git", () => {
    const ignore = read(".gitignore");
    for (const line of ["wrangler.toml", "wrangler.pages.toml", "dist-worker/"]) expect(ignore.split("\n")).toContain(line);

    const scripts = JSON.parse(read("package.json")).scripts;
    expect(scripts["db:migrate:preview"]).toBeUndefined();
  });

  it("deploys to Workers, and to Pages on request", () => {
    const scripts = JSON.parse(read("package.json")).scripts;
    // Without this flag Wrangler offers to turn a Pages project into something
    // else when it meets a Pages config; with it, it says which command to use.
    expect(scripts.deploy).toBe("npm run build && wrangler deploy --autoconfig=false");
    expect(scripts["deploy:pages"]).toBe("npm run build && wrangler pages deploy dist");
    expect(read("wrangler.example.toml")).not.toContain("pages_build_output_dir");
    expect(read("wrangler.pages.example.toml")).toContain('pages_build_output_dir = "dist"');
  });

  it("has one public address on Workers", () => {
    const config = read("wrangler.example.toml");
    expect(config).toContain('routes = [{ pattern = "notes.example", custom_domain = true }]');
    expect(config).toMatch(/^workers_dev = false$/m);
    expect(config).toMatch(/^preview_urls = false$/m);
  });

  it("skips the Worker for the same files on both platforms", () => {
    const routes = JSON.parse(read("public/_routes.json"));
    const patterns = JSON.parse(read("wrangler.example.toml").match(/^run_worker_first = (\[.*\])$/m)![1]);

    expect(routes.include).toEqual(["/*"]);
    expect(patterns).toEqual(["/*", ...routes.exclude.map((path: string) => `!${path}`)]);
    expect(read("public/.assetsignore")).toBe("/_routes.json\n");
  });

  it("keeps assets static while giving asset misses a nested 404", () => {
    const routes = JSON.parse(read("public/_routes.json"));
    const headers = read("public/_headers");

    expect(routes.exclude).toContain("/assets/*");
    expect(existsSync(resolve(root, "public/assets/404.html"))).toBe(true);
    expect(existsSync(resolve(root, "public/404.html"))).toBe(false);
    expect(headers).not.toMatch(/^\s*cache-control\s*:/im);
  });
});
