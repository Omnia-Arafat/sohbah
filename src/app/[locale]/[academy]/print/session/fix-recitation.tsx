"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";

/**
 * Fixing a session after the fact. A مشرفة who forgot to press «حفظ وإنهاء
 * الدور» leaves every student "waiting", and the report counts that as came
 * but did not recite. The live queue only ever opens today, so this is where
 * an earlier day gets corrected.
 *
 * Writes go to `attendance_records` directly, authorized by the same
 * `attendance_update_owner_or_supervisor` policy the live queue uses.
 */

type Props = {
  circleId: string;
  date: string;
  pending: number;
};

function useWrite() {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  async function run(write: () => PromiseLike<{ error: unknown }>) {
    setFailed(false);
    const { error } = await write();
    if (error) {
      console.error("session fix failed", error);
      setFailed(true);
      return;
    }
    startTransition(() => router.refresh());
  }

  return { busy, failed, run };
}

export function MarkAllDone({ circleId, date, pending }: Props) {
  const t = useTranslations("sessionReport.fix");
  const { busy, failed, run } = useWrite();
  const [working, setWorking] = useState(false);

  if (pending === 0) return null;

  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 print:hidden">
      <p className="text-sm">{t("pending", { count: pending })}</p>
      <button
        type="button"
        className="btn-primary"
        disabled={busy || working}
        onClick={async () => {
          if (!window.confirm(t("confirmAll", { count: pending }))) return;
          setWorking(true);
          await run(() =>
            createClient()
              .from("attendance_records")
              .update({ recitation_status: "done" })
              .eq("circle_id", circleId)
              .eq("session_date", date)
              .neq("recitation_status", "done"),
          );
          setWorking(false);
        }}
      >
        {t("markAll")}
      </button>
      {failed && (
        <p role="alert" className="w-full text-sm text-absent">
          {t("error")}
        </p>
      )}
    </div>
  );
}

export function ToggleDone({
  attendanceId,
  done,
}: {
  attendanceId: string;
  done: boolean;
}) {
  const t = useTranslations("sessionReport.fix");
  const { busy, failed, run } = useWrite();
  const [working, setWorking] = useState(false);

  return (
    <button
      type="button"
      className="ms-2 rounded-full border border-border-subtle px-2 py-0.5 text-xs font-medium text-muted-foreground hover:bg-surface-muted disabled:opacity-50 print:hidden"
      disabled={busy || working}
      title={failed ? t("error") : undefined}
      onClick={async () => {
        setWorking(true);
        await run(() =>
          createClient()
            .from("attendance_records")
            .update({ recitation_status: done ? "waiting" : "done" })
            .eq("id", attendanceId),
        );
        setWorking(false);
      }}
    >
      {failed ? "!" : done ? t("undo") : t("markDone")}
    </button>
  );
}
