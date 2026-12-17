"use client";

import { normalizePhone } from "@ghusn/core";
import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const waLink = (phone: string, text: string) =>
  `https://wa.me/${phone.replace("+", "")}?text=${encodeURIComponent(text)}`;

/**
 * إرسال الإيصال بواتساب (D-211): لرقم العميل المسجّل على الفاتورة بضغطة، وبدونه تكتب الموظفة الرقم.
 * الرقم المكتوب هنا للإرسال فقط — لا يُربط بالفاتورة.
 */
export function SendReceipt({ phone, text }: { phone: string | null; text: string }) {
  const [typed, setTyped] = useState("");
  if (phone) {
    return (
      <Button asChild className="min-h-12">
        <a href={waLink(phone, text)} target="_blank" rel="noopener">
          <MessageCircle aria-hidden />
          إرسال الإيصال بواتساب
        </a>
      </Button>
    );
  }
  const normalized = normalizePhone(typed, "SD");
  return (
    <form
      className="flex w-full max-w-md gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (normalized) window.open(waLink(normalized, text), "_blank", "noopener");
      }}
    >
      <Input
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder="رقم واتساب العميل"
        aria-label="رقم واتساب العميل"
        inputMode="tel"
        dir="ltr"
        className="min-h-12 flex-1"
      />
      <Button type="submit" className="min-h-12" disabled={!normalized}>
        <MessageCircle aria-hidden />
        إرسال
      </Button>
    </form>
  );
}
