import { dec, type Decimal, type DecimalInput } from "./decimal";
import { DEFAULT_WEEK_START, weekStartDay, type WeekStart } from "./dashboard";
import { shopDay, shopDayStart } from "./exchange-rate";
import { addDays } from "./occasion";

/**
 * منتقي الفترة الموحّد للتقارير (D-182): يوم، أسبوع، شهر، ربع، سنة، أو من تاريخ إلى تاريخ — مع مقارنة
 * بالفترة السابقة أو بنفس الفترة من العام الماضي. الأيام بتوقيت المحل، والنهاية مفتوحة [start, end).
 */

export const REPORT_UNITS = ["day", "week", "month", "quarter", "year", "custom"] as const;
export type ReportUnit = (typeof REPORT_UNITS)[number];

export const COMPARE_MODES = ["prev", "yoy", "none"] as const;
export type CompareMode = (typeof COMPARE_MODES)[number];

/** أطول فترة مخصصة (سنتان) — حماية من استعلام ضخم. */
export const MAX_CUSTOM_DAYS = 731;

export interface ReportPeriodParams {
  p?: string;
  d?: string;
  from?: string;
  to?: string;
  cmp?: string;
  /** روابط قديمة: ?month=YYYY-MM */
  month?: string;
}

export interface PeriodSpan {
  /** أول يوم وآخر يوم (شاملاً) في الفترة كاملة */
  fromDay: string;
  toDay: string;
  start: Date;
  /** نهاية المحسوب: «الآن» إن كانت الفترة جارية */
  end: Date;
  /** نهاية الفترة كاملة */
  periodEnd: Date;
  /** الفترة لم تنتهِ بعد (end < periodEnd) */
  partial: boolean;
}

export interface ReportPeriod extends PeriodSpan {
  unit: ReportUnit;
  /** يوم داخل الفترة يُستخدم للتنقّل (السابق/التالي) — أول يوم في الفترة */
  anchor: string;
  compareMode: CompareMode;
  compare: PeriodSpan | null;
  /** أول يوم في الفترة السابقة والتالية للتنقّل، والتالية null إن كانت في المستقبل */
  prevAnchor: string | null;
  nextAnchor: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v: string | undefined): v is string => !!v && DAY.test(v) && validDay(v);

function validDay(day: string): boolean {
  const d = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === day;
}

/** اليوم + n أشهر، مع تثبيت اليوم على آخر الشهر إن لزم (31 يناير + شهر = 28/29 فبراير). */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/** أيام بين يومين (b − a). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** أول يوم في الفترة التي تحوي اليوم المعطى، وأول يوم بعدها. */
export function unitBounds(unit: Exclude<ReportUnit, "custom">, day: string, weekStartsOn: WeekStart) {
  switch (unit) {
    case "day":
      return { first: day, next: addDays(day, 1) };
    case "week": {
      const first = weekStartDay(day, weekStartsOn);
      return { first, next: addDays(first, 7) };
    }
    case "month": {
      const first = `${day.slice(0, 7)}-01`;
      return { first, next: addMonths(first, 1) };
    }
    case "quarter": {
      const m = Number(day.slice(5, 7));
      const first = `${day.slice(0, 4)}-${String(m - ((m - 1) % 3)).padStart(2, "0")}-01`;
      return { first, next: addMonths(first, 3) };
    }
    case "year": {
      const first = `${day.slice(0, 4)}-01-01`;
      return { first, next: addMonths(first, 12) };
    }
  }
}

/** فترة من يوم إلى اليوم التالي لآخرها، مقصوصة عند «الآن». */
function span(fromDay: string, nextDay: string, now: Date): PeriodSpan {
  const start = shopDayStart(fromDay);
  const periodEnd = shopDayStart(nextDay);
  const end = new Date(Math.min(periodEnd.getTime(), Math.max(start.getTime(), now.getTime())));
  return { fromDay, toDay: addDays(nextDay, -1), start, end, periodEnd, partial: end < periodEnd };
}

/**
 * فترة المقارنة: نفس طول الجارية حتى «الآن» (1–18 مقابل 1–18) دون تجاوز نهايتها، والمكتملة كاملة.
 * «prev» لليوم = نفس اليوم من الأسبوع الماضي (الخميس بالخميس)، وللمخصصة = نفس الطول قبلها مباشرة.
 * «yoy» = نفس التواريخ من العام الماضي، واليوم والأسبوع قبل 52 أسبوعاً (نفس يوم الأسبوع).
 */
