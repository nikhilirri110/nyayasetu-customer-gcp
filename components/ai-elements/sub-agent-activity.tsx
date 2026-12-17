"use client";

import { BrainIcon, CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface SubAgentActivityProps {
  agentId: string;
  agentLabel: string;
  isStreaming: boolean;
  className?: string;
}

/**
 * Minimal inline indicator for sub-agent activity.
 * Shows a brain icon + label, no colored backgrounds or borders.
 */
export function SubAgentActivity({
  agentLabel,
  isStreaming,
  className,
}: SubAgentActivityProps) {
  return (
    <div className={cn("flex items-center gap-2 py-1", className)}>
      {isStreaming ? (
        <BrainIcon className="h-4 w-4 text-muted-foreground animate-pulse flex-shrink-0" />
      ) : (
        <CheckIcon className="h-4 w-4 text-muted-foreground flex-shrink-0" />
      )}
      <span className="text-sm text-muted-foreground">
        Consulted {agentLabel}
      </span>
    </div>
  );
}
