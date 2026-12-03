import type { OccasionIconKey } from "@/lib/occasion-icons";

/**
 * أيقونة المناسبة بالأسلوب «ج» (D-178): خط بلون الغابة، تعبئة ميرمية ورملي وذهبي، ولمعات ذهبية صغيرة.
 * ألوان الهوية فقط (عبر tokens في globals.css). تغيير الأسلوب = تعديل هذا الملف وحده.
 */
const HEART =
  "M24 39C12 31 8 24 8 18.5C8 13.5 12 10 16.5 10C19.8 10 22.5 12 24 15C25.5 12 28.2 10 31.5 10C36 10 40 13.5 40 18.5C40 24 36 31 24 39Z";
const SPARK = "M0-4C.5-1 1-.5 4 0 1 .5.5 1 0 4-.5 1-1 .5-4 0-1-.5-.5-1 0-4z";

// أدوار الألوان: f1 أساسي (ميرمية فاتحة)، f2 ثانوي (رملي)، f3 لمسة (ذهبي)
const F1 = "fill-[color-mix(in_srgb,var(--color-sage)_70%,var(--color-ivory))]";
const F2 = "fill-sand";
const F3 = "fill-gold";

function Spark({ x, y, k }: { x: number; y: number; k: number }) {
  return <path className="fill-gold stroke-none" transform={`translate(${x} ${y}) scale(${k})`} d={SPARK} />;
}

function Flame({ x }: { x: number }) {
  return <path className={`${F3} stroke-none`} d={`M${x} 8.5c1.4 1.6 1.4 2.9 0 3.8-1.4-.9-1.4-2.2 0-3.8z`} />;
}

const SHAPES: Record<OccasionIconKey, React.ReactNode> = {
  birthday: (
    <>
      <rect className={F2} x="14" y="19" width="20" height="8" rx="2" />
      <rect className={F1} x="9" y="27" width="30" height="12" rx="2.5" />
      <path d="M9 32.5c2.5 2.2 5 2.2 7.5 0s5-2.2 7.5 0 5 2.2 7.5 0 5-2.2 7.5 0" />
      <path d="M19 19v-5M24 19v-5M29 19v-5" />
      <Flame x={19} />
      <Flame x={24} />
      <Flame x={29} />
      <Spark x={8} y={14} k={0.7} />
      <Spark x={41} y={11} k={0.55} />
    </>
  ),
  wedding: (
    <>
      <circle cx="19" cy="29" r="9" />
      <circle cx="29" cy="29" r="9" />
      <path className={F3} d="M25.5 15l2.5-3.5h4L34.5 15 30 20z" />
      <path d="M25.5 15h9" />
      <Spark x={39} y={9} k={0.7} />
      <Spark x={10} y={15} k={0.55} />
      <Spark x={40} y={41} k={0.45} />
    </>
  ),
  graduation: (
    <>
      <path className={F1} d="M13 22.8V31c0 3 5 5.5 11 5.5s11-2.5 11-5.5v-8.2" />
      <path className={F2} d="M5 19l19-8 19 8-19 8z" />
      <path d="M43 19v9" />
      <circle className={`${F3} stroke-none`} cx="43" cy="30.5" r="2.2" />
      <Spark x={9} y={9} k={0.65} />
      <Spark x={36} y={6} k={0.5} />
    </>
  ),
  newborn: (
    <>
      <circle className={F1} cx="19" cy="18" r="9" />
      <path d="M25.5 24.5L36 35" />
      <circle className={F3} cx="38.2" cy="37.2" r="3" />
      <circle className={`${F2} stroke-none`} cx="16" cy="16" r="1.5" />
      <circle className={`${F2} stroke-none`} cx="21.5" cy="20.5" r="1.5" />
      <circle className={`${F2} stroke-none`} cx="22" cy="14.5" r="1.5" />
      <Spark x={36} y={12} k={0.7} />
      <Spark x={9} y={34} k={0.55} />
    </>
  ),
  mother: (
    <>
      <path className={F1} d={HEART} />
      <path d="M24 34V21" />
      <path className={F2} d="M24 28c-3.2 0-5.3-2.1-5.3-5.3 3.2 0 5.3 2.1 5.3 5.3z" />
      <path className={F2} d="M24 24.5c3.2 0 5.3-2.1 5.3-5.3-3.2 0-5.3 2.1-5.3 5.3z" />
      <Spark x={6} y={9} k={0.6} />
      <Spark x={43} y={8} k={0.5} />
    </>
  ),
  love: (
    <>
      <path className={F3} transform="translate(2 6) scale(.62)" d={HEART} />
      <path className={F1} transform="translate(16 13) scale(.62)" d={HEART} />
      <Spark x={40} y={9} k={0.7} />
      <Spark x={8} y={38} k={0.5} />
    </>
  ),
  gift: (
    <>
      <rect className={F1} x="9" y="21" width="30" height="18" rx="2" />
      <rect className={F2} x="7" y="15" width="34" height="6.5" rx="1.5" />
      <path d="M24 15v24" />
      <path className={F3} d="M24 15c-2-5-9-6-9-2 0 3 6 2 9 2zM24 15c2-5 9-6 9-2 0 3-6 2-9 2z" />
      <Spark x={6} y={9} k={0.55} />
      <Spark x={43} y={9} k={0.6} />
    </>
  ),
};

export function OccasionIcon({ name, className = "size-8" }: { name: OccasionIconKey; className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden
      className={`fill-none stroke-forest ${className}`}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {SHAPES[name]}
    </svg>
  );
}

/** خلفيات الدوائر المتناوبة (رملي، ميرمية، عاجي دافئ) بألوان الهوية. */
export const OCCASION_TINTS = ["bg-sand/30", "bg-sage/20", "bg-gold/15"] as const;
