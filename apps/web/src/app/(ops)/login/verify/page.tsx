import type { Metadata } from "next";
import Image from "next/image";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { PENDING_2FA_COOKIE } from "@/lib/auth/two-factor";
import { VerifyForm } from "./verify-form";

export const metadata: Metadata = { title: "رمز التحقق | غصن" };

/** الخطوة الثانية لمن فعّلت التحقق بخطوتين (D-198). بلا كلمة سر صحيحة قبلها لا معنى للصفحة ← الدخول. */
export default async function VerifyPage() {
  if (await getSession()) redirect("/admin");
  if (!(await cookies()).get(PENDING_2FA_COOKIE)) redirect("/login");

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-3">
          <Image src="/brand/logo-vertical-forest.svg" alt="غصن" width={96} height={171} priority />
          <p className="text-sage">التحقق بخطوتين</p>
        </div>
        <div className="rounded-2xl border border-line bg-white p-6">
          <VerifyForm />
        </div>
      </div>
    </main>
  );
}
