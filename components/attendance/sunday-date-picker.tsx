"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { isSundayDate } from "@/lib/attendance/v2/sunday-worship";
import { Label } from "@/components/ui/label";
import { DatePicker } from "@/components/ui/date-picker";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function weekdayOf(date: string): string | null {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return null;
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? null;
}

/**
 * "Pick another date": any Sunday, not only the ones listed. Picking a
 * Sunday opens its attendance straight away; there is no separate Open
 * button. A weekday is pointed at Services, where Bible study and other
 * weekday services are counted, rather than refused with no way forward.
 */
export function SundayDatePicker({ today }: { today: string }) {
  const router = useRouter();
  const [date, setDate] = useState("");
  const [problem, setProblem] = useState<"weekday" | "future" | null>(null);

  const pick = (value: string) => {
    setDate(value);
    if (!value) return setProblem(null);
    if (value > today) return setProblem("future");
    if (!isSundayDate(value)) return setProblem("weekday");
    setProblem(null);
    router.push(`/dashboard/attendance/${value}`);
  };

  return (
    <div className="flex flex-col gap-3">
      <Label htmlFor="sunday-date" className="text-base font-semibold">
        Pick another date
      </Label>
      <DatePicker
        id="sunday-date"
        value={date}
        max={today}
        onChange={pick}
        aria-describedby={problem ? "sunday-date-problem" : undefined}
        className="w-full min-w-0"
      />
      {problem === "weekday" ? (
        <p id="sunday-date-problem" role="alert" className="text-[15px] text-foreground">
          That&apos;s a {weekdayOf(date) ?? "weekday"}. Sunday count is for Sundays.
          Weekday services, like Bible study, are counted on{" "}
          <Link href="/dashboard/attendance/services" className="font-semibold text-accent underline-offset-4 hover:underline">
            Services
          </Link>
          .
        </p>
      ) : problem === "future" ? (
        <p id="sunday-date-problem" role="alert" className="text-[15px] text-foreground">
          That Sunday hasn&apos;t happened yet. Pick today or an earlier Sunday.
        </p>
      ) : null}
    </div>
  );
}
