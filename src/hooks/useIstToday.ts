import { useEffect, useState } from "react";
import { getIstTodayIso } from "@/lib/semesterEngine";

/** Today's date in India (YYYY-MM-DD). Changes at midnight, also in a tab that stays open. */
export function useIstToday(): string {
  const [today, setToday] = useState(() => getIstTodayIso());

  useEffect(() => {
    const check = () => setToday(getIstTodayIso());
    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  return today;
}
