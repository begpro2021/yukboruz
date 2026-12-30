const months = ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"];

// Chrome'da o'zbekcha son va oy nomlari yo'q: Intl "6,200,000" va "M12 30" deb chiqaradi, shuning uchun o'zimiz yozamiz.
export function formatUzs(amount: number): string {
  return `${String(amount).replace(/\B(?=(\d{3})+$)/g, "\u00a0")} so'm`;
}

export function relativeDate(value: string | null): string {
  if (!value) return "Sana ko'rsatilmagan";
  const date = new Date(value);
  const time = [date.getHours(), date.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
  return `${date.getDate()}-${months[date.getMonth()]}, ${time}`;
}
