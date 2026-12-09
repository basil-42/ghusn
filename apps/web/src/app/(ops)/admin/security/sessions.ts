import { deviceLabel } from "@ghusn/core";
import { prisma } from "@ghusn/db";

/** جهاز مسجّل الدخول كما يُعرض (D-200) — بلا رمز الجلسة. */
export interface DeviceRow {
  id: string;
  device: string;
  ip: string | null;
  signedInAt: string;
  lastSeenAt: string;
  current: boolean;
}

export async function listDevices(userId: string, currentSessionId: string): Promise<DeviceRow[]> {
  const rows = await prisma.session.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: { updatedAt: "desc" },
    select: { id: true, userAgent: true, ipAddress: true, createdAt: true, updatedAt: true },
  });
  return rows
    .map((s) => ({
      id: s.id,
      device: deviceLabel(s.userAgent) ?? "جهاز غير معروف",
      ip: s.ipAddress,
      signedInAt: s.createdAt.toISOString(),
      lastSeenAt: s.updatedAt.toISOString(),
      current: s.id === currentSessionId,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}
