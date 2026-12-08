/**
 * إعداد حساب المالك: الاسم ورقم الهاتف وكلمة السر — يُشغَّل مرة عند التجهيز أو لاستعادة الدخول.
 * الاستعادة تُوقف التحقق بخطوتين أيضاً (D-198) — لمن ضاع جواله ورموز الاسترداد معاً؛ يُفعَّل من جديد من «الأمان».
 *   pnpm owner:setup
 * بدون أسئلة (للخوادم والاختبارات): OWNER_NAME و OWNER_PHONE و OWNER_PASSWORD في البيئة.
 */
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { internalEmailForPhone, normalizePhone } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { hashPassword } from "better-auth/crypto";

const PASSWORD_MIN = 8;

async function ask(): Promise<{ name: string; phone: string; password: string }> {
  const { OWNER_NAME, OWNER_PHONE, OWNER_PASSWORD } = process.env;
  if (OWNER_PHONE && OWNER_PASSWORD) {
    return { name: OWNER_NAME ?? "باسل", phone: OWNER_PHONE, password: OWNER_PASSWORD };
  }
  const rl = createInterface({ input: stdin, output: stdout });
  let name: string;
  let phone: string;
  try {
    name = (await rl.question("الاسم [باسل]: ")).trim() || "باسل";
    phone = await rl.question("رقم الهاتف (مثل +974xxxxxxxx أو 0912345678): ");
  } finally {
    rl.close();
  }
  const password = await askHidden(`كلمة السر (${PASSWORD_MIN} أحرف على الأقل): `);
  const again = await askHidden("أعد كتابة كلمة السر: ");
  if (password !== again) throw new Error("كلمتا السر غير متطابقتين");
  return { name, phone, password };
}

/**
 * سؤال لا يُظهر ما يُكتب (نجمة لكل حرف) — حتى لا تظهر كلمة السر على الشاشة أو في لقطة.
 * إن لم يكن الإدخال طرفية (مثل التمرير عبر أنبوب) يُقرأ سطر عادي.
 */
function askHidden(prompt: string): Promise<string> {
  if (!stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout, terminal: false });
    stdout.write(prompt);
    return rl.question("").finally(() => rl.close());
  }
  return new Promise((resolve, reject) => {
    let value = "";
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const done = (fn: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      stdout.write("\n");
      fn();
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return done(() => resolve(value));
        if (ch === "\u0003") return done(() => reject(new Error("أُلغي")));
        if (ch === "\u007f" || ch === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write("\b \b");
          }
          continue;
        }
        if (ch < " ") continue;
        value += ch;
        stdout.write("*");
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const input = await ask();
  const phoneNumber = normalizePhone(input.phone);
  if (!phoneNumber) throw new Error("رقم الهاتف غير صحيح");
  if (input.password.length < PASSWORD_MIN) throw new Error(`كلمة السر أقل من ${PASSWORD_MIN} أحرف`);

  const holder = await prisma.user.findUnique({ where: { phoneNumber } });
  if (holder && holder.role !== "OWNER") throw new Error("هذا الرقم مسجّل لمستخدم آخر ليس مالكاً");

  const hashed = await hashPassword(input.password);
  const owner = await prisma.$transaction(async (tx) => {
    const existing = holder ?? (await tx.user.findFirst({ where: { role: "OWNER" }, orderBy: { createdAt: "asc" } }));
    const user = existing
      ? await tx.user.update({
          where: { id: existing.id },
          data: { name: input.name, phoneNumber, banned: false, banReason: null, banExpires: null },
        })
      : await tx.user.create({
          data: { name: input.name, phoneNumber, email: internalEmailForPhone(phoneNumber), role: "OWNER" },
        });

    const account = await tx.account.findFirst({ where: { userId: user.id, providerId: "credential" } });
    if (account) {
      await tx.account.update({ where: { id: account.id }, data: { password: hashed } });
    } else {
      await tx.account.create({
        data: { userId: user.id, accountId: user.id, providerId: "credential", password: hashed },
      });
    }
    // كلمة سر جديدة ← إنهاء أي جلسات قديمة
    await tx.session.deleteMany({ where: { userId: user.id } });
    // الاستعادة الكاملة: إيقاف التحقق بخطوتين ونسيان الأجهزة الموثوقة
    const had2fa = user.twoFactorEnabled;
    await tx.twoFactor.deleteMany({ where: { userId: user.id } });
    await tx.verification.deleteMany({ where: { identifier: { startsWith: "trust-device-" }, value: user.id } });
    if (had2fa) await tx.user.update({ where: { id: user.id }, data: { twoFactorEnabled: false } });
    return { user, had2fa };
  });

  console.log(`✓ حساب المالك جاهز: ${owner.user.name} — ${owner.user.phoneNumber}`);
  if (owner.had2fa) console.log("  أُوقف التحقق بخطوتين — فعّله من جديد من «الأمان» بعد الدخول.");
}

main()
  .catch((e: unknown) => {
    console.error(`✗ ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
