"use client";

import { RouteError } from "@/components/admin/route-error";

export default function PosError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError error={error} reset={reset} home={{ href: "/pos", label: "نقطة البيع" }} />;
}
