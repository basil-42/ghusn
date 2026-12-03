"use client";

import { isInternalBarcode as isInternal, plainNumber, type OptionValueKind } from "@ghusn/core";
import { CircleCheck, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, useTransition } from "react";
import { ScanButton } from "@/components/admin/scan-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ProductInput } from "@/lib/catalog";
import type { BarcodeOwner } from "@/lib/barcode-lookup";
import type { OptionValueView } from "@/lib/options";
import { cleanScan, createScannerDetector } from "@/lib/scanner-input";
import { OptionPicker } from "./option-picker";
import { checkBarcodeAction, saveProduct, type BarcodeCheckResult, type ProductFormState } from "./actions";

type WrapSize = "SMALL" | "MEDIUM" | "LARGE" | "NONE";
const WRAP_LABELS: Record<WrapSize, string> = { SMALL: "صغير", MEDIUM: "وسط", LARGE: "كبير", NONE: "لا يُغلّف" };

type Variant = ProductInput["variants"][number] & { key: string; sku?: string; currentBarcode?: string };

export interface ProductFormProps {
  productId: string | null;
  categories: { id: string; nameAr: string; defaultWrapSize: WrapSize }[];
  /** المناسبات (D-92) — المتوقفة تظهر فقط إن كان المنتج مربوطاً بها. */
  occasions: { id: string; nameAr: string; isActive: boolean }[];
  typeLabels: Record<ProductInput["type"], string>;
  unitLabels: Record<ProductInput["unit"], string>;
  initial?: Omit<ProductInput, "variants"> & { variants: (Variant & { sku: string })[] };
  canEdit: boolean;
  /** رسالة أولية (مثل «تمت إضافة المنتج») تختفي عند أول حفظ. */
  notice?: string;
  /** باركود ممسوح من بحث المنتجات «غير موجود — إضافة منتج بهذا الباركود» (D-175). */
  initialBarcode?: string;
  /** قيم الألوان والمقاسات والأحجام (D-177) */
  options: Record<OptionValueKind, OptionValueView[]>;
}

let counter = 0;
const newVariant = (): Variant => ({
  key: `new-${++counter}`,
  size: null,
  color: null,
  volume: null,
  colorId: null,
  sizeId: null,
  volumeId: null,
  barcode: null,
  isActive: true,
});

