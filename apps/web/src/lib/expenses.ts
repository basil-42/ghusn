import { dec, effectiveRate, expenseSummary, roundMoney, shopDay, toUsdExact } from "@ghusn/core";
import { prisma } from "@ghusn/db";
import { coverageError } from "./wallets";
import { roleCan } from "./auth/permissions";
import { nextDocumentNumber } from "./documents";
import { getRateAt } from "./exchange-rates";
import { PrivateImageError, savePrivateImage } from "./private-images";
import { expenseRulesFor } from "./auth/limits";
import { posWallets } from "./settings";
import { safeShiftFor, voidShiftFor } from "./shifts";

export class ExpenseError extends Error {}

/** أقسام المصاريف؛ «onlyIds» للأقسام المسموحة لدور المستخدم (D-194). */
export async function listExpenseCategories(options: { onlyIds?: string[]; includeInactive?: boolean } = {}) {
  return prisma.expenseCategory.findMany({
    where: {
      ...(options.includeInactive ? {} : { isActive: true }),
      ...(options.onlyIds ? { id: { in: options.onlyIds } } : {}),
    },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

async function saveAttachment(file: File): Promise<string> {
  try {
    return await savePrivateImage(file, "expenses");
  } catch (e) {
    if (e instanceof PrivateImageError) {
      throw new ExpenseError(
        e.code === "TOO_LARGE"
          ? "الصورة أكبر من 10 ميغابايت."
          : "تعذّرت قراءة الصورة. استخدمي صورة JPG أو PNG أو WebP.",
      );
    }
    throw e;
  }
}

export interface ExpenseInput {
  categoryId: string;
  amount: string;
  walletId: string | null;
  spentAt: Date;
  note: string | null;
  attachment: File | null;
}

/**
 * تسجيل مصروف (D-83) من محفظة بعملتها وسعر يوم الدفع. من لا يملك «إدارة كل المصاريف»: أقسام دوره
 * فقط، من درج الوردية، وحتى حد دوره (D-194). النقد من درج وردية مفتوحة يُربط بها فينقص النقد المتوقع.
 */
export async function createExpense(input: ExpenseInput, user: { id: string; role: string }): Promise<string> {
  const full = roleCan(user.role, { expense: ["void"] });
  const category = await prisma.expenseCategory.findFirst({ where: { id: input.categoryId, isActive: true } });
  if (!category) throw new ExpenseError("اختاري القسم.");
  const wallets = await posWallets();
  const walletId = full ? input.walletId : wallets.cash;
  if (!walletId) throw new ExpenseError("اختاري المحفظة.");
  const wallet = await prisma.wallet.findFirst({ where: { id: walletId, isActive: true } });
  if (!wallet) throw new ExpenseError("اختاري المحفظة.");

  if (!full) {
    // حدود الدور (D-194): الأقسام المسموحة وحد المصروف الواحد
    const rules = await expenseRulesFor(user.role);
    if (!rules.categoryIds.includes(category.id)) throw new ExpenseError("هذا القسم ليس ضمن أقسامك — تسجّله المديرة.");
    if (dec(input.amount).gt(rules.limitSdg)) {
      throw new ExpenseError(`المبلغ فوق حدّك (${rules.limitSdg.toLocaleString("en-US")} ج.س) — تسجّله المديرة.`);
    }
    if (shopDay(input.spentAt) !== shopDay(new Date())) throw new ExpenseError("تسجّلين مصاريف اليوم فقط.");
  }

  const rate = await getRateAt(wallet.currencyCode, input.spentAt);
  if (!rate) throw new ExpenseError(`لا يوجد سعر صرف لـ ${wallet.currencyCode} في ذلك اليوم.`);
  const key = input.attachment && input.attachment.size > 0 ? await saveAttachment(input.attachment) : null;
  const expense = await prisma.$transaction(async (tx) => {
    // من الخزنة ← على الوردية المفتوحة أياً كانت صاحبتها (D-143)؛ الموظفة تصرف من درج وردية مفتوحة فقط،
    // والمديرة/المالك بلا وردية أيضاً — والوردية التالية تبدأ من الرصيد (D-146)
    const shiftId = await safeShiftFor(tx, wallet.id, input.spentAt, (m) => new ExpenseError(m), !full);
    // D-132: المصروف يخرج من رصيد موجود (الأرصدة تظهر للمالك فقط)
    const short = await coverageError(tx, wallet.id, input.amount, roleCan(user.role, { wallet: ["update"] }));
    if (short) throw new ExpenseError(short);
    return tx.expense.create({
      data: {
        number: await nextDocumentNumber(tx, "EXP", input.spentAt, 4),
        categoryId: category.id,
        amount: dec(input.amount).toFixed(2),
        currencyCode: wallet.currencyCode,
        rateUsed: rate,
        amountUsd: roundMoney(toUsdExact(input.amount, rate)).toFixed(2),
        walletId: wallet.id,
        spentAt: input.spentAt,
        note: input.note,
        attachmentKey: key,
        shiftId,
        createdById: user.id,
      },
    });
  });
  return expense.id;
}

export async function voidExpense(id: string, reason: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.findFirst({ where: { id, voidedAt: null }, select: { shiftId: true } });
    if (!expense) throw new ExpenseError("المصروف غير موجود أو ملغى.");
    // من خزنة وردية مغلقة ← يعود للوردية المفتوحة الآن (D-143)
    const voidShiftId = await voidShiftFor(tx, expense.shiftId);
    const updated = await tx.expense.updateMany({
      where: { id, voidedAt: null },
      data: { voidedAt: new Date(), voidedById: userId, voidReason: reason, voidShiftId },
    });
    if (updated.count === 0) throw new ExpenseError("المصروف غير موجود أو ملغى.");
  });
}

export interface ExpenseQuery {
  start: Date;
  end: Date;
  /** الموظفة ترى ما سجّلته فقط */
  onlyUserId?: string;
  categoryId?: string;
  walletId?: string;
  /** بحث في الملاحظة أو رقم المصروف */
  q?: string;
  /** للمقارنة: الفترة السابقة (إجمالي الدولار فقط) */
  compare?: { start: Date; end: Date } | null;
}

/**
 * صفحة المصاريف (D-207): المصاريف في الفترة بعد الفلاتر، والملخص (الإجمالي، الأقسام، المحافظ) من كل
 * مصاريف الفترة قبل فلتر القسم والمحفظة والبحث — فالأشرطة والعدّادات لا تتغير بالفلتر — وإجمالي الفترة
 * السابقة للمقارنة. الجنيه: مبلغه كما هو، وغيره بسعر الجنيه يوم دفعه.
 */
export async function listExpenses(query: ExpenseQuery) {
  const base = {
    spentAt: { gte: query.start, lt: query.end },
    ...(query.onlyUserId ? { createdById: query.onlyUserId } : {}),
  };
  const [rows, rates, previous] = await Promise.all([
    prisma.expense.findMany({
      where: base,
      orderBy: [{ spentAt: "desc" }, { createdAt: "desc" }],
      include: {
        category: { select: { name: true } },
        wallet: { select: { name: true } },
        createdBy: { select: { name: true } },
        voidedBy: { select: { name: true } },
      },
    }),
    prisma.exchangeRate.findMany({
      where: { currencyCode: "SDG", effectiveAt: { lte: query.end } },
      orderBy: { effectiveAt: "desc" },
      select: { currencyCode: true, effectiveAt: true, unitsPerUsd: true, source: true },
    }),
    query.compare
      ? prisma.expense.aggregate({
          where: {
            voidedAt: null,
            spentAt: { gte: query.compare.start, lt: query.compare.end },
            ...(query.onlyUserId ? { createdById: query.onlyUserId } : {}),
          },
          _sum: { amountUsd: true },
        })
      : null,
  ]);
  const rateEntries = rates.map((r) => ({ ...r, unitsPerUsd: r.unitsPerUsd.toString() }));
  const sdgPerUsd = (at: Date) => effectiveRate(rateEntries, "SDG", at)?.unitsPerUsd ?? null;
  const summary = expenseSummary(
    rows.map((e) => ({
      categoryId: e.categoryId,
      categoryName: e.category.name,
      walletId: e.walletId,
      walletName: e.wallet.name,
      currencyCode: e.currencyCode,
      amount: e.amount.toString(),
      amountUsd: e.amountUsd.toString(),
      sdgPerUsd: sdgPerUsd(e.spentAt),
      voided: e.voidedAt !== null,
    })),
  );

  const q = query.q?.trim().toLowerCase() ?? "";
  const filtered = rows.filter(
    (e) =>
      (!query.categoryId || e.categoryId === query.categoryId) &&
      (!query.walletId || e.walletId === query.walletId) &&
      (!q || e.number.toLowerCase().includes(q) || (e.note ?? "").toLowerCase().includes(q)),
  );

  return {
    summary: {
      count: summary.count,
      totalUsd: summary.totalUsd.toFixed(2),
      totalSdg: summary.totalSdg.toFixed(0),
      previousUsd: previous ? (previous._sum.amountUsd?.toString() ?? "0") : null,
      byCategory: summary.byCategory.map((c) => ({
        id: c.id,
        name: c.name,
        count: c.count,
        usd: c.usd.toFixed(2),
        sdg: c.sdg.toFixed(0),
        share: c.share.toFixed(4),
      })),
      byWallet: summary.byWallet.map((w) => ({
        id: w.id,
        name: w.name,
        currencyCode: w.currencyCode,
        amount: w.amount.toFixed(2),
        count: w.count,
      })),
    },
    voidedCount: filtered.filter((e) => e.voidedAt).length,
    rows: filtered.map((e) => ({
      id: e.id,
      number: e.number,
      categoryId: e.categoryId,
      category: e.category.name,
      amount: e.amount.toString(),
      currencyCode: e.currencyCode,
      amountUsd: e.amountUsd.toString(),
      walletName: e.wallet.name,
      spentAt: e.spentAt,
      note: e.note,
      hasAttachment: !!e.attachmentKey,
      createdBy: e.createdBy?.name ?? null,
      fromShift: !!e.shiftId,
      voided: e.voidedAt ? { by: e.voidedBy?.name ?? null, reason: e.voidReason } : null,
    })),
  };
}

/** آخر الأقسام التي سجّل فيها المستخدم (أزرار سريعة في نموذج المصروف). */
export async function recentExpenseCategoryIds(userId: string, limit = 4): Promise<string[]> {
  const recent = await prisma.expense.findMany({
    where: { createdById: userId, voidedAt: null },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: { categoryId: true },
  });
  return [...new Set(recent.map((r) => r.categoryId))].slice(0, limit);
}

export async function getExpenseAttachment(id: string) {
  return prisma.expense.findUnique({ where: { id }, select: { attachmentKey: true, createdById: true } });
}

// ---------- أقسام المصاريف (الضبط) ----------

export async function saveExpenseCategory(input: {
  id: string | null;
  name: string;
  isActive: boolean;
}): Promise<void> {
  const clash = await prisma.expenseCategory.findFirst({
    where: { name: input.name, NOT: input.id ? { id: input.id } : undefined },
  });
  if (clash) throw new ExpenseError("يوجد قسم بهذا الاسم.");
  if (input.id) {
    await prisma.expenseCategory.update({
      where: { id: input.id },
      data: { name: input.name, isActive: input.isActive },
    });
  } else {
    const last = await prisma.expenseCategory.aggregate({ _max: { sortOrder: true } });
    await prisma.expenseCategory.create({
      data: { name: input.name, sortOrder: (last._max.sortOrder ?? 0) + 1 },
    });
  }
}
