import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROLE_ITEMS,
  ROLE_ITEMS,
  expandRoleItems,
  isRoleItemKey,
  permissionsAllow,
  roleItemsToPermissions,
} from "../src";

const sort = (p: Record<string, readonly string[]>) =>
  Object.fromEntries(
    Object.entries(p)
      .map(([k, v]) => [k, [...v].sort()])
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );

describe("role catalog (D-194)", () => {
  it("has unique keys whose requirements exist", () => {
    const keys = ROLE_ITEMS.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const i of ROLE_ITEMS) for (const r of i.requires ?? []) expect(isRoleItemKey(r)).toBe(true);
  });

  it("never grants owner-only permissions", () => {
    const all = roleItemsToPermissions(ROLE_ITEMS.map((i) => i.key));
    for (const r of ["user", "session", "wallet", "capital", "settings", "audit", "saleReturn"])
      expect(all[r]).toBeUndefined();
    expect(all.stock).not.toContain("approve");
    expect(all.stock).not.toContain("approveAll");
    expect(all.exchangeRate).not.toContain("dashboard");
    expect(all.supplierPayment).not.toContain("outside");
    expect(all.shipmentCost).not.toContain("outside");
  });

  it("expands requirements transitively and drops unknown keys", () => {
    expect(expandRoleItems(["report.read", "nope"])).toEqual(
      ["report.daily", "report.read", "cost.read"].sort(
        (a, b) => ROLE_ITEMS.findIndex((i) => i.key === a) - ROLE_ITEMS.findIndex((i) => i.key === b),
      ),
    );
    expect(expandRoleItems(["shipmentCost"])).toEqual(
      expect.arrayContaining(["shipmentCost", "shipment.read", "cost.read"]),
    );
  });

  // نفس صلاحيات MANAGER وSTAFF في permissions.ts قبل D-194 حرفياً
  it("default manager role equals the old MANAGER permissions", () => {
    expect(sort(roleItemsToPermissions(DEFAULT_ROLE_ITEMS.manager))).toEqual(
      sort({
        exchangeRate: ["read", "update"],
        margin: ["read", "update"],
        cost: ["read"],
        product: ["read", "create", "update", "delete"],
        category: ["create", "update"],
        supplier: ["read", "create", "update"],
        supplierPayment: ["create", "void"],
        shipment: ["read", "create", "update", "receive"],
        shipmentCost: ["create", "void"],
        stock: ["read", "adjust", "manage"],
        price: ["approve"],
        pos: ["sell", "approve"],
        sale: ["read"],
        expense: ["read", "create", "void"],
        report: ["read", "daily"],
        order: ["read", "update", "cancel", "payment"],
        customer: ["read", "update", "value"],
      }),
    );
  });

  it("default staff role equals the old STAFF permissions", () => {
    expect(sort(roleItemsToPermissions(DEFAULT_ROLE_ITEMS.staff))).toEqual(
      sort({
        exchangeRate: ["read"],
        product: ["read"],
        stock: ["read", "adjust"],
        pos: ["sell"],
        expense: ["create"],
        report: ["daily"],
        order: ["read", "update"],
        customer: ["read", "update"],
      }),
    );
  });

  it("checks required permissions", () => {
    const p = roleItemsToPermissions(["order.cancel"]);
    expect(permissionsAllow(p, { order: ["read", "cancel"] })).toBe(true);
    expect(permissionsAllow(p, { order: ["payment"] })).toBe(false);
    expect(permissionsAllow(p, { cost: ["read"] })).toBe(false);
  });
});