export function ProductForm({
  productId,
  categories,
  occasions,
  typeLabels,
  unitLabels,
  initial,
  canEdit,
  notice,
  initialBarcode,
  options: initialOptions,
}: ProductFormProps) {
  const [state, action] = useActionState<ProductFormState, unknown>(saveProduct.bind(null, productId), {});
  const [pending, startTransition] = useTransition();

  const [fields, setFields] = useState(() => ({
    nameAr: initial?.nameAr ?? "",
    nameEn: initial?.nameEn ?? "",
    descriptionAr: initial?.descriptionAr ?? "",
    descriptionEn: initial?.descriptionEn ?? "",
    categoryId: initial?.categoryId ?? "",
    type: initial?.type ?? ("STOCK" as ProductInput["type"]),
    unit: initial?.unit ?? ("PIECE" as ProductInput["unit"]),
    trackExpiry: initial?.trackExpiry ?? false,
    isActive: initial?.isActive ?? true,
    isWebVisible: initial?.isWebVisible ?? false,
  }));
  const [variants, setVariants] = useState<Variant[]>(() =>
    initial?.variants.length
      ? initial.variants.map((v) => ({ ...v, barcode: null, currentBarcode: v.barcode ?? undefined }))
      : [{ ...newVariant(), barcode: initialBarcode ?? null }],
  );
  const [lowStock, setLowStock] = useState(initial?.lowStockQty ?? "");
  const [wrapSize, setWrapSize] = useState<WrapSize | "">(initial?.wrapSize ?? "");
  const [occasionIds, setOccasionIds] = useState<string[]>(() => initial?.occasionIds ?? []);
  const [multi, setMulti] = useState(variants.length > 1 || variants.some((v) => v.size || v.color || v.volume));

  const set = <K extends keyof typeof fields>(k: K, v: (typeof fields)[K]) => setFields((f) => ({ ...f, [k]: v }));
  // القيم (D-177): تُضاف إليها القيم الجديدة من «+ إضافة» فتظهر لباقي الأصناف فوراً
  const [options, setOptions] = useState(initialOptions);
  const addOption = (v: OptionValueView) => setOptions((o) => ({ ...o, [v.kind]: [...o[v.kind], v] }));
  const pickOption = (key: string, kind: OptionValueKind, v: OptionValueView | null) =>
    setVariant(
      key,
      kind === "COLOR"
        ? { colorId: v?.id ?? null, color: v?.nameAr ?? null }
        : kind === "SIZE"
          ? { sizeId: v?.id ?? null, size: v?.nameAr ?? null }
          : { volumeId: v?.id ?? null, volume: v?.nameAr ?? null },
    );

  // نفس الباركود على صنف آخر في النموذج ← المصنع كرّره (D-178)
  const optionsName = (v: Variant) => [v.volume, v.color, v.size].filter(Boolean).join(" · ") || "صنف آخر";
  const sameBarcodeIn = (v: Variant): string | null => {
    const code = v.barcode?.trim();
    if (!code) return null;
    const other = variants.find((o) => o.key !== v.key && (o.barcode?.trim() === code || o.currentBarcode === code));
    return other ? optionsName(other) : null;
  };
  // منتج بعدة أصناف فيه خانات فارغة وأخرى ممسوحة — تذكير اللحظة الوحيدة المهمة (D-178)
  const blankAmongScanned =
    multi &&
    variants.some((v) => !v.barcode && !v.currentBarcode) &&
    variants.some((v) => v.barcode || (v.currentBarcode && !isInternal(v.currentBarcode)));

  const setVariant = (key: string, patch: Partial<Variant>) =>
    setVariants((vs) => vs.map((v) => (v.key === key ? { ...v, ...patch } : v)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const list = multi
      ? variants
      : variants
          .slice(0, 1)
          .map((v) => ({ ...v, size: null, color: null, volume: null, sizeId: null, colorId: null, volumeId: null }));
    const payload: ProductInput = {
      ...fields,
      nameEn: fields.nameEn || null,
      descriptionAr: fields.descriptionAr || null,
      descriptionEn: fields.descriptionEn || null,
      occasionIds,
      lowStockQty: lowStock.trim() ? lowStock.trim() : null,
      wrapSize: wrapSize || null,
      variants: list.map(({ id, size, color, volume, sizeId, colorId, volumeId, barcode, isActive }) => ({
        id,
        size,
        color,
        volume,
        sizeId: sizeId ?? null,
        colorId: colorId ?? null,
        volumeId: volumeId ?? null,
        barcode,
        isActive,
      })),
    };
    startTransition(() => action(payload));
  }

  const isMaterial = fields.type === "MATERIAL";
  const categoryWrap = categories.find((c) => c.id === fields.categoryId)?.defaultWrapSize ?? null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}
      {state.success || (notice && !state.error) ? <Alert variant="success">{state.success ?? notice}</Alert> : null}
      {state.relabel?.length ? <RelabelNotice items={state.relabel} /> : null}

      <fieldset disabled={!canEdit || pending} className="contents">
        <section className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="nameAr">اسم المنتج (عربي)</Label>
            <Input id="nameAr" value={fields.nameAr} onChange={(e) => set("nameAr", e.target.value)} required />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="nameEn">الاسم بالإنجليزي (اختياري — للمتجر)</Label>
            <Input id="nameEn" dir="ltr" value={fields.nameEn} onChange={(e) => set("nameEn", e.target.value)} />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="categoryId">القسم</Label>
            <NativeSelect
              id="categoryId"
              value={fields.categoryId}
              onChange={(e) => set("categoryId", e.target.value)}
              required
            >
              <option value="" disabled>
                اختاري القسم
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameAr}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="type">النوع</Label>
            <NativeSelect
              id="type"
              value={fields.type}
              onChange={(e) => set("type", e.target.value as ProductInput["type"])}
            >
              {Object.entries(typeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          {isMaterial ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="unit">وحدة القياس</Label>
              <NativeSelect
                id="unit"
                value={fields.unit}
                onChange={(e) => set("unit", e.target.value as ProductInput["unit"])}
              >
                {Object.entries(unitLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          {/* الوصف باللغتين: صفحة المنتج الإنجليزية تعرض الإنجليزي فقط (D-104) */}
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="descriptionAr">الوصف بالعربي (اختياري)</Label>
            <textarea
              id="descriptionAr"
              rows={4}
              value={fields.descriptionAr}
              onChange={(e) => set("descriptionAr", e.target.value)}
              className="w-full min-w-0 rounded-xl border border-input bg-card px-4 py-3 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="descriptionEn">الوصف بالإنجليزي (اختياري — للمتجر)</Label>
            <textarea
              id="descriptionEn"
              dir="ltr"
              rows={4}
              value={fields.descriptionEn}
              onChange={(e) => set("descriptionEn", e.target.value)}
              className="w-full min-w-0 rounded-xl border border-input bg-card px-4 py-3 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>
          <div className="flex flex-col gap-3 sm:col-span-2">
            <Check checked={fields.trackExpiry} onChange={(v) => set("trackExpiry", v)}>
              له تاريخ صلاحية (عطور، تجميل)
            </Check>
            {!isMaterial ? (
              <Check checked={fields.isWebVisible} onChange={(v) => set("isWebVisible", v)}>
                يظهر في المتجر الإلكتروني
              </Check>
            ) : null}
            <Check checked={fields.isActive} onChange={(v) => set("isActive", v)}>
              نشط (يُباع ويظهر في القوائم)
            </Check>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="lowStockQty">حد تنبيه «قارب على النفاد» (اختياري)</Label>
            <Input
              id="lowStockQty"
              dir="ltr"
              inputMode="decimal"
              value={lowStock}
              onChange={(e) => setLowStock(e.target.value)}
              placeholder="الحد العام من الضبط"
            />
          </div>
          {!isMaterial ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="wrapSize">حجم التغليف</Label>
              <NativeSelect
                id="wrapSize"
                value={wrapSize}
                onChange={(e) => setWrapSize(e.target.value as WrapSize | "")}
              >
                <option value="">
                  حسب القسم
                  {categoryWrap ? ` (${WRAP_LABELS[categoryWrap]})` : ""}
                </option>
                {(Object.keys(WRAP_LABELS) as WrapSize[]).map((k) => (
                  <option key={k} value={k}>
                    {WRAP_LABELS[k]}
                  </option>
                ))}
              </NativeSelect>
              <span className="text-xs text-muted-foreground">يحدد سعر تغليف القطعة في المتجر.</span>
            </div>
          ) : null}
          {!isMaterial && occasions.length ? (
            <fieldset className="flex flex-col gap-2 sm:col-span-2">
              <legend className="mb-1 text-sm font-semibold">المناسبات (يظهر المنتج في صفحاتها بالمتجر)</legend>
              <div className="flex flex-wrap gap-2">
                {occasions
                  .filter((o) => o.isActive || occasionIds.includes(o.id))
                  .map((o) => {
                    const on = occasionIds.includes(o.id);
                    return (
                      <label
                        key={o.id}
                        className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold ${
                          on ? "border-forest bg-forest text-ivory" : "border-line bg-card"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) =>
                            setOccasionIds((ids) => (e.target.checked ? [...ids, o.id] : ids.filter((x) => x !== o.id)))
                          }
                          className="sr-only"
                        />
                        {o.nameAr}
                      </label>
                    );
                  })}
              </div>
            </fieldset>
          ) : null}
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-bold">الباركود والمتغيرات</h2>
            <p className="text-sm text-muted-foreground">
              امسحي باركود المصنع أو اكتبيه. اتركيه فارغاً ليولّد النظام باركوداً داخلياً يُطبع على الملصق.
            </p>
          </div>
          <Check checked={multi} onChange={setMulti} disabled={multi && variants.length > 1}>
            للمنتج عدة مقاسات أو ألوان أو أحجام
            {multi && variants.length > 1 ? (
              <span className="block text-xs text-muted-foreground">لإلغائه احذفي المتغيرات الزائدة أولاً</span>
            ) : null}
          </Check>

          {(multi ? variants : variants.slice(0, 1)).map((v, i) => (
            <div key={v.key} className="grid grid-cols-1 gap-3 rounded-xl border border-border p-4 sm:grid-cols-4">
              {multi ? (
                <>
                  <p className="font-semibold sm:col-span-4">
                    المتغيّر {i + 1}
                    {v.sku ? (
                      <bdi dir="ltr" className="ms-3 text-sm font-normal text-muted-foreground">
                        {v.sku}
                      </bdi>
                    ) : null}
                  </p>
                  <OptionPicker
                    kind="VOLUME"
                    label="الحجم"
                    values={options.VOLUME}
                    valueId={v.volumeId}
                    onChange={(x) => pickOption(v.key, "VOLUME", x)}
                    onCreated={addOption}
                  />
                  <OptionPicker
                    kind="COLOR"
                    label="اللون"
                    values={options.COLOR}
                    valueId={v.colorId}
                    onChange={(x) => pickOption(v.key, "COLOR", x)}
                    onCreated={addOption}
                  />
                  <OptionPicker
                    kind="SIZE"
                    label="المقاس"
                    values={options.SIZE}
                    valueId={v.sizeId}
                    onChange={(x) => pickOption(v.key, "SIZE", x)}
                    onCreated={addOption}
                  />
                </>
              ) : v.sku ? (
                <p className="text-sm text-muted-foreground sm:col-span-4">SKU: {v.sku}</p>
              ) : null}
              <BarcodeField
                id={`barcode-${v.key}`}
                productId={productId}
                variantId={v.id ?? null}
                value={v.barcode}
                current={v.currentBarcode}
                formDup={multi ? sameBarcodeIn(v) : null}
                onChange={(x) => setVariant(v.key, { barcode: x })}
                className={multi ? "" : "sm:col-span-2"}
              />
              {multi && variants.length > 1 ? (
                <div className="flex items-end sm:col-span-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setVariants((vs) => vs.filter((x) => x.key !== v.key))}
                  >
                    <Trash2 aria-hidden /> حذف هذا المتغيّر
                  </Button>
                </div>
              ) : null}
            </div>
          ))}

          {blankAmongScanned ? (
            <p className="rounded-xl bg-sand/25 px-3 py-2 text-sm">
              الأصناف التي تركتِ باركودها فارغاً ستأخذ باركود غصن وملصقة — تأكدي أن علبها بلا باركود فعلاً (اضغطي «مسح»
              أولاً).
            </p>
          ) : null}
          {multi ? (
            <Button type="button" variant="outline" onClick={() => setVariants((vs) => [...vs, newVariant()])}>
              <Plus aria-hidden /> إضافة متغيّر
            </Button>
          ) : null}
        </section>

        {canEdit ? (
          <div>
            <Button type="submit" disabled={pending} className="w-full sm:w-auto">
              {pending ? "جارٍ الحفظ…" : productId ? "حفظ التعديلات" : "إضافة المنتج"}
            </Button>
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

function Check({
  checked,
  onChange,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 accent-forest"
      />
      <span>{children}</span>
    </label>
  );
}

type BarcodeCheck = { state: "idle" | "checking" } | { state: "done"; result: BarcodeCheckResult };

/**
 * خانة الباركود (D-175): كتابة أو زر «مسح» بالكاميرا، وفحص فوري للصيغة والتكرار. باركود مسجّل لمنتج آخر
 * يفتح نافذة «مسجّل مسبقاً» مع «فتح المنتج» — لا يُنشأ منتج مكرر. فارغ = باركود داخلي يُولَّد عند الحفظ.
 */
function BarcodeField({
  id,
  productId,
  variantId,
  value,
  current,
  formDup,
  onChange,
  className,
}: {
  id: string;
  productId: string | null;
  variantId: string | null;
  value: string | null | undefined;
  current?: string;
  /** صنف آخر في النموذج بنفس الباركود (D-178) */
  formDup: string | null;
  onChange: (v: string | null) => void;
  className?: string;
}) {
  const [scanned, setScanned] = useState(false);
  const detector = useRef(createScannerDetector());
  const skipBlur = useRef(false);
  const [check, setCheck] = useState<BarcodeCheck>({ state: "idle" });
  const [dup, setDup] = useState<BarcodeOwner | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function verify(raw: string, fromScanner = false) {
    if (fromScanner) setScanned(true);
    const code = cleanScan(raw);
    if (!code || code === current) {
      setCheck({ state: "idle" });
      return;
    }
    setCheck({ state: "checking" });
    const result = await checkBarcodeAction(code, productId, variantId).catch((): BarcodeCheckResult => ({
      ok: false,
      error: "تعذّر الفحص — تحقّقي من الاتصال.",
    }));
    setCheck({ state: "done", result });
    if (result.ok) {
      onChange(result.code);
      if (result.owner) setDup(result.owner);
    }
  }

  const result = check.state === "done" ? check.result : null;
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className ?? ""}`}>
      <label htmlFor={id} className="text-sm font-semibold">
        الباركود
      </label>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={id}
          value={value ?? ""}
          onChange={(e) => {
            onChange(cleanScan(e.target.value) || null);
            setScanned(false);
            setCheck({ state: "idle" });
          }}
          onKeyDown={(e) => {
            detector.current.key(e);
            // قارئ الباركود يضغط Enter (D-179): فحص الرقم والانتقال لخانة الصنف التالي — لا حفظ للنموذج
            if (e.key === "Enter") {
              e.preventDefault();
              const fromScanner = detector.current.isScanner();
              detector.current.reset();
              setScanned(fromScanner);
              skipBlur.current = true;
              void verify(e.currentTarget.value, fromScanner);
              focusNextBarcode(e.currentTarget);
            }
          }}
          onBlur={(e) => {
            if (skipBlur.current) {
              skipBlur.current = false;
              return;
            }
            void verify(e.target.value);
          }}
          placeholder={current ?? "يُولَّد تلقائياً"}
          dir="ltr"
          inputMode="numeric"
          className="min-w-0 flex-1"
        />
        <ScanButton
          label="مسح"
          onCode={(code) => {
            onChange(code);
            setScanned(true);
            void verify(code);
          }}
          onManual={() => input.current?.focus()}
        />
      </div>
      {check.state === "checking" ? (
        <span className="text-xs text-muted-foreground">جارٍ الفحص…</span>
      ) : formDup || (result?.ok && (result.sibling || result.shared?.sameProduct)) ? (
        // المصنع كرّر الباركود بين أصناف هذا المنتج (D-178)
        <span className="text-xs font-semibold text-gold">
          نفس باركود «{formDup ?? (result?.ok && result.sibling ? result.sibling.variant : "صنف آخر")}» — المصنع كرّره،
          فسيأخذ الصنفان باركود غصن وملصقات عند الحفظ.
        </span>
      ) : result?.ok && result.shared ? (
        <span className="text-xs font-semibold text-destructive">
          باركود مصنع مكرر بين ألوان «{result.shared.name}» — اتركي الخانة فارغة ليأخذ باركود غصن.
        </span>
      ) : result && !result.ok ? (
        <span className="text-xs font-semibold text-destructive">{result.error}</span>
      ) : result?.ok && result.owner ? (
        <span className="text-xs font-semibold text-destructive">
          مسجّل لـ «{result.owner.name}» — لا يمكن استخدامه مرة أخرى.
        </span>
      ) : result?.ok && result.checkDigitMismatch && !scanned ? (
        // تنبيه لا منع: قد يكون خطأ كتابة، أو باركوداً من نوع آخر بنفس الطول
        <span className="text-xs font-semibold text-gold">تأكدي أن الرقم مكتوب كما على العلبة تماماً.</span>
      ) : result?.ok ? (
        <span className="flex items-center gap-1 text-xs font-semibold text-forest">
          <CircleCheck aria-hidden className="size-3.5" />
          {result.internal ? "باركود داخلي صحيح وغير مستخدم" : "باركود مصنع صحيح وغير مستخدم"}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">
          {current
            ? "اتركيه فارغاً للإبقاء على الحالي."
            : "امسحي باركود المصنع، أو اتركيه فارغاً لباركود داخلي يبدأ بـ 200."}
        </span>
      )}
      <ConfirmDialog
        open={!!dup}
        title="هذا الباركود مسجّل مسبقاً"
        description="لكل منتج باركود واحد لا يتكرر. افتحي المنتج الموجود بدل إنشاء منتج مكرر."
        summary={
          dup
            ? [
                { label: "المنتج", value: dup.variant ? `${dup.name} — ${dup.variant}` : dup.name },
                { label: "SKU", value: <span dir="ltr">{dup.sku}</span> },
                { label: "في المخزون", value: dup.archived ? "مؤرشف" : plainNumber(dup.stockQty) },
              ]
            : undefined
        }
        confirmLabel="فتح المنتج"
        onConfirm={() => {
          const target = dup;
          setDup(null);
          if (target) router.push(`/admin/products/${target.productId}`);
        }}
        onCancel={() => {
          setDup(null);
          onChange(null);
          setCheck({ state: "idle" });
          input.current?.focus();
        }}
      />
    </div>
  );
}

/**
 * بعد الحفظ (D-178): أصناف محفوظة صار لها باركود غصن لأن المصنع كرّر رقمها — ملصقات بقدر مخزونها
 * تُلصق فوق باركود المصنع.
 */
function RelabelNotice({ items }: { items: { variantId: string; label: string; qty: string }[] }) {
  const toPrint = items.filter((i) => Number(i.qty) > 0);
  const href = `/print/labels?items=${toPrint.map((i) => `${i.variantId}:${i.qty}`).join(",")}`;
  return (
    <Alert>
      <div className="flex flex-col gap-2">
        <p className="font-semibold">المصنع كرّر الباركود — صار لهذه الأصناف باركود غصن:</p>
        <ul className="list-inside list-disc text-sm">
          {items.map((i) => (
            <li key={i.variantId}>
              {i.label} — {Number(i.qty) > 0 ? `${plainNumber(i.qty)} ملصقة للمخزون الموجود` : "لا مخزون الآن"}
            </li>
          ))}
        </ul>
        {toPrint.length ? (
          <a href={href} target="_blank" rel="noreferrer" className="self-start font-semibold underline">
            طباعة الملصقات والصقيها فوق باركود المصنع
          </a>
        ) : null}
      </div>
    </Alert>
  );
}

/** المؤشر إلى خانة باركود الصنف التالي — مسح علب الألوان واحدة بعد الأخرى بالقارئ (D-179) */
function focusNextBarcode(current: HTMLInputElement) {
  const all = Array.from(current.form?.querySelectorAll<HTMLInputElement>("input[id^='barcode-']") ?? []);
  all[all.indexOf(current) + 1]?.focus();
}