function compareSpan(unit: ReportUnit, mode: CompareMode, cur: PeriodSpan, now: Date): PeriodSpan | null {
  if (mode === "none") return null;
  const nextDay = addDays(cur.toDay, 1);
  let from: string;
  let next: string;
  if (mode === "yoy") {
    if (unit === "day" || unit === "week") {
      from = addDays(cur.fromDay, -364);
      next = addDays(nextDay, -364);
    } else {
      from = addMonths(cur.fromDay, -12);
      next = addMonths(nextDay, -12);
    }
  } else if (unit === "day") {
    from = addDays(cur.fromDay, -7);
    next = addDays(nextDay, -7);
  } else if (unit === "custom") {
    const len = dayDiff(cur.fromDay, nextDay);
    from = addDays(cur.fromDay, -len);
    next = cur.fromDay;
  } else {
    const months = unit === "month" ? 1 : unit === "quarter" ? 3 : unit === "year" ? 12 : 0;
    from = months ? addMonths(cur.fromDay, -months) : addDays(cur.fromDay, -7);
    next = cur.fromDay;
  }
  const full = span(from, next, now);
  if (!cur.partial) return full;
  const elapsed = cur.end.getTime() - cur.start.getTime();
  const end = new Date(Math.min(full.start.getTime() + elapsed, full.periodEnd.getTime()));
  return { ...full, end, partial: end < full.periodEnd };
}

/**
 * يقرأ الفترة من رابط التقرير. الافتراضي: الشهر الجاري مقابل نفس الأيام من الشهر السابق.
 * يقبل الروابط القديمة: month=YYYY-MM، وp=7/30/90 (آخر N يوماً حتى اليوم).
 */
export function parseReportPeriod(
  params: ReportPeriodParams,
  now: Date,
  weekStartsOn: WeekStart = DEFAULT_WEEK_START,
  defaults: { unit?: ReportUnit; compare?: CompareMode } = {},
): ReportPeriod {
  const today = shopDay(now);
  const compareMode: CompareMode = (COMPARE_MODES as readonly string[]).includes(params.cmp ?? "")
    ? (params.cmp as CompareMode)
    : (defaults.compare ?? "prev");

  let unit: ReportUnit = (REPORT_UNITS as readonly string[]).includes(params.p ?? "")
    ? (params.p as ReportUnit)
    : (defaults.unit ?? "month");
  let anchor = isDay(params.d) ? params.d : today;
  if (params.month && /^\d{4}-\d{2}$/.test(params.month) && isDay(`${params.month}-01`)) {
    unit = "month";
    anchor = `${params.month}-01`;
  }

  // آخر N يوماً (روابط التحليلات القديمة)
  const lastN = params.p && /^\d{1,3}$/.test(params.p) ? Number(params.p) : 0;
  let from = params.from;
  let to = params.to;
  if (lastN > 0 && !(isDay(from) && isDay(to))) {
    unit = "custom";
    to = today;
    from = addDays(today, -(lastN - 1));
  }

  if (unit === "custom") {
    if (isDay(from) && isDay(to)) {
      let [a, b] = from <= to ? [from, to] : [to, from];
      if (b > today) b = today;
      if (a > b) a = b;
      if (dayDiff(a, b) + 1 > MAX_CUSTOM_DAYS) a = addDays(b, -(MAX_CUSTOM_DAYS - 1));
      const cur = span(a, addDays(b, 1), now);
      return {
        unit,
        anchor: a,
        ...cur,
        compareMode,
        compare: compareSpan(unit, compareMode, cur, now),
        prevAnchor: null,
        nextAnchor: null,
      };
    }
    // مخصصة بلا تواريخ صحيحة ← الشهر الجاري
    unit = "month";
  }

  if (anchor > today) anchor = today;
  const { first, next } = unitBounds(unit, anchor, weekStartsOn);
  const cur = span(first, next, now);
  const prevFirst = unitBounds(unit, addDays(first, -1), weekStartsOn).first;
  return {
    unit,
    anchor: first,
    ...cur,
    compareMode,
    compare: compareSpan(unit, compareMode, cur, now),
    prevAnchor: prevFirst,
    nextAnchor: next <= today ? next : null,
  };
}

