import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { OrderDetail } from "./order-detail";

export const metadata: Metadata = { title: "طلب | غصن" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission({ order: ["read"] });
  const { id } = await params;
  const detail = await OrderDetail({ id, role: session.user.role });
  if (!detail) notFound();
  return detail;
}
