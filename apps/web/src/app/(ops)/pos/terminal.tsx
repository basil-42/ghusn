"use client";

import {
  applyExchangeCredit,
  computeSale,
  dec,
  normalizeArabic,
  normalizePhone,
  percentOf,
  plainNumber,
  toLatinDigits,
  type SaleTotals,
} from "@ghusn/core";
import { createId } from "@paralleldrive/cuid2";
import { Minus, Plus, ScanBarcode, Trash2, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormSheet } from "@/components/admin/form-sheet";
import { SendReceipt } from "@/components/pos/send-receipt";
import { receiptWhatsAppText } from "@/lib/receipt-message";
import { Input } from "@/components/ui/input";
import { formatAmount } from "@/lib/format";
import type { PosItem } from "@/lib/sales";
import { Receipt, type ReceiptData } from "@/components/receipt";
import { getMeta, nextLocalNumber, pendingCount, posDb, searchCatalog } from "@/lib/pos-offline/db";
import { usePosSync } from "@/lib/pos-offline/use-pos-sync";
import type { ReceiptSettings } from "@/lib/settings";
import { ScanButton, type ScanFeedback } from "@/components/admin/scan-button";
import { cleanScan } from "@/lib/scanner-input";
import {
  sharedBarcodeMessageAction,
  createSaleAction,
  findItemsAction,
  lookupCustomerAction,
  type CustomerCard,
} from "./actions";

type Mode = "amount" | "percent";
type CartLine = PosItem & { qty: string; discountMode: Mode; discount: string };

const clean = (v: string) =>
  toLatinDigits(v)
    .replace(/[,\s٬]/g, "")
    .replace("٫", ".");
const num = (v: string) => (/^\d+(\.\d+)?$/.test(clean(v)) ? clean(v) : "0");
const sdg = (v: { toString(): string }) => `${formatAmount(v.toString(), 0)} ج.س`;
/** سعر السطر: سعر العرض إن وُجد (D-212)، وإلا السعر الأصلي. */
const priceOf = (l: CartLine) => l.promo?.priceSdg ?? l.priceSdg ?? "0";
/** عرض انتهى على جهاز دون اتصال لا يُطبَّق. */
const livePromo = (p: PosItem["promo"]) => (p && new Date(p.endsAt) > new Date() ? p : null);

/** خصم بالنسبة أو بالمبلغ ← مبلغ صحيح بالجنيه (النسبة تُقرَّب للأسفل). */
function discountAmount(base: { toString(): string }, mode: Mode, value: string): string {
  const v = num(value);
  if (mode === "percent") return dec(v).gt(100) ? "0" : percentOf(base.toString(), v).toFixed(0);
  return dec(v).floor().toFixed(0);
}

/**
 * شاشة البيع: المسح (قارئ الباركود يكتب ثم Enter) أو البحث، السلة، الخصم على الصنف أو الفاتورة،
 * العميل، والدفع المقسوم. الإجماليات هنا للعرض بنفس دالة الخادم؛ الخادم يعيد حسابها من القاعدة.
 */
