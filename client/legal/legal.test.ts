// @vitest-environment node
import { describe, expect, it } from "vitest";
import { operator } from "./operator";
import { languages, renderPages } from "./plugin";
import type { LegalTexts } from "./types";

const pages = renderPages();
const visible = (html: string) => html.replace(/<style>.*?<\/style>/s, "").replace(/<nav.*?<\/nav>/gs, "").replace(/<[^>]+>/g, " ");

/** Bo'limlar soni, tartibi va har birining tuzilishi: tarjimada qoida tushib qolmasin. */
function shape({ privacy, terms, deletion }: LegalTexts) {
  return [privacy, terms, deletion].map(({ sections }) => sections.map(([, ...blocks]) =>
    blocks.map((block) => (typeof block === "string" ? "matn" : Array.isArray(block) ? block.length : `${block.steps.length} qadam`))));
}

describe("legal pages", () => {
  it("exist for every language with the same rules", () => {
    expect(pages.size).toBe(21);
    expect(pages.has("/privacy.html") && pages.has("/kirill/terms.html") && pages.has("/tr/account-deletion.html")).toBe(true);
    for (const { name, texts } of languages) expect([name, shape(texts)]).toEqual([name, shape(languages[0]!.texts)]);
  });

  it("use one alphabet per page and leave nothing unfilled", () => {
    for (const [path, html] of pages) {
      const text = visible(html)
        .replace(/YUKBOR|Vercel|Render|Neon|Google|HTTPS|GPS|IP|cookie|yukboruz\.vercel\.app/g, "")
        .replace(/[«“]Hisob(im|ni o[‘ʻ]chirish)[»”]/g, "");
      const wrong = /^\/(kirill|kk|ru)\//.test(path) ? /[a-z]+/i : /[а-яёўқғҳ]+/i;
      expect([path, text.match(wrong)?.[0]]).toEqual([path, undefined]);
      expect([path, text.match(/\{\w+\}|undefined|[a-zʻ]'[a-z]/i)?.[0]]).toEqual([path, undefined]);
    }
    expect(visible(pages.get("/yangi/privacy.html")!)).not.toMatch(/ʻ|sh|ch/i);
  });

  it("are marked as a draft until the operator is named", () => {
    for (const html of pages.values()) expect(html.includes('class="draft"')).toBe(!operator.name);
  });
});
