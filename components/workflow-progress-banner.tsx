'use client';

import { CheckCircle2, Circle, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useState } from 'react';
import { Button } from '@/components/ui/button';

export interface ActiveWorkflow {
  templateId: string;
  templateName: string;
  currentStep: number;
  totalSteps: number;
  status: 'active' | 'completed' | 'paused';
  collectedData: Record<string, any>;
  startedAt: string;
  steps?: Array<{ id: string; name: string; instructions: string }>;
}

interface WorkflowProgressBannerProps {
  workflow: ActiveWorkflow;
  onDetach?: () => void;
}

export function WorkflowProgressBanner({ workflow, onDetach }: WorkflowProgressBannerProps) {
  const [expanded, setExpanded] = useState(false);
  const progress = workflow.totalSteps > 0
    ? Math.round((Math.max(0, workflow.currentStep - 1) / workflow.totalSteps) * 100)
    : 0;
  const isCompleted = workflow.status === 'completed';

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className={cn(
        "rounded-lg border px-3 py-2 mb-3 transition-colors",
        isCompleted
          ? "bg-green-500/5 border-green-500/20"
          : "bg-primary/5 border-primary/20"
      )}>
        <CollapsibleTrigger asChild>
          <div className="flex items-center justify-between cursor-pointer select-none">
            <div className="flex items-center gap-2 min-w-0">
              {isCompleted ? (
                <CheckCircle2 className="size-4 text-green-500 shrink-0" />
              ) : (
                <Loader2 className="size-4 text-primary animate-spin shrink-0" />
              )}
              <span className="text-sm font-medium truncate">
                {workflow.templateName}
              </span>
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                {isCompleted
                  ? 'Completed'
                  : `Step ${workflow.currentStep} of ${workflow.totalSteps}`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {!isCompleted && (
                <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary rounded-full transition-all duration-500"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              )}
              {onDetach && !isCompleted && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-muted-foreground hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDetach();
                  }}
                >
                  <X className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
        </CollapsibleTrigger>

        <CollapsibleContent>
          {workflow.steps && workflow.steps.length > 0 && (
            <div className="mt-2 pt-2 border-t border-border/50 space-y-1">
              {workflow.steps.map((step, i) => {
                const stepNum = i + 1;
                const isDone = stepNum < workflow.currentStep;
                const isCurrent = stepNum === workflow.currentStep && !isCompleted;
                return (
                  <div
                    key={step.id}
                    className={cn(
                      "flex items-center gap-2 text-xs py-0.5",
                      isDone && "text-muted-foreground",
                      isCurrent && "text-foreground font-medium",
                      !isDone && !isCurrent && "text-muted-foreground/60"
                    )}
                  >
                    {isDone ? (
                      <CheckCircle2 className="size-3 text-green-500 shrink-0" />
                    ) : isCurrent ? (
                      <Circle className="size-3 text-primary fill-primary shrink-0" />
                    ) : (
                      <Circle className="size-3 shrink-0" />
                    )}
                    <span className="truncate">{step.name}</span>
                  </div>
                );
              })}
            </div>
          )}
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}
