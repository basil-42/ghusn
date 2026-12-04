import {
  parseReportPeriod,
  reportPeriodParams,
  shopDay,
  type CompareMode,
  type PeriodSpan,
  type ReportPeriod,
  type ReportUnit,
} from "@ghusn/core";
import { getGeneralSettings } from "./settings";

/** منتقي الفترة الموحّد (D-182): القراءة من الرابط ونصوص العرض. */

export type { ReportPeriod };

export const UNIT_LABELS: Record<ReportUnit, string> = {
  day: "اليوم",
  week: "الأسبوع",
  month: "الشهر",
  quarter: "الربع",
  year: "السنة",
  custom: "مخصص",
};

export const COMPARE_LABELS: Record<CompareMode, string> = {
  prev: "مقابل الفترة السابقة",
  yoy: "مقابل العام الماضي",
  none: "بدون مقارنة",
};

/** يقرأ الفترة من رابط التقرير بيوم بداية الأسبوع من الضبط. */
export async function readReportPeriod(
  params: Record<string, string | string[] | undefined>,
  defaults?: { unit?: ReportUnit; compare?: CompareMode },
): Promise<ReportPeriod> {
  const { weekStartsOn } = await getGeneralSettings();
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return parseReportPeriod(
    {
      p: one(params.p),
      d: one(params.d),
      from: one(params.from),
      to: one(params.to),
      cmp: one(params.cmp),
      month: one(params.month),
    },
    new Date(),
    weekStartsOn,
    defaults,
  );
}

/** رابط بنفس الفترة مع تعديل/إضافة معاملات أخرى. */
export function periodHref(path: string, p: ReportPeriod, extra: Record<string, string | undefined> = {}): string {
  const q = new URLSearchParams(reportPeriodParams(p));
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return `${path}?${q.toString()}`;
}

const LOCALE = "ar-u-nu-latn";
// الأيام مفاتيح YYYY-MM-DD: تُعرض بمنتصف نهارها UTC حتى لا يزحزحها فرق التوقيت
const at = (day: string) => new Date(`${day}T12:00:00Z`);
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, { timeZone: "UTC", ...o });
const dayFull = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const dayMonth = fmt({ day: "numeric", month: "long" });
const dayMonthYear = fmt({ day: "numeric", month: "long", year: "numeric" });
const monthYear = fmt({ month: "long", year: "numeric" });

/** «الخميس 18 ديسمبر 2026»، «ديسمبر 2026»، «الربع الرابع 2026»، «2026»، «1 – 18 ديسمبر». */
export function periodTitle(p: { unit: ReportUnit; fromDay: string; toDay: string }): string {
  const y = p.fromDay.slice(0, 4);
  switch (p.unit) {
    case "day":
      return dayFull.format(at(p.fromDay));
    case "month":
      return monthYear.format(at(p.fromDay));
    case "quarter":
      return `${QUARTERS[Math.floor((Number(p.fromDay.slice(5, 7)) - 1) / 3)]} ${y}`;
    case "year":
      return y;
    default:
      return rangeLabel(p.fromDay, p.toDay);
  }
}

const QUARTERS = ["الربع الأول", "الربع الثاني", "الربع الثالث", "الربع الرابع"];

/** «1 – 18 ديسمبر 2026»، «28 نوفمبر – 4 ديسمبر 2026»، «يوم واحد». */
export function rangeLabel(from: string, to: string): string {
  if (from === to) return dayMonthYear.format(at(from));
  if (from.slice(0, 7) === to.slice(0, 7)) {
    return `${Number(from.slice(8))} – ${dayMonthYear.format(at(to))}`;
  }
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dayMonth.format(at(from))} – ${dayMonthYear.format(at(to))}`;
  return `${dayMonthYear.format(at(from))} – ${dayMonthYear.format(at(to))}`;
}

/** الأيام المحسوبة فعلاً في فترة (الجارية حتى اليوم): من أول يوم إلى يوم «الآن». */
export function computedDays(s: PeriodSpan): { from: string; to: string } {
  if (!s.partial) return { from: s.fromDay, to: s.toDay };
  // آخر لحظة محسوبة تقع في يوم end (أو اليوم السابق إن كانت end بداية يوم بالضبط)
  const last = new Date(s.end.getTime() - 1);
  const day = shopDay(last);
  return { from: s.fromDay, to: day < s.fromDay ? s.fromDay : day };
}

/** وصف ما تُقارن به الفترة: «مقابل 1 – 18 نوفمبر 2026». */
export function compareLabel(p: ReportPeriod): string | null {
  if (!p.compare) return null;
  const c = computedDays(p.compare);
  if (p.unit === "day") return `مقابل ${dayFull.format(at(c.from))}`;
  return `مقابل ${rangeLabel(c.from, c.to)}`;
}

/** سطر الفترة للطباعة والوصف: العنوان، وإن كانت جارية «حتى اليوم». */
export function periodLine(p: ReportPeriod): string {
  const c = computedDays(p);
  if (p.unit === "day" || p.unit === "custom" || !p.partial) return periodTitle(p);
  return `${periodTitle(p)} · حتى ${dayMonth.format(at(c.to))}`;
}

/** نطاق الاستعلام للتقارير القائمة على الأيام (التحليلات، الخصومات): المحسوب فعلاً حتى اليوم. */
export function periodRange(p: ReportPeriod): { start: Date; end: Date; fromDay: string; toDay: string } {
  const days = computedDays(p);
  return { start: p.start, end: p.end, fromDay: days.from, toDay: days.to };
}

/**
 * فترة تقرير افتراضه «آخر N يوماً» (التحليلات والخصومات — كما كانت قبل D-182) بلا مقارنة.
 */
export async function readDayRangePeriod(
  params: Record<string, string | string[] | undefined>,
  lastDays = "30",
  compare: CompareMode = "none",
) {
  const has = params.p || params.month || (params.from && params.to);
  const period = await readReportPeriod(has ? params : { ...params, p: lastDays }, { compare });
  return { period, range: periodRange(period) };
}