/** معاملات الرابط القياسية للفترة (للتنقّل بين التقارير والتصدير). */
export function reportPeriodParams(p: ReportPeriod): Record<string, string> {
  const q: Record<string, string> = { p: p.unit };
  if (p.unit === "custom") {
    q.from = p.fromDay;
    q.to = p.toDay;
  } else {
    q.d = p.anchor;
  }
  if (p.compareMode !== "prev") q.cmp = p.compareMode;
  return q;
}

/** أيام الفترة المحسوبة فعلاً (الجارية حتى اليوم) — لمعدّل البيع اليومي. */
export function periodDays(p: PeriodSpan): number {
  return Math.max(1, Math.ceil((p.end.getTime() - p.start.getTime()) / 86_400_000));
}

// ---------- المقارنة ----------

export type ChangeTone = "good" | "bad" | "flat";

/**
 * التغيّر بين فترتين ولونه: الزيادة جيدة في المبيعات والربح، وسيئة في المصاريف والمرتجعات (lowerIsBetter).
 * null إن لم تكن للمقارنة قيمة موجبة (لا نسبة من صفر).
 */
export function compareChange(
  current: DecimalInput,
  previous: DecimalInput | null | undefined,
  lowerIsBetter = false,
): { ratio: Decimal; tone: ChangeTone } | null {
  if (previous === null || previous === undefined) return null;
  const prev = dec(previous);
  if (prev.lte(0)) return null;
  const ratio = dec(current).minus(prev).div(prev);
  // أقل من نصف بالمئة = ثابت
  if (ratio.abs().lt("0.005")) return { ratio, tone: "flat" };
  const up = ratio.gt(0);
  return { ratio, tone: up !== lowerIsBetter ? "good" : "bad" };
}

// ---------- تحليل ABC ----------

export type AbcClass = "A" | "B" | "C";

/** حدود ABC: A حتى 80% من الإجمالي التراكمي، B حتى 95%، والباقي C. */
export const ABC_LIMITS = { a: "0.8", b: "0.95" } as const;

export interface AbcRow<T> {
  item: T;
  value: Decimal;
  share: Decimal;
  /** النسبة التراكمية بعد هذا البند */
  cumulative: Decimal;
  cls: AbcClass;
}

/**
 * يرتّب البنود تنازلياً حسب القيمة (مجمل الربح) ويصنّفها: البند يأخذ صنف الشريحة التي **يبدأ** فيها —
 * فالبند الذي يعبر حد 80% يبقى A. القيمة الصفرية أو السالبة دائماً C، ولا تدخل في الإجمالي.
 */
export function abcAnalysis<T>(
  items: readonly T[],
  valueOf: (item: T) => DecimalInput,
  limits: { a: DecimalInput; b: DecimalInput } = ABC_LIMITS,
): AbcRow<T>[] {
  const rows = items.map((item) => ({ item, value: dec(valueOf(item)) })).sort((x, y) => y.value.cmp(x.value));
  const total = rows.reduce((a, r) => (r.value.gt(0) ? a.plus(r.value) : a), dec(0));
  let before = dec(0);
  return rows.map((r) => {
    if (!r.value.gt(0) || total.lte(0)) {
      return { ...r, share: dec(0), cumulative: total.gt(0) ? before.div(total) : dec(0), cls: "C" as const };
    }
    const startShare = before.div(total);
    before = before.plus(r.value);
    const cls: AbcClass = startShare.lt(limits.a) ? "A" : startShare.lt(limits.b) ? "B" : "C";
    return { ...r, share: r.value.div(total), cumulative: before.div(total), cls };
  });
}

/** أيام يكفيها الرصيد بمعدل البيع في الفترة، أو null إن لم يُبع شيء. */
export function daysOfCover(stockQty: DecimalInput, soldQty: DecimalInput, days: number): Decimal | null {
  const sold = dec(soldQty);
  if (sold.lte(0) || days <= 0) return null;
  const stock = dec(stockQty);
  return stock.gt(0) ? stock.div(sold.div(days)) : dec(0);
}
