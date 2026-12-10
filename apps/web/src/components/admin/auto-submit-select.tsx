"use client";

import type { ComponentProps } from "react";
import { NativeSelect } from "@/components/ui/input";

/** قائمة تُرسل نموذجها عند التغيير (الترتيب والقسم) — بلا زر «بحث» إضافي. */
export function AutoSubmitSelect(props: ComponentProps<typeof NativeSelect>) {
  return <NativeSelect {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}
