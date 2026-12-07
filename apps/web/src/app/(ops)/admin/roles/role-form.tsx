"use client";

import { ROLE_GROUP_LABELS, ROLE_GROUPS, ROLE_ITEMS, expandRoleItems } from "@ghusn/core";
import { ShieldCheck, Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, useConfirmForm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { deleteRoleAction, saveRoleAction, type RoleFormState } from "./actions";

export interface RoleFormValue {
  id: string | null;
  name: string;
  description: string;
  items: string[];
  maxDiscountPercent: number;
  expenseLimitSdg: number;
  expenseCategoryIds: string[];
  users: number;
}

const label = (k: string) => ROLE_ITEMS.find((i) => i.key === k)?.label ?? k;
const groupOf = (k: string) => ROLE_ITEMS.find((i) => i.key === k)?.group;
const named = (k: string) => {
  const g = groupOf(k);
  return g ? `${ROLE_GROUP_LABELS[g]}: ${label(k)}` : k;
};

/** البنود التي تحتاج هذا البند (لإطفائها معه). */
function dependents(key: string, selected: Set<string>): string[] {
  return [...selected].filter((k) => k !== key && expandRoleItems([k]).includes(key));
}

/**
 * شاشة الدور (D-194): الاسم والوصف، ومفاتيح الصلاحيات في أقسام (المرتبطة تُفعَّل معاً، والحساسة معلّمة)،
 * والحدود. «نسخ من دور» يملأ الشاشة من دور موجود. الحفظ بنافذة تأكيد تلخّص ما تغيّر ومن يتأثر.
 */
export function RoleForm({
  initial,
  copyFrom,
  categories,
}: {
  initial: RoleFormValue;
  copyFrom: (RoleFormValue & { id: string })[];
  categories: { id: string; name: string }[];
}) {
  const [state, action, pending] = useActionState<RoleFormState, FormData>(saveRoleAction, {});
  const confirm = useConfirmForm(action, state, pending);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [selected, setSelected] = useState(() => new Set(expandRoleItems(initial.items)));
  const [discount, setDiscount] = useState(String(initial.maxDiscountPercent));
  const [limit, setLimit] = useState(String(initial.expenseLimitSdg));
  const [cats, setCats] = useState(() => new Set(initial.expenseCategoryIds));

  const toggle = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) for (const k of expandRoleItems([key])) next.add(k);
    else for (const k of [key, ...dependents(key, selected)]) next.delete(k);
    setSelected(next);
  };
  const copy = (id: string) => {
    const r = copyFrom.find((x) => x.id === id);
    if (!r) return;
    setSelected(new Set(expandRoleItems(r.items)));
    setDiscount(String(r.maxDiscountPercent));
    setLimit(String(r.expenseLimitSdg));
    setCats(new Set(r.expenseCategoryIds));
    if (!description) setDescription(r.description);
  };

  const before = new Set(expandRoleItems(initial.items));
  const added = [...selected].filter((k) => !before.has(k));
  const removed = [...before].filter((k) => !selected.has(k));
  const sensitiveAdded = added.filter((k) => ROLE_ITEMS.find((i) => i.key === k)?.sensitive);
  // حدود المصروف تخص من لا يملك «إدارة كل المصاريف»
  const restrictedExpenses = selected.has("expense.create") && !selected.has("expense.manage");

  return (
    <form onSubmit={confirm.onSubmit} className="flex flex-col gap-5">
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold">اسم الدور</span>
          <Input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            minLength={2}
            maxLength={40}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-semibold">وصف قصير (اختياري)</span>
          <Input
            name="description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={120}
          />
        </label>
        {copyFrom.length ? (
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold">نسخ من دور</span>
            <select
              defaultValue=""
              onChange={(e) => copy(e.target.value)}
              className="min-h-11 rounded-xl border border-input bg-card px-3"
            >
              <option value="">— اختاري —</option>
              {copyFrom.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ROLE_GROUPS.map((g) => (
          <fieldset key={g} className="flex flex-col rounded-2xl border border-line bg-card px-4 py-3">
            <legend className="sr-only">{ROLE_GROUP_LABELS[g]}</legend>
            <h2 className="mb-1 font-display text-lg font-bold">{ROLE_GROUP_LABELS[g]}</h2>
            {ROLE_ITEMS.filter((i) => i.group === g).map((i) => (
              <label
                key={i.key}
                className="flex min-h-14 cursor-pointer items-center justify-between gap-3 border-t border-line py-2"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                    {i.label}
                    {i.sensitive ? (
                      <span className="rounded-full border border-gold px-2 text-[11px] font-bold text-gold">حساس</span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {i.hint}
                    {i.requires?.length ? ` · يفعّل: ${i.requires.map(label).join("، ")}` : ""}
                  </span>
                </span>
                <input
                  type="checkbox"
                  name="items"
                  value={i.key}
                  checked={selected.has(i.key)}
                  onChange={(e) => toggle(i.key, e.target.checked)}
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className="relative h-6 w-[42px] shrink-0 rounded-full bg-input transition-colors after:absolute after:start-[3px] after:top-[3px] after:size-[18px] after:rounded-full after:bg-card after:transition-transform peer-checked:bg-sage peer-checked:after:translate-x-[-18px] peer-focus-visible:outline-2 peer-focus-visible:outline-sage ltr:peer-checked:after:translate-x-[18px]"
                />
              </label>
            ))}
          </fieldset>
        ))}

        <fieldset className="flex flex-col gap-3 rounded-2xl border border-line bg-card px-4 py-3">
          <legend className="sr-only">الحدود</legend>
          <h2 className="font-display text-lg font-bold">الحدود</h2>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold">أقصى خصم في نقطة البيع (%)</span>
            <Input
              name="maxDiscountPercent"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              inputMode="decimal"
              dir="ltr"
              className="text-end"
              required
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold">حد المصروف الواحد من الدرج (ج.س)</span>
            <Input
              name="expenseLimitSdg"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              inputMode="numeric"
              dir="ltr"
              className="text-end"
              required
            />
          </label>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold">أقسام المصاريف المسموحة</span>
            {categories.length ? (
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <label
                    key={c.id}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-line px-3 has-checked:border-forest has-checked:bg-muted"
                  >
                    <input
                      type="checkbox"
                      name="expenseCategoryIds"
                      value={c.id}
                      checked={cats.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(cats);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setCats(next);
                      }}
                      className="size-4 accent-primary"
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">لا أقسام بعد — تُضاف من الضبط.</span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {restrictedExpenses
              ? "حد المصروف والأقسام تسري على هذا الدور."
              : selected.has("expense.manage")
                ? "«إدارة كل المصاريف» مفعّلة: بلا حد ولا تقييد أقسام."
                : "لا يسجّل هذا الدور مصاريف."}
          </p>
        </fieldset>
      </div>

      <p className="rounded-2xl bg-muted px-4 py-3 text-sm">
        <b className="block">للمالك وحده دائماً، ولا تُمنح لأي دور:</b>
        المستخدمون والأدوار، والمحافظ ورأس المال، والإعدادات، وسجل التدقيق، واعتماد تسويات المخزون ونتيجة الجرد،
        والمرتجع بعد المدة، والدفع من خارج المحل.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
        <span className="text-muted-foreground">
          الحفظ يسري فوراً على كل من يحمل الدور
          {initial.id ? ` (${initial.users} مستخدم)` : ""}، ويُسجَّل في سجل التدقيق.
        </span>
        <Button type="submit" disabled={pending}>
          <ShieldCheck aria-hidden /> {initial.id ? "حفظ الدور" : "إنشاء الدور"}
        </Button>
      </div>

      <ConfirmDialog
        {...confirm.dialog}
        icon={ShieldCheck}
        title={initial.id ? `حفظ تعديل «${name}»؟` : `إنشاء دور «${name}»؟`}
        description={
          initial.id
            ? `يُطبَّق فوراً على ${initial.users} مستخدم.`
            : `${selected.size} صلاحية. تعطينه للمستخدمين من صفحة المستخدمين.`
        }
        summary={[
          ...(added.length ? [{ label: "يُضاف", value: added.map(named).join("، ") }] : []),
          ...(removed.length ? [{ label: "يُزال", value: removed.map(named).join("، ") }] : []),
        ]}
        warning={
          sensitiveAdded.length && initial.users > 0
            ? `صلاحيات حساسة ستظهر لـ ${initial.users} مستخدم: ${sensitiveAdded.map(label).join("، ")}.`
            : undefined
        }
        confirmLabel={initial.id ? "حفظ" : "إنشاء الدور"}
        pendingLabel="جارٍ الحفظ…"
      />
    </form>
  );
}

/** حذف دور — يرفضه الخادم إن كان عليه مستخدمون. */
export function DeleteRoleForm({ id, name, users }: { id: string; name: string; users: number }) {
  const [state, action, pending] = useActionState<RoleFormState, FormData>(deleteRoleAction, {});
  const confirm = useConfirmForm(action, state, pending);
  return (
    <form onSubmit={confirm.onSubmit} className="border-t border-border pt-6">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" className="text-destructive">
        <Trash2 aria-hidden /> حذف الدور
      </Button>
      <ConfirmDialog
        {...confirm.dialog}
        tone="danger"
        icon={Trash2}
        title={`حذف دور «${name}»؟`}
        description={
          users > 0
            ? `لا يمكن الحذف: ${users} مستخدم يحملون هذا الدور. انقليهم لدور آخر من صفحة المستخدمين أولاً.`
            : "لا أحد يحمل هذا الدور. يُسجَّل الحذف في سجل التدقيق."
        }
        confirmLabel="حذف الدور"
        pendingLabel="جارٍ الحذف…"
      />
    </form>
  );
}
