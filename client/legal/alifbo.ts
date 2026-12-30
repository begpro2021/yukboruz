// Hozirgi lotin yozuvidagi o'zbekcha matnni yangi alifboga va kirillga o'giradi.
// Qoida landing saytdagi src/i18n/alifbo.js va mobil ilovadagi lib/l10n/alifbo.dart bilan bir xil.

// 2026-yil 21-oktabrdagi OʻRQ-1184 qonuni: oʻ → ö, gʻ → ğ, sh → ş, ch → ç; ng va tutuq belgisi o'zgarmaydi.
const newLetter: Record<string, string> = { o: "ö", O: "Ö", g: "ğ", G: "Ğ", s: "ş", S: "Ş", c: "ç", C: "Ç" };
export const toNew = (text: string) => text.replace(/[oOgG]ʻ|[sScC][hH]/g, (pair) => newLetter[pair[0]!]!);

// Ruschadan kirgan so'zlarda ь lotin yozuvidan bilinmaydi. Qo'shimcha qo'shilsa ь tushadi: профиль, профилга.
const words: Record<string, string> = { profil: "профиль", parol: "пароль", rol: "роль" };
const loan = new RegExp(`\\b(?:${Object.keys(words).join("|")})\\b`, "gi");

const cyrillic: Record<string, string> = {
  "oʻ": "ў", "gʻ": "ғ", sh: "ш", ch: "ч", yo: "ё", yu: "ю", ya: "я", ye: "е", "ʼ": "ъ",
  a: "а", b: "б", c: "к", d: "д", e: "е", f: "ф", g: "г", h: "ҳ", i: "и", j: "ж", k: "к", l: "л", m: "м",
  n: "н", o: "о", p: "п", q: "қ", r: "р", s: "с", t: "т", u: "у", v: "в", w: "в", x: "х", y: "й", z: "з",
};
const token = /[oOgG]ʻ|[sScC][hH]|[yY](?:[uUaAeE]|[oO](?!ʻ))|[ʼa-zA-Z]/g;
const isUpper = (letter: string) => letter !== letter.toLowerCase();

export function toCyrillic(text: string): string {
  const source = text.replace(loan, (match) => {
    const word = words[match.toLowerCase()]!;
    return isUpper(match[0]!) ? word[0]!.toUpperCase() + word.slice(1) : word;
  });
  return source.replace(token, (match, at: number) => {
    const letter = match.toLowerCase();
    const before = at ? source[at - 1]!.toLowerCase() : "";
    // "e" so'z boshida va unlidan keyin "э": egasi → эгаси; boshqa joyda "е".
    const result = letter === "e" && (!/[a-zʻʼ]/.test(before) || /[aeiouʻ]/.test(before)) ? "э" : cyrillic[letter]!;
    return isUpper(match[0]!) ? result.toUpperCase() : result;
  });
}
