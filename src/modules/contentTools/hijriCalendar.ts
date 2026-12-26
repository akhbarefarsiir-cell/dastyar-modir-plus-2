/**
 * @file src/modules/contentTools/hijriCalendar.ts
 * @summary محاسبه‌گر سرخط تاریخ صبحگاهی (شمسی، هجری قمری و میلادی).
 * @description
 * با استفاده از `Intl.DateTimeFormat` داخلی Node.js (بدون نیاز به کتابخانه خارجی)
 * تاریخ روز را برای قالب‌های صبحگاهی کانال‌ها تولید می‌کند.
 */
export interface MorningDateBlock {
  jalaliDate: string;
  hijriDate: string;
  weekdayFa: string;
  gregorianDate: string;
  headerLine: string;
}

export function buildMorningDateBlock(date = new Date(), hijriOffsetDays = 0): MorningDateBlock {
  const adjusted = new Date(date.getTime() + hijriOffsetDays * 24 * 60 * 60 * 1000);

  const weekdayFa = new Intl.DateTimeFormat("fa-IR", { weekday: "long" }).format(date);
  const jalaliDate = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);

  let hijriDate = "";
  try {
    hijriDate = new Intl.DateTimeFormat("fa-IR-u-ca-islamic-umalqura", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(adjusted);
  } catch {
    hijriDate = new Intl.DateTimeFormat("fa-IR-u-ca-islamic", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(adjusted);
  }

  const gregorianDate = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);

  return {
    jalaliDate,
    hijriDate,
    weekdayFa,
    gregorianDate,
    headerLine: `🌅 ${weekdayFa} | ${jalaliDate} | ${hijriDate} | ${gregorianDate}`,
  };
}
