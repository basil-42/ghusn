import { shopDay } from "@ghusn/core";
import { recordAudit } from "@/lib/audit";
import { roleCan } from "@/lib/auth/permissions";
import { routeSession } from "@/lib/auth/session";
import {
  INSIGHT_TABS,
  abcSheets,
  customersSheets,
  stockReportSheets,
  cashFlowSheets,
  discountSheets,
  expenseSheets,
  insightSheets,
  profitLossSheets,
  parseDayRange,
  salesSheets,
  shipmentSheets,
  stockSheets,
  timesSheets,
  trendSheets,
  type InsightTab,
} from "@/lib/exports";
import { periodLine, readDayRangePeriod, readReportPeriod } from "@/lib/report-period";
import { SHIPMENT_PERIODS, TIME_WEEKS, type ShipmentPeriod } from "@/lib/purchasing-report";
import { buildWorkbook, xlsxResponse, type Sheet } from "@/lib/xlsx";

type Permissions = Parameters<typeof roleCan>[1];

// كل تصدير بصلاحية شاشته، وما فيه تكلفة يحتاج صلاحية التكلفة أيضاً (D-117)
const KINDS: Record<string, { label: string; permission: Permissions }> = {
  report: { label: "الأرباح والخسائر", permission: { report: ["read"] } },
  sales: { label: "المبيعات", permission: { sale: ["read"], cost: ["read"] } },
  expenses: { label: "المصاريف", permission: { expense: ["read"] } },
  stock: { label: "المخزون وقيمته", permission: { stock: ["read"], cost: ["read"] } },
  insights: { label: "التحليلات", permission: { report: ["read"], cost: ["read"] } },
  trend: { label: "الاتجاه", permission: { report: ["read"] } },
  cash: { label: "التدفق النقدي", permission: { report: ["read"], wallet: ["update"] } },
  shipments: { label: "ربحية الشحنات", permission: { report: ["read"], cost: ["read"] } },
  times: { label: "أوقات البيع", permission: { report: ["read"] } },
  discounts: { label: "الخصومات والمرتجعات", permission: { report: ["read"] } },
  abc: { label: "تحليل ABC", permission: { report: ["read"], cost: ["read"] } },
  "stock-report": { label: "تقرير المخزون", permission: { report: ["read"], cost: ["read"] } },
  customers: { label: "تقرير العملاء", permission: { report: ["read"], customer: ["value"] } },
};

/** تنزيل ملف Excel — يُسجَّل في سجل التدقيق (من صدّر ماذا ومتى). */
export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const def = KINDS[kind];
  const session = await routeSession();
  if (!def || !session || !roleCan(session.user.role, def.permission))
    return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  let sheets: Sheet<never>[];
  let suffix: string;
  try {
    if (kind === "report") {
      const period = await readReportPeriod(Object.fromEntries(url.searchParams));
      sheets = await profitLossSheets(period, periodLine(period));
      suffix = `${period.fromDay}_${period.toDay}`;
    } else if (kind === "cash") {
      const period = await readReportPeriod(Object.fromEntries(url.searchParams), { compare: "none" });
      sheets = await cashFlowSheets(period, periodLine(period));
      suffix = `${period.fromDay}_${period.toDay}`;
    } else if (kind === "shipments") {
      const p = url.searchParams.get("p") ?? "12";
      if (!(SHIPMENT_PERIODS as readonly string[]).includes(p)) return new Response("Bad period", { status: 400 });
      sheets = await shipmentSheets(p as ShipmentPeriod);
      suffix = `${p}-${shopDay(new Date())}`;
    } else if (kind === "times") {
      const w = url.searchParams.get("w") ?? "4";
      if (!(TIME_WEEKS as readonly string[]).includes(w)) return new Response("Bad weeks", { status: 400 });
      sheets = await timesSheets(Number(w));
      suffix = `${w}w-${shopDay(new Date())}`;
    } else if (kind === "discounts") {
      const { range } = await readDayRangePeriod(Object.fromEntries(url.searchParams));
      sheets = await discountSheets(range);
      suffix = `${range.fromDay}_${range.toDay}`;
    } else if (kind === "stock-report") {
      sheets = await stockReportSheets();
      suffix = shopDay(new Date());
    } else if (kind === "customers") {
      const period = await readReportPeriod(Object.fromEntries(url.searchParams));
      sheets = await customersSheets(period, periodLine(period));
      suffix = `${period.fromDay}_${period.toDay}`;
    } else if (kind === "abc") {
      const { period, range } = await readDayRangePeriod(Object.fromEntries(url.searchParams), "90");
      sheets = await abcSheets(range, periodLine(period));
      suffix = `${range.fromDay}_${range.toDay}`;
    } else if (kind === "trend") {
      const end = url.searchParams.get("end") ?? "";
      if (!/^\d{4}-\d{2}$/.test(end)) return new Response("Bad month", { status: 400 });
      sheets = await trendSheets(end);
      suffix = `to-${end}`;
    } else if (kind === "insights") {
      const tab = url.searchParams.get("tab") ?? "";
      if (!(INSIGHT_TABS as readonly string[]).includes(tab)) return new Response("Bad tab", { status: 400 });
      const { range } = await readDayRangePeriod(Object.fromEntries(url.searchParams));
      sheets = await insightSheets(tab as InsightTab, range);
      suffix =
        tab === "dead" || tab === "reorder"
          ? `${tab}-${shopDay(new Date())}`
          : `${tab}-${range.fromDay}_${range.toDay}`;
    } else if (kind === "stock") {
      sheets = await stockSheets();
      suffix = shopDay(new Date());
    } else {
      const range = parseDayRange({ from: url.searchParams.get("from"), to: url.searchParams.get("to") });
      sheets = kind === "sales" ? await salesSheets(range) : await expenseSheets(range);
      suffix = `${range.fromDay}_${range.toDay}`;
    }
  } catch (e) {
    if (e instanceof RangeError) return new Response(e.message, { status: 400 });
    throw e;
  }
  const buffer = await buildWorkbook(sheets);
  await recordAudit({
    type: "DATA_EXPORTED",
    actorId: session.user.id,
    title: `تصدير ${def.label}`,
    detail: suffix.replace("_", " ← "),
  });
  return xlsxResponse(buffer, `ghusn-${kind}-${suffix}.xlsx`);
}
