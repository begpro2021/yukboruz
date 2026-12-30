import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { toCyrillic, toNew } from "./alifbo";
import { en } from "./en";
import { kk } from "./kk";
import { appUrl, operator, updated } from "./operator";
import { ru } from "./ru";
import { tr } from "./tr";
import type { Block, LegalTexts, Page } from "./types";
import { uz } from "./uz";

// Do'kon va ilova havola qiladigan uch sahifa, landing bilan bir xil til papkalarida: /privacy.html, /ru/privacy.html...
const files = { privacy: "privacy.html", terms: "terms.html", deletion: "account-deletion.html" } as const;

// O'girilmaydi: nomlar va veb-ilovadagi yozuvlar (u faqat lotin yozuvida).
const names = /(Hisobim|Hisobni oʻchirish|YUKBOR|Vercel|Render|Neon|Google|HTTPS|GPS|IP|cookie|\{\w+\})/;
function respell<T>(value: T, convert: (text: string) => string): T {
  if (typeof value === "string") return value.split(names).map((part, index) => (index % 2 ? part : convert(part))).join("") as T;
  if (Array.isArray(value)) return value.map((item: unknown) => respell(item, convert)) as T;
  return Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, respell(item, convert)])) as T;
}

export const languages: { folder: string; html: string; name: string; texts: LegalTexts }[] = [
  { folder: "", html: "uz", name: "Oʻzbekcha", texts: uz },
  { folder: "yangi/", html: "uz-Latn", name: "Özbekça", texts: respell(uz, toNew) },
  { folder: "kirill/", html: "uz-Cyrl", name: "Ўзбекча", texts: respell(uz, toCyrillic) },
  { folder: "kk/", html: "kk", name: "Қазақша", texts: kk },
  { folder: "ru/", html: "ru", name: "Русский", texts: ru },
  { folder: "en/", html: "en", name: "English", texts: en },
  { folder: "tr/", html: "tr", name: "Türkçe", texts: tr },
];

const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const link = (href: string, text: string) => `<a href="${escape(href)}">${escape(text)}</a>`;

function fill(text: string, { contact }: LegalTexts): string {
  const missing = `<mark>${escape(contact.missing)}</mark>`;
  const contacts = [
    escape(operator.address),
    operator.phone && link(`tel:${operator.phone}`, operator.phone),
    operator.email && link(`mailto:${operator.email}`, operator.email),
  ].filter(Boolean).join(", ");
  return escape(text)
    .replace("{app}", link(`${appUrl}/login`, new URL(appUrl).host))
    .replace("{operator}", escape(operator.name) || missing)
    .replace("{contacts}", contacts || missing)
    .replace("{date}", updated);
}

function block(content: Block, texts: LegalTexts): string {
  if (typeof content === "string") return `<p>${fill(content, texts)}</p>`;
  const [tag, items] = Array.isArray(content) ? ["ul", content] : ["ol", content.steps];
  return `<${tag}>${items.map((item) => `<li>${fill(item, texts)}</li>`).join("")}</${tag}>`;
}

const icon = `data:image/svg+xml,${encodeURIComponent(readFileSync(new URL("../src/favicon.svg", import.meta.url), "utf8"))}`;
const style = `
:root{color-scheme:light}*{box-sizing:border-box}
body{margin:0;color:#262724;background:#fff;font:17px/1.65 system-ui,"Segoe UI",Roboto,"Noto Sans",sans-serif}
header,main{max-width:760px;margin:0 auto;padding:0 20px}header{padding-top:22px}
a{color:#8a5200;text-underline-offset:3px}a:focus-visible{outline:3px solid #f5a623;outline-offset:3px;border-radius:3px}
.brand{display:inline-flex;align-items:center;gap:10px;color:#111214;font-size:21px;font-weight:800;text-decoration:none}.brand img{width:34px;height:34px}
nav{display:flex;flex-wrap:wrap;gap:2px 18px;margin-top:14px;font-size:15px}nav a{padding:8px 0}nav [aria-current]{color:#111214;font-weight:700;text-decoration:none}
.draft{margin:22px 0 0;padding:14px 16px;border-left:5px solid #f5a623;background:#fff4dc;font-weight:600}
h1{margin:34px 0 10px;font-size:clamp(28px,6vw,40px);line-height:1.15;overflow-wrap:break-word}h2{margin:34px 0 8px;font-size:21px;line-height:1.3}
p,ul,ol{margin:0 0 12px}ul,ol{padding-left:22px}li{margin-bottom:7px}time,.date{color:#62635d;font-size:15px}mark{background:#ffe2a6}
main{padding-bottom:70px}`;

function render(key: keyof typeof files, language: (typeof languages)[number]): string {
  const { texts, folder, html } = language;
  const page: Page = texts[key];
  const sections = [...page.sections, [texts.contact.title, texts.contact.text] as const]
    .map(([title, ...blocks]) => `<h2>${escape(title)}</h2>${blocks.map((content) => block(content, texts)).join("")}`)
    .join("\n");
  const pages = (Object.keys(files) as (keyof typeof files)[])
    .map((other) => `<a href="/${folder}${files[other]}"${other === key ? ' aria-current="page"' : ""}>${escape(texts[other].title)}</a>`).join("");
  const switches = languages
    .map((other) => `<a href="/${other.folder}${files[key]}" lang="${other.html}" hreflang="${other.html}"${other === language ? ' aria-current="true"' : ""}>${other.name}</a>`).join("");
  return `<!doctype html>
<html lang="${html}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(page.title)} | YUKBOR</title>
<meta name="description" content="${escape(page.lead)}">
${operator.name ? "" : '<meta name="robots" content="noindex">\n'}<link rel="icon" href="${icon}">
<style>${style}</style>
</head>
<body>
<header>
<a class="brand" href="/"><img src="${icon}" alt="">YUKBOR</a>
<nav aria-label="YUKBOR">${pages}</nav>
<nav aria-label="${escape(texts.languages)}">${switches}</nav>
</header>
<main>
${operator.name ? "" : `<p class="draft">${escape(texts.draft)}</p>\n`}<h1>${escape(page.title)}</h1>
<p class="date">${fill(texts.updated, texts)}</p>
<p>${escape(page.lead)}</p>
${sections}
</main>
</body>
</html>
`;
}

export function renderPages(): Map<string, string> {
  return new Map(languages.flatMap((language) =>
    (Object.keys(files) as (keyof typeof files)[]).map((key) => [`/${language.folder}${files[key]}`, render(key, language)] as const)));
}

/** Ishlab chiqishda sahifalarni o'zi beradi, yig'ishda dist papkasiga yozadi. */
export function legalPages(): Plugin {
  const pages = renderPages();
  return {
    name: "yukbor-legal",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const page = pages.get((request.url ?? "").split("?")[0]!);
        if (!page) return next();
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(page);
      });
    },
    generateBundle() {
      if (!operator.name) this.warn("Huquqiy sahifalar LOYIHA: client/legal/operator.ts da operator nomi va aloqa yozilmagan.");
      for (const [path, source] of pages) this.emitFile({ type: "asset", fileName: path.slice(1), source });
    },
  };
}
