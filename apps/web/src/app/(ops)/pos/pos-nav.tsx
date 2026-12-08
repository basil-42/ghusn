"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";

const LINKS = [
  { href: "/pos", label: "البيع" },
  { href: "/pos/returns", label: "مرتجع" },
  { href: "/pos/shift", label: "الوردية" },
] as const;

/** أزرار نقطة البيع (D-196): «البيع» ظاهر دائماً للرجوع من الوردية والمرتجع، والصفحة الحالية مضاءة. */
export function PosNav() {
  const path = usePathname();
  const active = (href: string) => (href === "/pos" ? path === "/pos" : path.startsWith(href));
  return (
    <nav aria-label="نقطة البيع" className="flex items-center gap-1 sm:gap-2">
      {LINKS.map((l) => (
        <Button key={l.href} asChild variant={active(l.href) ? "default" : "outline"} size="sm">
          <Link href={l.href} aria-current={active(l.href) ? "page" : undefined}>
            {l.label}
          </Link>
        </Button>
      ))}
    </nav>
  );
}
