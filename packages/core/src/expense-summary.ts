import { dec, type Decimal, type DecimalInput } from "./decimal";
import { sdgValue } from "./spending";

/**
 * ملخص المصاريف لفترة (D-207): الإجمالي بالدولار وبالجنيه (الجنيه كما هو، وغيره بسعر الجنيه يوم دفعه)،
 * والتوزيع حسب القسم (مرتّباً بالأكبر، بنسبته من المجموع) وحسب المحفظة بعملتها. الملغى لا يدخل.
 */
export interface ExpenseSummaryItem {
  categoryId: string;
  categoryName: string;
  walletId: string;
  walletName: string;
  currencyCode: string;
  amount: DecimalInput;
  amountUsd: DecimalInput;
  /** سعر الجنيه يوم الدفع (جنيه لكل دولار) أو null */
  sdgPerUsd: DecimalInput | null;
  voided: boolean;
}

export interface ExpenseCategoryShare {
  id: string;
  name: string;
  count: number;
  usd: Decimal;
  sdg: Decimal;
  /** نسبة من مجموع الدولار (0..1) */
  share: Decimal;
}

export interface ExpenseSummary {
  count: number;
  totalUsd: Decimal;
  totalSdg: Decimal;
  byCategory: ExpenseCategoryShare[];
  byWallet: { id: string; name: string; currencyCode: string; amount: Decimal; count: number }[];
}

export function expenseSummary(items: readonly ExpenseSummaryItem[]): ExpenseSummary {
  const active = items.filter((i) => !i.voided);
  let totalUsd = dec(0);
  let totalSdg = dec(0);
  const cats = new Map<string, Omit<ExpenseCategoryShare, "share">>();
  const wallets = new Map<string, ExpenseSummary["byWallet"][number]>();
  for (const i of active) {
    const usd = dec(i.amountUsd);
    const sdg = sdgValue(i);
    totalUsd = totalUsd.plus(usd);
    totalSdg = totalSdg.plus(sdg);
    const c = cats.get(i.categoryId) ?? { id: i.categoryId, name: i.categoryName, count: 0, usd: dec(0), sdg: dec(0) };
    cats.set(i.categoryId, { ...c, count: c.count + 1, usd: c.usd.plus(usd), sdg: c.sdg.plus(sdg) });
    const w = wallets.get(i.walletId) ?? {
      id: i.walletId,
      name: i.walletName,
      currencyCode: i.currencyCode,
      amount: dec(0),
      count: 0,
    };
    wallets.set(i.walletId, { ...w, amount: w.amount.plus(dec(i.amount)), count: w.count + 1 });
  }
  const byCategory = [...cats.values()]
    .map((c) => ({ ...c, share: totalUsd.isZero() ? dec(0) : c.usd.div(totalUsd) }))
    .sort((a, b) => b.usd.comparedTo(a.usd) || a.name.localeCompare(b.name, "ar"));
  const byWallet = [...wallets.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ar"));
  return { count: active.length, totalUsd, totalSdg, byCategory, byWallet };
}

/** التغيّر بين فترتين (نسبة، 0.12 = +12%)، أو null إن كانت السابقة صفراً. */
export function expenseChange(current: DecimalInput, previous: DecimalInput): Decimal | null {
  const p = dec(previous);
  if (p.isZero()) return null;
  return dec(current).minus(p).div(p);
}
