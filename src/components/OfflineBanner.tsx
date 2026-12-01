import React, { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

export const useOnlineStatus = (): boolean => {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  return isOnline;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="no-print flex items-center justify-center gap-2 border-b border-brass/35 bg-brass/15 px-4 py-1.5 text-xs font-mono text-brass">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>
        Offline Mode — Showing cached Timetable, Seating Room, Hallticket &amp; Attendance
      </span>
    </div>
  );
};
