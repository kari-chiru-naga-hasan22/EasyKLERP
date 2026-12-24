import React from "react";
import { fullDate } from "@/lib/text";
import { Button, Empty, Panel } from "./ui";

interface EmptyTermCardProps {
  yearLabel: string;
  semLabel: string;
  classworkStart?: string;
  fallbackSemLabel?: string;
  onSwitchToFallback?: () => void;
}

export const EmptyTermCard: React.FC<EmptyTermCardProps> = ({
  yearLabel,
  semLabel,
  classworkStart,
  fallbackSemLabel,
  onSwitchToFallback,
}) => (
  <Panel flush>
    <Empty
      title={`No subjects yet for ${yearLabel} ${semLabel}`}
      action={
        onSwitchToFallback && (
          <Button onClick={onSwitchToFallback}>Show {fallbackSemLabel || "the previous semester"}</Button>
        )
      }
    >
      {classworkStart && `Classes begin on ${fullDate(classworkStart)}. `}
      They appear here once the ERP has registered you.
    </Empty>
  </Panel>
);