export function PosTerminal({
  maxDiscountPercent,
  hasRate,
  credit,
  customer,
}: {
  maxDiscountPercent: number;
  hasRate: boolean;
  /** «بيع الآن» من صفحة العميل (D-115): رقمه واسمه جاهزان، وبطاقته (D-116). */
  customer?: { phone: string; name: string | null; card: CustomerCard | null } | null;
  /** استبدال: رصيد مرتجع يُستخدم أولاً في هذه الفاتورة (D-81). */
  credit?: { returnId: string; number: string; amountSdg: string } | null;
}) {
  const router = useRouter();
  const scanRef = useRef<HTMLInputElement>(null);
  const [saleId, setSaleId] = useState(() => createId());
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<PosItem[]>([]);
  const [message, setMessage] = useState<{ kind: "error" | "info"; text: string } | null>(null);
  const [invoiceMode, setInvoiceMode] = useState<Mode>("amount");
  const [invoiceDiscount, setInvoiceDiscount] = useState("");
  const [customerPhone, setCustomerPhone] = useState(customer?.phone ?? "");
  const [customerName, setCustomerName] = useState(customer?.name ?? "");
  // العميل المسجّل بالرقم المكتوب (D-116) — اسمه لا يُستبدل إلا بتأكيد صريح
  const [found, setFound] = useState<CustomerCard | null>(customer?.card ?? null);
  const [renameCustomer, setRenameCustomer] = useState(false);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupSeq = useRef(0);
  const [cash, setCash] = useState<string | null>(null);
  const [bankak, setBankak] = useState("");
  const [bankakRef, setBankakRef] = useState("");
  const [tendered, setTendered] = useState("");
  const [pending, startTransition] = useTransition();
  const sync = usePosSync();
  // إيصال فاتورة حُفظت على الجهاز دون اتصال (D-82)
  const [localReceipt, setLocalReceipt] = useState<{ data: ReceiptData; settings: ReceiptSettings } | null>(null);

  /** يضيف الصنف للسلة؛ يُرجع نص الخطأ (يظهر أيضاً فوق الكاميرا في المسح المتتالي) أو null. */
  function add(item: PosItem, refocus = true): string | null {
    setChoices([]);
    setQuery("");
    if (!item.priceSdg) {
      const text = `${item.label}: لا سعر له بعد — اطلبي من المديرة اعتماد سعره.`;
      setMessage({ kind: "error", text });
      return text;
    }
    // رصيد لا يكفي = لا بيع حتى يُضاف للمخزون (D-150)
    const inCart = cart.find((l) => l.variantId === item.variantId);
    if (
      dec(num(inCart?.qty ?? "0"))
        .plus(1)
        .gt(item.stockQty)
    ) {
      setMessage({ kind: "error", text: outOfStockText(item) });
      return outOfStockText(item);
    }
    setMessage(null);
    setCart((c) => {
      const found = c.find((l) => l.variantId === item.variantId);
      if (found) return c.map((l) => (l === found ? { ...l, qty: dec(num(l.qty)).plus(1).toFixed() } : l));
      return [...c, { ...item, promo: livePromo(item.promo), qty: "1", discountMode: "amount", discount: "" }];
    });
    if (refocus) scanRef.current?.focus();
    return null;
  }

  // البحث في نسخة الجهاز أولاً (فوري ويعمل دون اتصال)، ثم الخادم لصنف جديد لم يُنسخ بعد
  async function lookup(q: string) {
    let items = await searchCatalog(q);
    if (items.length === 0 && navigator.onLine) items = await findItemsAction(q).catch(() => []);
    return items;
  }

  // باركود مصنع مكرر بين ألوان (D-178) يُشرح بدل «لا يوجد» (يحتاج اتصالاً؛ دونه الرسالة العامة)
  async function notFoundText(code: string) {
    const shared = navigator.onLine ? await sharedBarcodeMessageAction(code).catch(() => null) : null;
    return shared ?? `لا يوجد صنف بـ «${code}».`;
  }

  function scan() {
    // قارئ الباركود مع لوحة مفاتيح عربية يرسل ١٢٣ (D-179)
    const q = cleanScan(query);
    if (!q) return;
    startTransition(async () => {
      const items = await lookup(q);
      if (items.length === 1 && items[0]) add(items[0]);
      else if (items.length === 0) setMessage({ kind: "error", text: await notFoundText(q) });
      else setChoices(items);
    });
  }

  // مسح متتالٍ بكاميرا الجوال (D-175): كل باركود يُضاف للسلة والكاميرا تبقى مفتوحة؛ النتيجة تظهر فوقها
  async function cameraScan(code: string): Promise<ScanFeedback> {
    const items = await lookup(code);
    const exact = items.length === 1 ? items[0] : items.find((i) => i.barcode === code);
    if (!exact) {
      const text = items.length ? `«${code}» يطابق أكثر من صنف — اختاريه بالبحث.` : await notFoundText(code);
      setMessage({ kind: "error", text });
      return { text, error: true };
    }
    const error = add(exact, false);
    return error ? { text: error, error: true } : { text: `✓ ${exact.label}` };
  }

  const update = (id: string, patch: Partial<CartLine>) =>
    setCart((c) => c.map((l) => (l.variantId === id ? { ...l, ...patch } : l)));

  // الإجماليات (للعرض)
  let totals: SaleTotals | null = null;
  let totalsError: string | null = null;
  if (cart.length) {
    try {
      const lines = cart.map((l) => {
        const gross = dec(num(l.qty)).mul(priceOf(l)).toDecimalPlaces(0);
        return {
          key: l.variantId,
          qty: num(l.qty),
          unitPriceSdg: priceOf(l),
          // صنف بعرض: لا خصم يدوي عليه، ولا نصيب له من خصم الفاتورة (D-212)
          lineDiscountSdg: l.promo ? "0" : discountAmount(gross, l.discountMode, l.discount),
          promo: !!l.promo,
        };
      });
      const afterLines = lines
        .filter((l) => !l.promo)
        .reduce(
          (acc, l) => acc.plus(dec(l.qty).mul(l.unitPriceSdg).toDecimalPlaces(0)).minus(l.lineDiscountSdg),
          dec(0),
        );
      totals = computeSale(lines, discountAmount(afterLines, invoiceMode, invoiceDiscount));
    } catch {
      totalsError = cart.some((l) => l.promo)
        ? "تحققي من الكميات والخصومات — خصم الفاتورة على الأصناف بلا عرض فقط، ولا يزيد عن مبلغها."
        : "تحققي من الكميات والخصومات (الخصم لا يزيد عن المبلغ).";
    }
  }
  const total = totals?.totalSdg.toFixed(0) ?? "0";
  const exchange = credit ? applyExchangeCredit(credit.amountSdg, total) : null;
  // المطلوب دفعه بعد رصيد الاستبدال
  const due = exchange ? exchange.dueSdg.toFixed(0) : total;
  const cashDue = cash ?? dec(due).minus(num(bankak)).toFixed(0);
  const paidSum = dec(num(cashDue)).plus(num(bankak));
  const change = tendered ? dec(num(tendered)).minus(num(cashDue)) : dec(0);
  // نسبة الخصم اليدوي من الأسطر بلا عرض (D-212)
  const discountPct =
    totals && totals.eligibleSubtotalSdg.gt(0) ? totals.discountSdg.div(totals.eligibleSubtotalSdg).mul(100) : dec(0);
  // القواعد (D-150): خصم فوق حد الضبط، أو كمية أكثر من الرصيد — ممنوعان، والزر معطّل
  const overDiscount = discountPct.gt(maxDiscountPercent);
  const shortLines = cart.filter((l) => dec(num(l.qty)).gt(l.stockQty));

  function changePhone(value: string) {
    setCustomerPhone(value);
    setFound(null);
    setRenameCustomer(false);
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    const seq = ++lookupSeq.current;
    if (toLatinDigits(value).replace(/\D/g, "").length < 9 || !navigator.onLine) return;
    lookupTimer.current = setTimeout(async () => {
      const card = await lookupCustomerAction(value).catch(() => null);
      if (seq !== lookupSeq.current) return;
      setFound(card);
      // الاسم المسجّل يُملأ تلقائياً إن لم تكتب الموظفة اسماً
      if (card?.name) setCustomerName((current) => (current.trim() ? current : (card.name ?? "")));
    }, 400);
  }

  const [askCancel, setAskCancel] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  function reset() {
    setCart([]);
    setInvoiceDiscount("");
    setCustomerPhone("");
    setCustomerName("");
    setFound(null);
    setRenameCustomer(false);
    setCash(null);
    setBankak("");
    setBankakRef("");
    setTendered("");
    setSaleId(createId());
  }

  /** حفظ الفاتورة على الجهاز عند الانقطاع — تُرسل تلقائياً عند عودة الاتصال (D-63، D-82). */
  async function saveOffline(input: Record<string, unknown>, t: SaleTotals) {
    if (credit) {
      setMessage({ kind: "error", text: "الاستبدال يحتاج اتصالاً بالإنترنت." });
      return;
    }
    if (overDiscount || shortLines.length) return;
    const cashier = await getMeta<{ id: string; name: string }>("cashier");
    const settings = await getMeta<ReceiptSettings>("receipt");
    if (!cashier || !settings) {
      setMessage({ kind: "error", text: "افتحي نقطة البيع مرة مع الاتصال أولاً ليُحفظ الكتالوج على الجهاز." });
      return;
    }
    const localNumber = await nextLocalNumber();
    const createdAt = new Date();
    const payments = [
      { method: "CASH" as const, amountSdg: num(cashDue), reference: null },
      { method: "BANKAK" as const, amountSdg: num(bankak), reference: bankakRef || null },
    ].filter((p) => dec(p.amountSdg).gt(0));
    const data: ReceiptData = {
      number: localNumber,
      createdAt,
      cashierName: cashier.name,
      customer: customerPhone ? { phone: customerPhone, name: customerName || null } : null,
      subtotalSdg: t.subtotalSdg.toFixed(0),
      discountSdg: t.discountSdg.toFixed(0),
      totalSdg: t.totalSdg.toFixed(0),
      cashTenderedSdg: tendered ? num(tendered) : null,
      changeSdg: change.gt(0) ? change.toFixed(0) : "0",
      lines: cart.map((l) => {
        const line = t.lines.find((x) => x.key === l.variantId);
        return {
          id: l.variantId,
          label: l.label,
          qty: num(l.qty),
          unitPriceSdg: priceOf(l),
          promo: l.promo ? { name: l.promo.name, percent: l.promo.percent, listPriceSdg: l.priceSdg ?? "0" } : null,
          lineDiscountSdg: line?.lineDiscountSdg.toFixed(0) ?? "0",
          amountSdg: line ? line.grossSdg.minus(line.lineDiscountSdg).toFixed(0) : "0",
        };
      }),
      payments,
    };
    await posDb.transaction("rw", posDb.outbox, posDb.catalog, async () => {
      await posDb.outbox.add({
        id: saleId,
        localNumber,
        createdAt: createdAt.toISOString(),
        cashierId: cashier.id,
        payload: {
          ...input,
          createdAt: createdAt.toISOString(),
          localNumber,
          unitPrices: Object.fromEntries(cart.map((l) => [l.variantId, priceOf(l)])),
        },
        receipt: data,
        status: "pending",
        attempts: 0,
      });
      // الرصيد على الجهاز ينقص فوراً (يُصحَّح من الخادم عند المزامنة)
      for (const l of cart) {
        const item = await posDb.catalog.get(l.variantId);
        if (item) await posDb.catalog.update(l.variantId, { stockQty: dec(item.stockQty).minus(num(l.qty)).toFixed() });
      }
    });
    sync.setPending(await pendingCount());
    reset();
    setLocalReceipt({ data, settings });
  }

  function submit() {
    if (!totals || overDiscount || shortLines.length) return;
    const t = totals;
    startTransition(async () => {
      const input = {
        id: saleId,
        lines: cart.map((l) => ({
          variantId: l.variantId,
          qty: num(l.qty),
          lineDiscountSdg: t.lines.find((x) => x.key === l.variantId)?.lineDiscountSdg.toFixed(0) ?? "0",
          promotionId: l.promo?.id ?? null,
        })),
        invoiceDiscountSdg: t.invoiceDiscountSdg.toFixed(0),
        payments: [
          { method: "CASH", amountSdg: num(cashDue), reference: null },
          { method: "BANKAK", amountSdg: num(bankak), reference: bankakRef },
        ],
        cashTenderedSdg: tendered ? num(tendered) : null,
        customerPhone,
        customerName,
        renameCustomer: nameDiffers && renameCustomer,
        creditReturnId: credit?.returnId ?? null,
      };
      if (!navigator.onLine) return saveOffline(input, t);
      let result;
      try {
        result = await createSaleAction(input);
      } catch {
        // انقطع الاتصال أثناء الإرسال — نفس المعرّف، فلا تكرار إن كان وصل فعلاً
        return saveOffline(input, t);
      }
      if ("ok" in result) {
        reset();
        router.push(`/pos/receipt/${result.id}?done=1`);
      } else {
        setMessage({ kind: "error", text: result.error });
      }
    });
  }

  // اسم مكتوب يختلف عن المسجّل: يبقى المسجّل ما لم تؤكد الموظفة الاستبدال
  const nameDiffers =
    !!found?.name && !!customerName.trim() && normalizeArabic(customerName) !== normalizeArabic(found.name);

  const canPay =
    !!totals &&
    cart.length > 0 &&
    paidSum.eq(due) &&
    !change.lt(0) &&
    !pending &&
    hasRate &&
    !overDiscount &&
    shortLines.length === 0;

  if (localReceipt) {
    return (
      <div className="flex flex-col items-center gap-4">
        <style>{`@page { size: 80mm auto; margin: 0; } @media print { body * { visibility: hidden; } .receipt, .receipt * { visibility: visible; } .receipt { position: absolute; inset: 0 auto auto 0; } }`}</style>
        <Alert className="max-w-md print:hidden">
          حُفظت الفاتورة على الجهاز (دون اتصال) وتُرسل تلقائياً عند عودة الإنترنت. رقمها المؤقت{" "}
          <bdi dir="ltr">{localReceipt.data.number}</bdi>.
        </Alert>
        <SendReceipt
          phone={localReceipt.data.customer ? normalizePhone(localReceipt.data.customer.phone, "SD") : null}
          text={receiptWhatsAppText(localReceipt.data, localReceipt.settings.footer)}
        />
        <div className="flex gap-2 print:hidden">
          <Button type="button" variant="outline" onClick={() => window.print()}>
            طباعة
          </Button>
          <Button type="button" variant="outline" onClick={() => setLocalReceipt(null)}>
            بيع جديد
          </Button>
        </div>
        <div className="rounded-xl border border-border shadow-sm print:border-0 print:shadow-none">
          <Receipt data={localReceipt.data} settings={localReceipt.settings} />
        </div>
      </div>
    );
  }

  // ملخص الدفع في شريط الجوال
  const payNote = [
    dec(num(bankak)).gt(0) ? (dec(num(cashDue)).gt(0) ? "نقداً + بنكك" : "بنكك") : "نقداً",
    found?.name || customerName.trim() || (customerPhone ? "عميل" : "بلا عميل"),
  ].join(" · ");

  const payPanel = (
    <>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <DiscountInput
            label="خصم الفاتورة"
            mode={invoiceMode}
            value={invoiceDiscount}
            onMode={setInvoiceMode}
            onValue={setInvoiceDiscount}
          />
          <span className="text-xs text-muted-foreground">الخصم كله حتى {maxDiscountPercent}%</span>
        </div>
        {overDiscount ? (
          <p className="text-sm font-semibold text-destructive">
            الخصم {discountPct.toFixed(1)}% — أقصى خصم {maxDiscountPercent}%. عدّلي الخصم.
          </p>
        ) : null}
        {shortLines.map((l) => (
          <p key={l.variantId} className="text-sm font-semibold text-destructive">
            {outOfStockText(l)}
          </p>
        ))}
      </div>

      <dl className="flex flex-col gap-1 border-y border-border py-3 tabular-nums">
        <div className="flex justify-between">
          <dt>المجموع</dt>
          <dd>{sdg(totals?.subtotalSdg ?? 0)}</dd>
        </div>
        {totals?.discountSdg.gt(0) ? (
          <div className="flex justify-between text-muted-foreground">
            <dt>الخصم</dt>
            <dd>−{sdg(totals.discountSdg)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between text-2xl font-bold">
          <dt>الإجمالي</dt>
          <dd>{sdg(total)}</dd>
        </div>
        {exchange && credit ? (
          <>
            <div className="flex justify-between text-primary">
              <dt>
                رصيد استبدال <bdi dir="ltr">{credit.number}</bdi>
              </dt>
              <dd>−{sdg(exchange.usedSdg)}</dd>
            </div>
            <div className="flex justify-between font-bold">
              <dt>المطلوب</dt>
              <dd>{sdg(due)}</dd>
            </div>
            {exchange.cashBackSdg.gt(0) ? (
              <p className="text-sm font-bold text-warning">يُرد للعميل نقداً: {sdg(exchange.cashBackSdg)}</p>
            ) : null}
          </>
        ) : null}
      </dl>
      {totalsError ? <p className="text-sm text-destructive">{totalsError}</p> : null}

      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-semibold">نقداً</span>
          <Input value={cashDue} onChange={(e) => setCash(e.target.value)} inputMode="numeric" dir="ltr" />
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-semibold">بنكك</span>
          <Input
            value={bankak}
            onChange={(e) => {
              setBankak(e.target.value);
              setCash(null); // النقد = الباقي تلقائياً
            }}
            inputMode="numeric"
            dir="ltr"
          />
        </label>
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => (setBankak(""), setCash(null))}>
          الكل نقداً
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => (setBankak(due), setCash("0"))}>
          الكل بنكك
        </Button>
      </div>
      {dec(num(bankak)).gt(0) ? (
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">رقم عملية بنكك (اختياري)</span>
          <Input value={bankakRef} onChange={(e) => setBankakRef(e.target.value)} dir="ltr" maxLength={60} />
        </label>
      ) : null}
      {dec(num(cashDue)).gt(0) ? (
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">المبلغ المستلم نقداً (لحساب الباقي)</span>
          <Input value={tendered} onChange={(e) => setTendered(e.target.value)} inputMode="numeric" dir="ltr" />
          {tendered ? (
            <span className={`font-bold tabular-nums ${change.lt(0) ? "text-destructive" : ""}`}>
              {change.lt(0) ? "المستلم أقل من المطلوب" : `الباقي للعميل: ${sdg(change)}`}
            </span>
          ) : null}
        </label>
      ) : null}
      {!paidSum.eq(due) && cart.length ? (
        <p className="text-sm text-destructive">
          المدفوع {sdg(paidSum)} لا يساوي المطلوب ({sdg(due)}).
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        <Input
          value={customerPhone}
          onChange={(e) => changePhone(e.target.value)}
          placeholder="هاتف العميل (اختياري)"
          aria-label="هاتف العميل"
          inputMode="tel"
          dir="ltr"
        />
        <Input
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          placeholder="اسم العميل (اختياري)"
          aria-label="اسم العميل"
        />
      </div>
      {found ? (
        <div className="flex flex-col gap-1 rounded-xl border border-sand bg-gold/10 p-3 text-sm" role="status">
          <span>
            عميل مسجّل: <b>{found.name ?? "بلا اسم"}</b>
            {found.badge ? <span className="ms-1 font-bold text-warning">· {found.badge}</span> : null}
            <span className="text-muted-foreground">
              {found.since ? ` · منذ ${found.since}` : ""} · {found.purchases} مشتريات
            </span>
          </span>
          {found.lastItem ? <span className="text-muted-foreground">آخر شراء: {found.lastItem}</span> : null}
          {found.lastNote ? <span className="text-muted-foreground">ملاحظة: {found.lastNote}</span> : null}
          {nameDiffers ? (
            <label className="mt-1 flex min-h-11 cursor-pointer items-start gap-2">
              <input
                type="checkbox"
                checked={renameCustomer}
                onChange={(e) => setRenameCustomer(e.target.checked)}
                className="mt-1 size-5 accent-primary"
              />
              <span>
                تغيير الاسم المسجّل من «{found.name}» إلى «{customerName.trim()}»
                <span className="block text-xs text-muted-foreground">
                  بدون التحديد يبقى «{found.name}» في سجل العميل، ويُحفظ «{customerName.trim()}» على هذه الفاتورة فقط.
                </span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}

      <Button type="button" className="min-h-14 text-lg max-lg:hidden" disabled={!canPay} onClick={() => submit()}>
        {pending ? "جارٍ الحفظ…" : `إتمام البيع ${cart.length ? sdg(total) : ""}`}
      </Button>
      {cart.length ? (
        <Button type="button" variant="ghost" className="text-destructive" onClick={() => setAskCancel(true)}>
          إلغاء الفاتورة
        </Button>
      ) : null}
    </>
  );

  return (
    <div className="grid grid-cols-1 gap-4 pb-24 lg:grid-cols-[1fr_22rem] lg:pb-0">
      <section className="flex min-w-0 flex-col gap-3">
        <SyncBar {...sync} />
        {!hasRate ? <Alert variant="destructive">لا يوجد سعر للجنيه — لا يمكن البيع حتى تُدخله المديرة.</Alert> : null}
        {message ? <Alert variant={message.kind === "error" ? "destructive" : "default"}>{message.text}</Alert> : null}
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            scan();
          }}
        >
          <ScanBarcode
            aria-hidden
            className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            ref={scanRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="امسحي الباركود أو ابحثي بالاسم"
            aria-label="مسح أو بحث"
            className="min-h-14 ps-12 pe-16 text-lg"
            autoFocus
          />
          <ScanButton
            continuous
            onCode={cameraScan}
            onManual={() => scanRef.current?.focus()}
            title="مسح متتالٍ بالكاميرا"
            className="absolute end-1.5 top-1/2 min-h-11 -translate-y-1/2"
          />
          {choices.length ? (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-80 overflow-auto rounded-xl border border-border bg-card shadow-lg">
              {choices.map((c) => (
                <li key={c.variantId}>
                  <button
                    type="button"
                    onClick={() => add(c)}
                    disabled={!dec(c.stockQty).gt(0)}
                    className="flex min-h-12 w-full items-center justify-between gap-2 px-4 text-start hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span>{c.label}</span>
                    {dec(c.stockQty).gt(0) ? (
                      <span className="text-sm tabular-nums">
                        {c.priceSdg ? sdg(livePromo(c.promo)?.priceSdg ?? c.priceSdg) : "بلا سعر"}
                        {livePromo(c.promo) ? (
                          <span className="ms-1 font-bold text-warning">−{c.promo?.percent}%</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-bold text-destructive">
                        نفد في النظام
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </form>

        {cart.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
            الفاتورة فارغة — امسحي أول صنف.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {cart.map((l) => {
              const line = totals?.lines.find((x) => x.key === l.variantId);
              return (
                <li key={l.variantId} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">{l.label}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {sdg(priceOf(l))}
                        {l.promo ? <s className="ms-1">{formatAmount(l.priceSdg ?? "0", 0)}</s> : null} · الرصيد{" "}
                        {plainNumber(l.stockQty)}
                      </p>
                      {l.promo ? (
                        <p className="text-xs font-bold text-warning">
                          عرض «{l.promo.name}» −{l.promo.percent}%
                        </p>
                      ) : null}
                      {dec(num(l.qty)).gt(l.stockQty) ? (
                        <p className="text-xs font-bold text-destructive">يكفي {plainNumber(l.stockQty)} فقط</p>
                      ) : null}
                    </div>
                    <p className="font-bold tabular-nums">
                      {line ? sdg(line.grossSdg.minus(line.lineDiscountSdg)) : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="إنقاص"
                      onClick={() => {
                        const next = dec(num(l.qty)).minus(1);
                        if (next.lte(0)) setCart((c) => c.filter((x) => x.variantId !== l.variantId));
                        else update(l.variantId, { qty: next.toFixed() });
                      }}
                    >
                      <Minus aria-hidden />
                    </Button>
                    <Input
                      value={l.qty}
                      onChange={(e) => update(l.variantId, { qty: e.target.value })}
                      inputMode="decimal"
                      dir="ltr"
                      aria-label="الكمية"
                      className="w-16 text-center tabular-nums"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="زيادة"
                      onClick={() => update(l.variantId, { qty: dec(num(l.qty)).plus(1).toFixed() })}
                    >
                      <Plus aria-hidden />
                    </Button>
                    {l.promo ? null : (
                      <DiscountInput
                        label="خصم الصنف"
                        mode={l.discountMode}
                        value={l.discount}
                        onMode={(m) => update(l.variantId, { discountMode: m })}
                        onValue={(v) => update(l.variantId, { discount: v })}
                      />
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="حذف"
                      className="ms-auto text-destructive"
                      onClick={() => setCart((c) => c.filter((x) => x.variantId !== l.variantId))}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* الحاسوب: لوحة الدفع بجانب الفاتورة */}
      <aside className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 max-lg:hidden lg:sticky lg:top-4 lg:self-start">
        {payPanel}
      </aside>
      {/* الجوال (D-211): شريط ثابت أسفل الشاشة — الإجمالي وإتمام البيع، والدفع والعميل في لوحة تنبثق */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-3 border-t border-border bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => setPayOpen(true)}
          className="flex min-h-12 min-w-0 flex-1 flex-col items-start rounded-xl px-1 text-start"
        >
          <span className="text-lg font-bold tabular-nums">{sdg(due)}</span>
          <span className="truncate text-xs font-semibold text-primary underline-offset-2">{payNote} · تعديل</span>
        </button>
        <Button type="button" className="min-h-12 shrink-0 px-6 text-base" disabled={!canPay} onClick={() => submit()}>
          {pending ? "جارٍ الحفظ…" : "إتمام البيع"}
        </Button>
      </div>
      <FormSheet open={payOpen} onClose={() => setPayOpen(false)} title="الدفع والعميل">
        <div className="flex flex-col gap-3">
          {payOpen ? payPanel : null}
          <Button type="button" variant="outline" className="min-h-12" onClick={() => setPayOpen(false)}>
            تم
          </Button>
        </div>
      </FormSheet>
      <ConfirmDialog
        open={askCancel}
        onCancel={() => setAskCancel(false)}
        onConfirm={() => {
          reset();
          setAskCancel(false);
        }}
        tone="danger"
        icon={XCircle}
        title="إلغاء الفاتورة الحالية؟"
        description={`تُفرَّغ السلة (${cart.length} ${cart.length === 1 ? "صنف" : "أصناف"} · ${sdg(total)}). لا شيء يُسجَّل.`}
        confirmLabel="إلغاء الفاتورة"
      />
    </div>
  );
}

/** رصيد لا يكفي: السبب والحل (D-150). */
function outOfStockText(item: { label: string; stockQty: string }): string {
  const qty = dec(item.stockQty);
  return `لا يمكن البيع: «${item.label}» رصيده في النظام ${plainNumber(qty.gt(0) ? qty.toFixed() : "0")}. إن كان موجوداً على الرف سجّلي «تسوية زيادة» ليعتمدها المالك.`;
}

function DiscountInput({
  label,
  mode,
  value,
  onMode,
  onValue,
}: {
  label: string;
  mode: Mode;
  value: string;
  onMode: (m: Mode) => void;
  onValue: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <Input
        value={value}
        onChange={(e) => onValue(e.target.value)}
        placeholder={label}
        aria-label={label}
        inputMode="decimal"
        dir="ltr"
        className="w-28"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={`${label}: ${mode === "percent" ? "نسبة" : "مبلغ"}`}
        onClick={() => onMode(mode === "percent" ? "amount" : "percent")}
        className="min-w-12"
      >
        {mode === "percent" ? "%" : "ج.س"}
      </Button>
    </div>
  );
}

/** شريط الاتصال: دون اتصال، أو فواتير بانتظار الإرسال، أو جلسة منتهية. */
function SyncBar({
  online,
  pending,
  needsLogin,
  syncing,
  sync,
}: {
  online: boolean;
  pending: number;
  needsLogin: boolean;
  syncing: boolean;
  sync: () => Promise<void>;
}) {
  if (online && pending === 0 && !needsLogin) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-semibold text-warning"
    >
      <span>
        {!online ? "دون اتصال — البيع مستمر ويُحفظ على الجهاز. " : ""}
        {pending ? `${pending} فاتورة بانتظار الإرسال.` : ""}
        {needsLogin ? " انتهت الجلسة — سجّلي الدخول لإرسال الفواتير." : ""}
      </span>
      {online && pending ? (
        <Button type="button" size="sm" variant="outline" disabled={syncing} onClick={() => void sync()}>
          {syncing ? "جارٍ الإرسال…" : "إرسال الآن"}
        </Button>
      ) : null}
    </div>
  );
}
