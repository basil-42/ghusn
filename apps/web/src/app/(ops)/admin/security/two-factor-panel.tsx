"use client";

import { CheckCircle2, Copy, Printer, ShieldCheck, ShieldOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { Field } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  confirmSetup,
  disableTwoFactor,
  regenerateCodes,
  startSetup,
  type CodesState,
  type DisableState,
  type SetupState,
} from "./actions";

const card = "flex flex-col gap-4 rounded-2xl border border-line bg-card p-5";

export function TwoFactorPanel({ enabled, isOwner }: { enabled: boolean; isOwner: boolean }) {
  return enabled ? <Enabled isOwner={isOwner} /> : <Setup isOwner={isOwner} />;
}

// ---------- غير مفعّل: التفعيل في 3 خطوات ----------

function Setup({ isOwner }: { isOwner: boolean }) {
  const router = useRouter();
  const [start, startAction, starting] = useActionState<SetupState, FormData>(startSetup, {});
  const [confirm, confirmAction, confirming] = useActionState<SetupState, FormData>(confirmSetup, {});
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (confirm.done) router.refresh();
  }, [confirm.done, router]);

  if (confirm.done) {
    return (
      <Alert variant="success">
        <CheckCircle2 aria-hidden />
        فُعّل التحقق بخطوتين. من الآن يُطلب رمز التطبيق عند الدخول من جهاز جديد.
      </Alert>
    );
  }

  if (!start.setup) {
    return (
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold">التحقق بخطوتين</h2>
          <Badge variant="warning">غير مفعّل</Badge>
        </div>
        {isOwner ? (
          <Alert variant="warning">حسابك يملك كل الصلاحيات والمال — التحقق بخطوتين أهم حماية له.</Alert>
        ) : null}
        <ol className="flex list-decimal flex-col gap-1 ps-5 text-sm text-muted-foreground">
          <li>
            ثبّتي تطبيق مصادقة على جوالك: <b>Google Authenticator</b> أو <b>Microsoft Authenticator</b>.
          </li>
          <li>اكتبي كلمة السر هنا ← يظهر رمز QR تمسحينه بالتطبيق.</li>
          <li>احفظي رموز الاسترداد، ثم اكتبي أول رمز من التطبيق للتأكيد.</li>
        </ol>
        <form action={startAction} className="flex flex-col gap-4">
          {start.error ? <Alert variant="destructive">{start.error}</Alert> : null}
          <Field
            label="كلمة السر الحالية"
            name="password"
            type="password"
            autoComplete="current-password"
            dir="ltr"
            required
          />
          <Button type="submit" disabled={starting} className="self-start">
            <ShieldCheck aria-hidden /> {starting ? "جارٍ التجهيز…" : "ابدئي التفعيل"}
          </Button>
        </form>
      </section>
    );
  }

  const { qrSvg, secret, backupCodes } = start.setup;
  return (
    <>
      <section className={card}>
        <h2 className="font-bold">1. امسحي الرمز بتطبيق المصادقة</h2>
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
          {/* SVG من مكتبة qrcode على الخادم — لا مدخلات من المستخدم */}
          <div
            className="size-48 shrink-0 rounded-xl border border-line bg-white p-2"
            aria-label="رمز QR لتطبيق المصادقة"
            role="img"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />
          <div className="flex min-w-0 flex-col gap-2 text-sm text-muted-foreground">
            <p>في التطبيق: «+» ← «مسح رمز QR». يظهر حساب باسم «Ghusn».</p>
            <p>إن كان التطبيق على نفس الجهاز ولا تستطيعين المسح: «إدخال مفتاح الإعداد» واكتبي:</p>
            <code
              dir="ltr"
              className="rounded-lg bg-muted px-3 py-2 text-center font-mono text-sm break-all text-foreground"
            >
              {secret}
            </code>
          </div>
        </div>
      </section>

      <BackupCodes codes={backupCodes} title="2. احفظي رموز الاسترداد" />
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          checked={saved}
          onChange={(e) => setSaved(e.target.checked)}
          className="size-5 accent-primary"
        />
        حفظتُ رموز الاسترداد في مكان آمن
      </label>

      <section className={card}>
        <h2 className="font-bold">3. اكتبي الرمز الظاهر في التطبيق</h2>
        <form action={confirmAction} className="flex flex-col gap-4">
          {confirm.error ? <Alert variant="destructive">{confirm.error}</Alert> : null}
          <Field
            label="رمز التحقق"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            placeholder="123456"
            dir="ltr"
            className="text-center text-2xl tracking-[0.4em] tabular-nums"
            required
          />
          <Button type="submit" disabled={!saved || confirming} className="self-start">
            {confirming ? "جارٍ التأكيد…" : "تأكيد وتفعيل"}
          </Button>
        </form>
      </section>
    </>
  );
}

