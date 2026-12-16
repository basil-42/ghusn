import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { ORDER_TABS, type OrderTab } from "@/lib/orders";
import { OrderDetail } from "./order-detail";

export const metadata: Metadata = { title: "طلب | غصن" };

export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; q?: string }>;
}) {
  const session = await requirePermission({ order: ["read"] });
  const [{ id }, { tab: t, q }] = await Promise.all([params, searchParams]);
  // التبويب الذي فُتح منه الطلب — للرجوع والسابق/التالي (D-210)؛ بدونه: تبويب حالته الحالية
  const tab = ORDER_TABS.find((x) => x.key === t)?.key as OrderTab | undefined;
  const detail = await OrderDetail({ id, role: session.user.role, tab, q: tab === "incomplete" ? (q ?? "") : "" });
  if (!detail) notFound();
  return detail;
}
