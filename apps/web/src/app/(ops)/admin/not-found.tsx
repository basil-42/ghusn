import { SearchX } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

/** رابط إدارة غير موجود أو عنصر حُذف (D-181) */
export default function AdminNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-border bg-card p-6 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted">
        <SearchX aria-hidden className="size-6 text-muted-foreground" />
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-bold">الصفحة غير موجودة</h1>
        <p className="text-sm text-muted-foreground">ربما حُذف العنصر أو تغيّر الرابط.</p>
      </div>
      <Button asChild>
        <Link href="/admin">الرئيسية</Link>
      </Button>
    </div>
  );
}
