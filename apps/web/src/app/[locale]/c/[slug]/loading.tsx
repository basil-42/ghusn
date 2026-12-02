import { ListingSkeleton } from "@/components/store/skeletons";

// صفحة القسم بلا غلاف (الغلاف للمناسبات فقط)
export default function Loading() {
  return <ListingSkeleton banner={false} />;
}
