import { HttpError } from "../middleware/errors.js";

// Hisob telefon raqami bilan ochiladi va topiladi, shuning uchun bitta raqam doim bir xil ko'rinishda saqlanadi:
// "90 123 45 67", "8 90 123 45 67", "8 998 90 123 45 67", "998901234567" va "+998 90 123-45-67" hammasi +998901234567.
export function normalizePhone(phone: string): string {
  const typed = phone.trim().replace(/[\s().-]/g, "").replace(/^00/, "+");
  const international = typed.startsWith("+");
  const [, short, long] = /^(?:[08]?(\d{9})|\+?[08]?998(\d{9}))$/.exec(typed) ?? [];
  const local = short ?? long;
  const digits = local ? `998${local}` : typed.replace(/^\+/, "");
  const valid = /^[1-9]\d{9,14}$/.test(digits)
    && (international || digits.length >= 11)
    && (!digits.startsWith("998") || digits.length === 12);
  if (!valid) throw new HttpError(400, "Telefon raqami noto'g'ri formatda.");
  return `+${digits}`;
}
