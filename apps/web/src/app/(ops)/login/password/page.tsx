import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { PasswordForm } from "./password-form";
import { logout } from "../actions";

export const metadata: Metadata = { title: "كلمة سر جديدة | غصن" };

/** أول دخول بكلمة سر عيّنها المالك (D-200): لا يُفتح شيء قبل اختيار كلمة سر خاصة. */
export default async function ForcedPasswordPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!session.user.mustChangePassword) redirect("/admin");

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-8">
        <div className="flex flex-col items-center gap-3">
          <Image src="/brand/logo-vertical-forest.svg" alt="غصن" width={96} height={171} priority />
          <p className="text-sage">أهلاً {session.user.name}</p>
        </div>
        <div className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6">
          <div>
            <h1 className="font-bold">اختاري كلمة سر خاصة بك</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              كلمة السر الحالية من المالك. اختاري كلمة سر جديدة لا يعرفها غيرك — 8 أحرف على الأقل.
            </p>
          </div>
          <PasswordForm forced />
        </div>
        <form action={logout} className="text-center">
          <button type="submit" className="min-h-11 text-sm text-muted-foreground hover:underline">
            خروج
          </button>
        </form>
      </div>
    </main>
  );
}
