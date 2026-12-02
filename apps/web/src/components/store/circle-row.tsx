import Image from "next/image";
import { Link } from "@/i18n/navigation";

/** صف دوائر (الأقسام، المناسبات): 8 في الصف على الكمبيوتر، ويُسحب أفقياً على الجوال. الرئيسية و«مناسبات أخرى» (D-171). */
export function CircleRow({
  id,
  title,
  items,
}: {
  /** مرساة للروابط (مثل /#occasions من مسار التنقل في صفحة المناسبة) */
  id?: string;
  title: string;
  items: { slug: string; name: string; imageUrl: string | null; href: string }[];
}) {
  if (!items.length) return null;
  return (
    <section id={id} className="flex scroll-mt-28 flex-col gap-4">
      <h2 className="text-[22px] font-bold">{title}</h2>
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:-mx-6 md:px-6 lg:mx-0 lg:grid lg:grid-cols-8 lg:px-0">
        {items.map((item) => (
          <li key={item.slug} className="w-[76px] shrink-0 lg:w-auto">
            <Link
              href={item.href}
              className="group flex flex-col items-center gap-2 text-center text-[13px] font-semibold"
            >
              <span className="relative size-[68px] overflow-hidden rounded-full border border-line bg-card lg:size-[84px]">
                {item.imageUrl ? (
                  <Image
                    src={item.imageUrl}
                    alt=""
                    fill
                    sizes="84px"
                    className="object-cover transition-transform duration-500 group-hover:scale-105"
                    unoptimized
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <Image src="/brand/leaves-sage.svg" alt="" width={30} height={30} className="opacity-50" />
                  </span>
                )}
              </span>
              {item.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
