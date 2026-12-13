import { expenseChange, reportPeriodParams, shopDay } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { ExportLink } from "@/components/admin/export-button";
import { LiveSearch } from "@/components/admin/live-search";
import { AutoSubmitSelect } from "@/components/admin/auto-submit-select";
import { PeriodPicker } from "@/components/admin/period-picker";
import { roleCan } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { expenseRulesFor } from "@/lib/auth/limits";
import { listExpenseCategories, listExpenses, recentExpenseCategoryIds } from "@/lib/expenses";
import { formatAmount, formatPercent, formatShortDate, formatTime } from "@/lib/format";
import { periodLine, readReportPeriod } from "@/lib/report-period";
import { posWallets } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { walletPicks } from "@/lib/wallets";
import { ExpenseSheet, VoidExpenseForm } from "./forms";

export const metadata: Metadata = { title: "المصاريف | غصن" };

const PATH = "/admin/expenses";
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const money = (amount: string, currency: string) =>
  `${formatAmount(amount, currency === "SDG" ? 0 : 2)} ${currency === "SDG" ? "ج.س" : currency}`;

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission({ expense: ["create"] });
  const role = session.user.role;
  const full = roleCan(role, { expense: ["void"] });
  const sp = await searchParams;
  // الفترة الموحّدة (D-207): شهر افتراضياً، والمقارنة بالفترة السابقة للمالك فقط
  const period = await readReportPeriod(sp, { compare: full ? "prev" : "none" });
  const category = one(sp.category) || undefined;
  const wallet = full ? one(sp.wallet) || undefined : undefined;
  const q = (one(sp.q) ?? "").trim().slice(0, 60);
  const showVoided = one(sp.voided) === "1";

  // حد المصروف وأقسامه من الدور (D-194) لمن لا يملك «إدارة كل المصاريف»
  const rules = full ? null : await expenseRulesFor(role);
  const [categories, wallets, data, recent, pos] = await Promise.all([
    listExpenseCategories({ onlyIds: rules?.categoryIds }),
    // «المتاح» للمالك فقط (D-86)، ويُمنع مبلغ فوقه (D-132)
    full ? walletPicks(roleCan(role, { wallet: ["update"] })) : [],
    // الموظفة ترى ما سجّلته فقط
    listExpenses({
      start: period.start,
      end: period.end,
      onlyUserId: full ? undefined : session.user.id,
      categoryId: category,
      walletId: wallet,
      q,
      compare: full && period.compare ? { start: period.compare.start, end: period.compare.end } : null,
    }),
    recentExpenseCategoryIds(session.user.id),
    full ? posWallets() : null,
  ]);
  const { summary } = data;
  const rows = showVoided ? data.rows : data.rows.filter((r) => !r.voided);
  const canExport = roleCan(role, { expense: ["read"] });
  const change = summary.previousUsd !== null ? expenseChange(summary.totalUsd, summary.previousUsd) : null;
  const maxShare = Math.max(...summary.byCategory.map((c) => Number(c.share)), 0.0001);

  // الرابط بنفس الفترة والفلاتر مع تغيير بعضها
  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams(reportPeriodParams(period));
    const cur: Record<string, string | undefined> = {
      category,
      wallet,
      q: q || undefined,
      voided: showVoided ? "1" : undefined,
      ...over,
    };
    for (const [k, v] of Object.entries(cur)) if (v) p.set(k, v);
    return `${PATH}?${p.toString()}`;
  };
  const keep = { category, wallet, q: q || undefined, voided: showVoided ? "1" : undefined };

  return (
    <div className="flex flex-col gap-5">
      {/* الرأس (D-207): إجمالي الفترة أولاً، والنموذج في نافذة */}
      <header className="flex flex-col gap-4 rounded-3xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="font-display text-3xl leading-tight font-bold md:text-4xl">المصاريف</h1>
            <p className="text-sm text-muted-foreground">
              {full
                ? "مصاريف المحل بعملتها وسعر يومها — ما يُدفع من الدرج يُخصم من نقد الوردية."
                : "مصاريفك المسجّلة — من درج الوردية، للأقسام المسموحة لكِ."}
            </p>
          </div>
          <div className="flex flex-col sm:items-end">
            <span className="text-sm text-muted-foreground">
              {periodLine(period)} · {summary.count} مصروف
            </span>
            <b dir="ltr" className="text-3xl leading-tight tabular-nums md:text-4xl sm:text-end">
              {full ? "≈ " : ""}
              {formatAmount(summary.totalSdg, 0)} ج.س
            </b>
            {full ? (
              <span className="text-sm text-muted-foreground">
                <bdi dir="ltr">{formatAmount(summary.totalUsd)} $</bdi>
                {change !== null ? (
                  <>
                    {" · "}
                    <b className={cn(change.gt(0) ? "text-danger" : "text-forest")}>
                      {change.gt(0) ? "↑" : change.lt(0) ? "↓" : ""}{" "}
                      <bdi dir="ltr">{formatPercent(change.abs()).replace("+", "")}</bdi>
                    </b>{" "}
                    عن الفترة السابقة
                  </>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:*:flex-1">
          {categories.length ? (
            <ExpenseSheet
              initialOpen={one(sp.new) === "1"}
              full={full}
              today={shopDay(new Date())}
              limitSdg={rules?.limitSdg ?? 0}
              categories={categories.map((c) => ({ value: c.id, label: c.name }))}
              recent={recent}
              wallets={wallets}
              defaultWalletId={pos && wallets.some((w) => w.value === pos.cash) ? pos.cash : ""}
            />
          ) : (
            <span className="text-sm text-muted-foreground">لا توجد أقسام مصاريف مسموحة.</span>
          )}
          {canExport ? (
            <ExportLink href={`/admin/export/expenses?from=${period.fromDay}&to=${period.toDay}`} label="تصدير Excel" />
          ) : null}
        </div>
      </header>

      <PeriodPicker path={PATH} period={period} compare={false} keep={keep} keepScroll />

      {full && summary.count > 0 ? (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
          <div className="flex flex-col gap-3 rounded-3xl border border-border bg-card p-5">
            <h2 className="font-bold">أين ذهب المال</h2>
            <ul className="flex flex-col gap-2.5">
              {summary.byCategory.map((c) => (
                <li key={c.id}>
                  <Link
                    href={href({ category: category === c.id ? undefined : c.id })}
                    scroll={false}
                    className={cn(
                      "grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_6.5rem_3rem] items-center gap-3 rounded-lg text-sm hover:bg-muted/60",
                      category === c.id && "font-bold",
                    )}
                  >
                    <span className="truncate">{c.name}</span>
                    <span className="h-3 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full bg-sage"
                        style={{ width: `${Math.max(2, (Number(c.share) / maxShare) * 100)}%` }}
                      />
                    </span>
                    <bdi dir="ltr" className="text-left whitespace-nowrap tabular-nums">
                      {formatAmount(c.sdg, 0)}
                    </bdi>
                    <bdi dir="ltr" className="text-left text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatPercent(c.share).replace("+", "")}
                    </bdi>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">بالجنيه بسعر يوم الدفع. الضغط على قسم يعرض مصاريفه فقط.</p>
          </div>
          <div className="flex flex-col gap-2 rounded-3xl border border-border bg-card p-5 text-sm">
            <h2 className="font-bold">حسب المحفظة</h2>
            {summary.byWallet.map((w) => (
              <div key={w.id} className="flex justify-between gap-3 border-b border-border pb-2 last:border-0">
                <span>
                  {w.name} <span className="text-xs text-muted-foreground">· {w.count}</span>
                </span>
                <b dir="ltr" className="whitespace-nowrap tabular-nums">
                  {money(w.amount, w.currencyCode)}
                </b>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <form role="search" className={cn("grid grid-cols-1 gap-3", full && "sm:grid-cols-[1fr_14rem]")}>
          {Object.entries(reportPeriodParams(period)).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          {category ? <input type="hidden" name="category" value={category} /> : null}
          {showVoided ? <input type="hidden" name="voided" value="1" /> : null}
          <LiveSearch initial={q} placeholder="ابحثي في الملاحظة أو رقم المصروف" />
          {full ? (
            <AutoSubmitSelect name="wallet" defaultValue={wallet ?? ""} aria-label="المحفظة">
              <option value="">كل المحافظ</option>
              {summary.byWallet.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </AutoSubmitSelect>
          ) : null}
        </form>
        {summary.byCategory.length > 1 ? (
          <nav aria-label="القسم" className="flex flex-wrap gap-2">
            {[{ id: undefined, name: "الكل", count: summary.count }, ...summary.byCategory].map((c) => {
              const on = category === c.id;
              return (
                <Link
                  key={c.id ?? "all"}
                  href={href({ category: c.id })}
                  scroll={false}
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-semibold",
                    on ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
                  )}
                >
                  {c.name}
                  <span
                    className={cn(
                      "rounded-full px-2 text-xs tabular-nums",
                      on ? "bg-primary-foreground/20" : "bg-muted",
                    )}
                  >
                    {c.count}
                  </span>
                </Link>
              );
            })}
          </nav>
        ) : null}

        {rows.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-border p-6 text-center text-muted-foreground">
            {category || wallet || q ? "لا مصاريف تطابق البحث." : "لا مصاريف في هذه الفترة."}
          </p>
        ) : (
          <>
            {/* الحاسوب: جدول */}
            <div className="hidden overflow-x-auto rounded-2xl border border-border bg-card md:block">
              <table className="w-full text-sm">
                <thead className="bg-muted text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-start font-semibold">التاريخ</th>
                    <th className="px-3 py-2 text-start font-semibold">القسم والملاحظة</th>
                    <th className="px-3 py-2 text-start font-semibold">المحفظة</th>
                    <th className="px-3 py-2 text-left font-semibold">المبلغ</th>
                    {full ? <th className="px-3 py-2 text-left font-semibold">بالدولار</th> : null}
                    {full ? <th className="w-24 px-3 py-2" aria-label="إجراء" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr
                      key={e.id}
                      className={cn("border-t border-border align-top", e.voided && "text-muted-foreground")}
                    >
                      <td className="px-3 py-2 whitespace-nowrap">
                        {formatShortDate(e.spentAt)}
                        <span className="block text-xs text-muted-foreground">
                          <bdi dir="ltr">{e.number}</bdi>
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <ExpenseText e={e} />
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {e.walletName}
                        {e.fromShift ? <span className="block text-xs text-muted-foreground">درج الوردية</span> : null}
                      </td>
                      <td
                        dir="ltr"
                        className={cn("px-3 py-2 text-left font-semibold tabular-nums", e.voided && "line-through")}
                      >
                        {money(e.amount, e.currencyCode)}
                      </td>
                      {full ? (
                        <td dir="ltr" className="px-3 py-2 text-left text-muted-foreground tabular-nums">
                          {formatAmount(e.amountUsd)} $
                        </td>
                      ) : null}
                      {full ? <td className="px-3 py-1">{!e.voided ? <Void e={e} /> : null}</td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* الجوال: سطر لكل مصروف */}
            <ul className="flex flex-col gap-2 md:hidden">
              {rows.map((e) => (
                <li
                  key={e.id}
                  className={cn(
                    "flex flex-col gap-2 rounded-2xl border border-border bg-card p-3",
                    e.voided && "opacity-60",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-xs text-muted-foreground">
                        {formatShortDate(e.spentAt)} · {formatTime(e.spentAt)} · {e.walletName}
                      </span>
                      <ExpenseText e={e} />
                    </div>
                    <b dir="ltr" className={cn("whitespace-nowrap tabular-nums", e.voided && "line-through")}>
                      {money(e.amount, e.currencyCode)}
                    </b>
                  </div>
                  {full && !e.voided ? (
                    <div className="flex justify-end border-t border-border pt-2">
                      <Void e={e} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}

        {data.voidedCount > 0 ? (
          <p className="text-sm text-muted-foreground">
            {data.voidedCount === 1
              ? "مصروف واحد ملغى"
              : data.voidedCount === 2
                ? "مصروفان ملغيان"
                : `${data.voidedCount} مصاريف ملغاة`}{" "}
            في هذه الفترة (لا تدخل الإجمالي) —{" "}
            <Link
              href={href({ voided: showVoided ? undefined : "1" })}
              scroll={false}
              className="font-semibold text-foreground underline underline-offset-4"
            >
              {showVoided ? "إخفاء" : "عرض"}
            </Link>
          </p>
        ) : null}
      </section>
    </div>
  );
}

type Row = Awaited<ReturnType<typeof listExpenses>>["rows"][number];

function ExpenseText({ e }: { e: Row }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span className={cn("font-semibold", e.voided && "line-through")}>
        {e.category}
        {e.hasAttachment ? (
          // رابط ملف عادي (لا Link): لا جلب مسبق لمسار ملف
          <a
            href={`/admin/expenses/${e.id}/attachment`}
            target="_blank"
            rel="noopener"
            className="ms-2 text-sm font-normal text-sage underline underline-offset-2"
            title="صورة الفاتورة"
          >
            📎 الفاتورة
          </a>
        ) : null}
      </span>
      <span className="text-xs text-muted-foreground">{[e.note, e.createdBy].filter(Boolean).join(" · ")}</span>
      {e.voided ? (
        <span className="text-xs text-destructive">
          ملغى{e.voided.by ? ` · ${e.voided.by}` : ""} — {e.voided.reason}
        </span>
      ) : null}
    </div>
  );
}

function Void({ e }: { e: Row }) {
  return (
    <VoidExpenseForm
      id={e.id}
      number={e.number}
      category={e.category}
      amount={money(e.amount, e.currencyCode)}
      wallet={e.walletName}
    />
  );
}
