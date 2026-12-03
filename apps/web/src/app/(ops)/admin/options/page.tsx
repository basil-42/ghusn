import type { OptionValueKind } from "@ghusn/core";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { requirePermission } from "@/lib/auth/session";
import { KIND_LABELS, listOptionValues, missingEnglishWhere } from "@/lib/options";
import { prisma } from "@ghusn/db";
import { OptionsManager } from "./manager";

export const metadata: Metadata = { title: "خيارات المنتجات | غصن" };

const TABS: { kind: OptionValueKind; slug: string }[] = [
  { kind: "COLOR", slug: "color" },
  { kind: "SIZE", slug: "size" },
  { kind: "VOLUME", slug: "volume" },
];

export default async function OptionsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  await requirePermission({ product: ["update"] });
  const { kind: slug } = await searchParams;
  const kind = TABS.find((t) => t.slug === slug)?.kind ?? "COLOR";
  const [values, missing] = await Promise.all([
    listOptionValues(kind),
    // «بلا إنجليزي» المستخدمة في منتجات لكل نوع — رقم على تبويبه (نفس رقم القائمة)
    prisma.optionValue.groupBy({
      by: ["kind"],
      where: missingEnglishWhere,
      _count: { _all: true },
    }),
  ]);
  const missingOf = (k: OptionValueKind) => missing.find((m) => m.kind === k)?._count._all ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="خيارات المنتجات"
        description="الألوان والمقاسات والأحجام تُعرَّف هنا مرة بالعربي والإنجليزي، ثم تُختار من قائمة في كل منتج. تعديل الاسم يظهر في كل المنتجات فوراً."
      />
      <nav aria-label="نوع الخيار" className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-card p-1">
        {TABS.map((t) => (
          <Link
            key={t.kind}
            href={`/admin/options?kind=${t.slug}`}
            aria-current={t.kind === kind ? "page" : undefined}
            className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold ${
              t.kind === kind ? "bg-forest text-ivory" : "hover:bg-muted"
            }`}
          >
            {KIND_LABELS[t.kind]}
            {missingOf(t.kind) ? (
              <span className="min-w-5 rounded-full bg-gold px-1.5 text-xs leading-5 text-forest">
                {missingOf(t.kind)}
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      <OptionsManager key={kind} kind={kind} kindLabel={KIND_LABELS[kind]} values={values} />
    </div>
  );
}