// ---------- مفعّل: رموز جديدة أو إيقاف ----------

function Enabled({ isOwner }: { isOwner: boolean }) {
  const router = useRouter();
  const [codes, codesAction, generating] = useActionState<CodesState, FormData>(regenerateCodes, {});
  const [off, offAction, disabling] = useActionState<DisableState, FormData>(disableTwoFactor, {});
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    if (off.done) router.refresh();
  }, [off.done, router]);

  return (
    <>
      <section className={card}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold">التحقق بخطوتين</h2>
          <Badge variant="success">
            <ShieldCheck aria-hidden className="size-4" /> مفعّل
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          عند الدخول من جهاز جديد يُطلب رمز تطبيق المصادقة بعد كلمة السر. الجهاز الذي تختارين «تذكّره» لا يُطلب فيه
          الرمز 30 يوماً.
        </p>
      </section>

      <section className={card}>
        <h2 className="font-bold">رموز الاسترداد</h2>
        <p className="text-sm text-muted-foreground">
          للدخول إن ضاع الجوال. رموز جديدة تُبطل القديمة كلها — استخدميها إن استُعمل أغلبها أو شككتِ أن أحداً رآها.
        </p>
        {codes.backupCodes ? (
          <BackupCodes codes={codes.backupCodes} title="رموزك الجديدة — احفظيها الآن، لن تظهر مرة أخرى" />
        ) : (
          <form action={codesAction} className="flex flex-col gap-4">
            {codes.error ? <Alert variant="destructive">{codes.error}</Alert> : null}
            <Field
              label="كلمة السر الحالية"
              name="password"
              type="password"
              autoComplete="current-password"
              dir="ltr"
              required
            />
            <Button type="submit" variant="outline" disabled={generating} className="self-start">
              {generating ? "جارٍ الإنشاء…" : "رموز استرداد جديدة"}
            </Button>
          </form>
        )}
      </section>

      <section className={card}>
        <h2 className="font-bold">إيقاف التحقق بخطوتين</h2>
        {isOwner ? (
          <Alert variant="warning">
            بدونه يكفي من يعرف كلمة سرك للدخول إلى كل شيء. لتغيير الجوال: أوقفيه ثم فعّليه من الجوال الجديد.
          </Alert>
        ) : null}
        {confirmOff ? (
          <form action={offAction} className="flex flex-col gap-4">
            {off.error ? <Alert variant="destructive">{off.error}</Alert> : null}
            <Field
              label="كلمة السر الحالية"
              name="password"
              type="password"
              autoComplete="current-password"
              dir="ltr"
              required
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="destructive" disabled={disabling}>
                <ShieldOff aria-hidden /> {disabling ? "جارٍ الإيقاف…" : "تأكيد الإيقاف"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmOff(false)}>
                إلغاء
              </Button>
            </div>
          </form>
        ) : (
          <Button
            type="button"
            variant="outline"
            onClick={() => setConfirmOff(true)}
            className="self-start text-destructive"
          >
            <ShieldOff aria-hidden /> إيقاف…
          </Button>
        )}
      </section>
    </>
  );
}

// ---------- رموز الاسترداد: نسخ وطباعة ----------

function BackupCodes({ codes, title }: { codes: string[]; title: string }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`غصن — رموز الاسترداد (كل رمز مرة واحدة)\n${text}`);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const print = () => {
    const w = window.open("", "_blank", "width=420,height=600");
    if (!w) return;
    w.document.title = "غصن — رموز الاسترداد";
    const body = w.document.body;
    body.dir = "rtl";
    body.style.fontFamily = "system-ui, sans-serif";
    const h = w.document.createElement("h3");
    h.textContent = "غصن — رموز الاسترداد (كل رمز مرة واحدة)";
    const pre = w.document.createElement("pre");
    pre.dir = "ltr";
    pre.style.fontSize = "18px";
    pre.textContent = text;
    body.append(h, pre);
    w.print();
  };
  return (
    <section className={card}>
      <h2 className="font-bold">{title}</h2>
      <p className="text-sm text-muted-foreground">
        كل رمز يُدخلك مرة واحدة إن ضاع جوالك. احفظيها خارج الجوال (ورقة مطبوعة أو مدير كلمات سر) — لا في صورة على الجوال
        نفسه.
      </p>
      <ul
        dir="ltr"
        className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-3 font-mono text-sm tabular-nums sm:text-base"
      >
        {codes.map((c) => (
          <li key={c} className="text-center">
            {c}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={copy}>
          <Copy aria-hidden /> {copied ? "نُسخت" : "نسخ"}
        </Button>
        <Button type="button" variant="outline" onClick={print}>
          <Printer aria-hidden /> طباعة
        </Button>
      </div>
    </section>
  );
}
