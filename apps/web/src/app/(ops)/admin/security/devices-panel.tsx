"use client";

import { LogOut, MonitorSmartphone } from "lucide-react";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatRelative } from "@/lib/format";
import { signOutDevice, signOutOthers, type DevicesState } from "./actions";
import type { DeviceRow } from "./sessions";

/** الأجهزة المسجّل دخولها (D-200): متى دخلت وآخر نشاط، وإخراج جهاز أو كل الأجهزة الأخرى. */
export function DevicesPanel({ devices }: { devices: DeviceRow[] }) {
  const [one, oneAction, removing] = useActionState<DevicesState, FormData>(signOutDevice, {});
  const [all, allAction, removingAll] = useActionState<DevicesState>(signOutOthers, {});
  const message = all.success ?? one.success;
  const error = all.error ?? one.error;
  const others = devices.filter((d) => !d.current).length;

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
      <div>
        <h2 className="font-bold">الأجهزة المسجّل دخولها</h2>
        <p className="mt-1 text-sm text-muted-foreground">جهاز لا تعرفينه أو جوال ضاع؟ أخرجيه، ثم غيّري كلمة السر.</p>
      </div>
      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {message ? <Alert variant="success">{message}</Alert> : null}
      <ul className="flex flex-col divide-y divide-line">
        {devices.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-3">
            <MonitorSmartphone aria-hidden className="size-5 shrink-0 text-sage" />
            <span className="flex min-w-0 flex-1 flex-col">
              <b className="text-sm">
                {d.device}
                {d.current ? <span className="ms-2 font-normal text-sage">(هذا الجهاز)</span> : null}
              </b>
              <span className="text-xs text-muted-foreground">
                دخول {formatRelative(new Date(d.signedInAt))} · آخر نشاط {formatRelative(new Date(d.lastSeenAt))}
                {d.ip ? (
                  <>
                    {" · "}
                    <span dir="ltr" className="tabular-nums">
                      {d.ip}
                    </span>
                  </>
                ) : null}
              </span>
            </span>
            {d.current ? null : (
              <form action={oneAction}>
                <input type="hidden" name="sessionId" value={d.id} />
                <Button type="submit" variant="outline" size="sm" disabled={removing}>
                  إخراج
                </Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {others > 0 ? (
        <form action={allAction}>
          <Button type="submit" variant="outline" disabled={removingAll} className="text-destructive">
            <LogOut aria-hidden /> إخراج كل الأجهزة الأخرى ({others})
          </Button>
        </form>
      ) : null}
    </section>
  );
}
