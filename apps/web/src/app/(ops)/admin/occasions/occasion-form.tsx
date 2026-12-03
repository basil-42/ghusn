"use client";

import { useActionToast } from "@/components/ui/toast";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveOccasionAction, type FormState } from "./actions";
import { ImageInput } from "@/components/image-input";
import { OccasionIcon } from "@/components/occasion-icon";
import { OCCASION_ICONS, type OccasionIconKey } from "@/lib/occasion-icons";

const field = "flex min-w-0 flex-col gap-1";
const fileClass =
  "text-sm file:me-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-muted file:px-4 file:font-semibold";

export interface OccasionFormValue {
  id: string | null;
  slug: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ctaAr: string;
  ctaEn: string;
  ctaMessage: string;
  isActive: boolean;
  sortOrder: number;
  bannerStart: string;
  bannerEnd: string;
  imageUrl: string | null;
  coverUrl: string | null;
  /** أيقونة الدائرة حين لا توجد صورة (D-178) */
  icon: OccasionIconKey;
}

/** مناسبة: الاسم والوصف، الرابط، الصورة، الترتيب، التفعيل، وفترة بانر الموسم. */
export function OccasionForm({ initial }: { initial: OccasionFormValue }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveOccasionAction, {});
  useActionToast(state);
  return (
    <form action={action} className="flex flex-col gap-3">
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}

      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>
          <span className="text-sm font-semibold">الاسم بالعربي</span>
          <Input name="nameAr" defaultValue={initial.nameAr} required maxLength={40} />
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">الاسم بالإنجليزي</span>
          <Input name="nameEn" defaultValue={initial.nameEn} required maxLength={40} dir="ltr" />
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">وصف قصير بالعربي (للبانر والصفحة)</span>
          <Input name="descriptionAr" defaultValue={initial.descriptionAr} maxLength={200} />
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">وصف قصير بالإنجليزي</span>
          <Input name="descriptionEn" defaultValue={initial.descriptionEn} maxLength={200} dir="ltr" />
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">الرابط</span>
          <Input name="slug" defaultValue={initial.slug} required maxLength={60} dir="ltr" placeholder="mothers-day" />
          <span className="text-xs text-muted-foreground">يظهر في عنوان الصفحة: /occasion/…</span>
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">الترتيب</span>
          <Input name="sortOrder" defaultValue={String(initial.sortOrder)} inputMode="numeric" dir="ltr" />
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">بانر الموسم: من</span>
          <Input type="date" name="bannerStart" defaultValue={initial.bannerStart} dir="ltr" />
        </label>
        <label className={field}>
          <span className="text-sm font-semibold">إلى</span>
          <Input type="date" name="bannerEnd" defaultValue={initial.bannerEnd} dir="ltr" />
        </label>
        <fieldset className={`${field} sm:col-span-2`}>
          <legend className="mb-1 text-sm font-semibold">أيقونة الدائرة</legend>
          <span className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
            {OCCASION_ICONS.map((ic) => (
              <label
                key={ic.key}
                title={ic.label}
                className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-line bg-card p-2 text-xs has-[:checked]:border-forest has-[:checked]:ring-1 has-[:checked]:ring-forest has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring sm:w-20"
              >
                <input
                  type="radio"
                  name="icon"
                  value={ic.key}
                  defaultChecked={initial.icon === ic.key}
                  className="sr-only"
                />
                <span className="flex size-12 items-center justify-center rounded-full bg-sand/30">
                  <OccasionIcon name={ic.key} className="size-8" />
                </span>
                {ic.label}
              </label>
            ))}
          </span>
          <span className="text-xs text-muted-foreground">
            تظهر في دائرة المناسبة حين لا توجد صورة. الصورة المرفوعة تبقى أولاً.
          </span>
        </fieldset>
        <div className={`${field} sm:col-span-2`}>
          <span className="text-sm font-semibold">صورة الدائرة (اختيارية، بدل الأيقونة)</span>
          <span className="flex flex-wrap items-center gap-3">
            <ImageInput
              name="image"
              accept="image/jpeg,image/png,image/webp"
              preview={{ shape: "circle", current: initial.imageUrl }}
              className={fileClass}
            />
            {initial.imageUrl ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="removeImage" className="size-5 accent-forest" /> حذفها
              </label>
            ) : null}
          </span>
          <span className="text-xs text-muted-foreground">
            صورة مربعة 600×600، الهدية في الوسط وبلا كتابة. تظهر في «تسوّق حسب المناسبة» بدل الأيقونة.
          </span>
        </div>
        <div className={`${field} sm:col-span-2`}>
          <span className="text-sm font-semibold">الغلاف (عريض، اختياري)</span>
          <span className="flex flex-wrap items-center gap-3">
            <ImageInput
              name="cover"
              accept="image/jpeg,image/png,image/webp"
              preview={{ shape: "wide", current: initial.coverUrl }}
              className={fileClass}
            />
            {initial.coverUrl ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="removeCover" className="size-5 accent-forest" /> حذفه
              </label>
            ) : null}
          </span>
          <span className="text-xs text-muted-foreground">
            بنسبة 2:1 (يُفضّل 2000×1000 لوضوح أعلى على الكمبيوتر)، وتظهر كاملة بلا قص. اتركي جهة النص (اليمين) هادئة.
            يظهر في بطاقة «هدايا الموسم» بالرئيسية وأعلى صفحة المناسبة. بدونه تظهر البطاقة بلون الهوية.
          </span>
        </div>
        <fieldset className="flex flex-col gap-3 rounded-xl border border-line p-3 sm:col-span-2">
          <legend className="px-1 text-sm font-semibold">زر خاص بالمناسبة (اختياري)</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>
              <span className="text-sm font-semibold">نص الزر بالعربي</span>
              <Input name="ctaAr" defaultValue={initial.ctaAr} maxLength={40} placeholder="اطلبي تغليف شيلة العروس" />
            </label>
            <label className={field}>
              <span className="text-sm font-semibold">نص الزر بالإنجليزي</span>
              <Input name="ctaEn" defaultValue={initial.ctaEn} maxLength={40} dir="ltr" />
            </label>
            <label className={`${field} sm:col-span-2`}>
              <span className="text-sm font-semibold">رسالة واتساب الجاهزة</span>
              <Input
                name="ctaMessage"
                defaultValue={initial.ctaMessage}
                maxLength={300}
                placeholder="مرحباً، أريد تغليف شيلة عروس…"
              />
            </label>
          </div>
          <span className="text-xs text-muted-foreground">
            يفتح واتساب المحل (الرقم من «الضبط») وهذه الرسالة مكتوبة. اتركي نص الزر بالعربي فارغاً لإخفائه.
          </span>
        </fieldset>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="isActive" defaultChecked={initial.isActive} className="size-5 accent-forest" />
          <span className="font-semibold">تظهر في المتجر</span>
        </label>
      </div>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "جارٍ الحفظ…" : initial.id ? "حفظ" : "إضافة المناسبة"}
      </Button>
    </form>
  );
}
