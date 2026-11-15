import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { Adapter } from "./types.js";

const BLOCK = new Set(
  "address,article,aside,blockquote,br,dd,details,dialog,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,summary,table,tbody,td,tfoot,th,thead,tr,ul,option,button,label".split(","),
);
const SKIP = new Set(["script", "style", "noscript", "svg", "iframe", "template", "head"]);

/** Visible text of the page (or one element), one line per block, so cosmetic HTML changes don't trigger alerts. */
export function visibleText(html: string, selector?: string, ignore?: string): string {
  const $ = cheerio.load(html);
  let out = "";
  const walk = (node: AnyNode) => {
    if (node.type === "text") {
      out += (node as any).data;
      return;
    }
    if (node.type !== "tag" && node.type !== "root") return;
    const name = (node as any).name as string | undefined;
    if (name && SKIP.has(name)) return;
    const block = name ? BLOCK.has(name) : false;
    if (block) out += "\n";
    for (const c of (node as any).children ?? []) walk(c);
    if (block) out += "\n";
  };
  const roots = selector ? $(selector).toArray() : $("body").toArray();
  (roots.length ? roots : $.root().toArray()).forEach((r) => {
    walk(r as AnyNode);
    out += "\n";
  });
  let lines = out
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (ignore) {
    const re = new RegExp(ignore, "i");
    lines = lines.filter((l) => !re.test(l));
  }
  return lines.join("\n");
}

export const pageAdapter: Adapter = {
  id: "page",
  name: "Whole page / region watch",
  description: "Watches the text of any page (or one part of it) and shows a before/after diff when it changes.",
  configFields: [
    { key: "selector", label: "Only watch this element (CSS selector)", type: "text", placeholder: "main" },
    { key: "ignore", label: "Ignore lines matching (regex)", type: "text", placeholder: "\\d+ people viewing" },
    { key: "render", label: "Use headless browser (also takes screenshots)", type: "boolean" },
  ],
  async detect() {
    return true; // fallback for anything
  },
  async scan(url, config, ctx) {
    const res = await ctx.getHtml(url, {
      render: !!config.render,
      waitFor: config.selector || undefined,
      screenshot: config.render ? config.selector || "page" : undefined,
    });
    const text = visibleText(res.html, config.selector || undefined, config.ignore || undefined);
    if (config.selector && !text) throw new Error(`Selector "${config.selector}" matched nothing on the page.`);
    return { products: [], page: { text, screenshot: res.screenshot }, complete: true };
  },
};
