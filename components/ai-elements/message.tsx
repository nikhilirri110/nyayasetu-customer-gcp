"use client";

import { Button } from "@/components/ui/button";
import {
  ButtonGroup,
  ButtonGroupText,
} from "@/components/ui/button-group";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { FileUIPart, UIMessage } from "ai";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  XIcon,
} from "lucide-react";
import type { ComponentProps, HTMLAttributes, ReactElement } from "react";
import { Children } from "react";
import { createContext, memo, useContext, useEffect, useState } from "react";
import { Streamdown } from "streamdown";
import { linkSafetyConfig } from "./link-safety-modal";
import {
  CITATION_ALLOWED_TAGS,
  CITATION_REMARK_PLUGINS,
  SECONDARY_CITATION_COMPONENTS,
} from "@/lib/citations/streamdown-citations";

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: UIMessage["role"];
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn(
      "group flex w-full max-w-[95%] flex-col gap-2",
      from === "user" ? "is-user ml-auto justify-end" : "is-assistant",
      className
    )}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({
  children,
  className,
  ...props
}: MessageContentProps) => (
  <div
    className={cn(
      "is-user:dark flex w-fit max-w-full min-w-0 flex-col gap-2 overflow-hidden text-sm",
      "group-[.is-user]:ml-auto group-[.is-user]:rounded-lg group-[.is-user]:bg-secondary group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:text-foreground",
      "group-[.is-assistant]:text-foreground",
      className
    )}
    {...props}
  >
    {children}
  </div>
);

export type MessageActionsProps = ComponentProps<"div">;

export const MessageActions = ({
  className,
  children,
  ...props
}: MessageActionsProps) => (
  <div className={cn("flex items-center gap-1", className)} {...props}>
    {children}
  </div>
);

export type MessageActionProps = ComponentProps<typeof Button> & {
  tooltip?: string;
  label?: string;
};

export const MessageAction = ({
  tooltip,
  children,
  label,
  variant = "ghost",
  size = "icon-sm",
  ...props
}: MessageActionProps) => {
  const button = (
    <Button size={size} type="button" variant={variant} {...props}>
      {children}
      <span className="sr-only">{label || tooltip}</span>
    </Button>
  );

  if (tooltip) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent>
            <p>{tooltip}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return button;
};

type MessageBranchContextType = {
  currentBranch: number;
  totalBranches: number;
  goToPrevious: () => void;
  goToNext: () => void;
  branches: ReactElement[];
  setBranches: (branches: ReactElement[]) => void;
};

const MessageBranchContext = createContext<MessageBranchContextType | null>(
  null
);

const useMessageBranch = () => {
  const context = useContext(MessageBranchContext);

  if (!context) {
    throw new Error(
      "MessageBranch components must be used within MessageBranch"
    );
  }

  return context;
};

export type MessageBranchProps = HTMLAttributes<HTMLDivElement> & {
  defaultBranch?: number;
  onBranchChange?: (branchIndex: number) => void;
};

export const MessageBranch = ({
  defaultBranch = 0,
  onBranchChange,
  className,
  ...props
}: MessageBranchProps) => {
  const [currentBranch, setCurrentBranch] = useState(defaultBranch);
  const [branches, setBranches] = useState<ReactElement[]>([]);

  const handleBranchChange = (newBranch: number) => {
    setCurrentBranch(newBranch);
    onBranchChange?.(newBranch);
  };

  const goToPrevious = () => {
    const newBranch =
      currentBranch > 0 ? currentBranch - 1 : branches.length - 1;
    handleBranchChange(newBranch);
  };

  const goToNext = () => {
    const newBranch =
      currentBranch < branches.length - 1 ? currentBranch + 1 : 0;
    handleBranchChange(newBranch);
  };

  const contextValue: MessageBranchContextType = {
    currentBranch,
    totalBranches: branches.length,
    goToPrevious,
    goToNext,
    branches,
    setBranches,
  };

  return (
    <MessageBranchContext.Provider value={contextValue}>
      <div
        className={cn("grid w-full gap-2 [&>div]:pb-0", className)}
        {...props}
      />
    </MessageBranchContext.Provider>
  );
};

export type MessageBranchContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageBranchContent = ({
  children,
  ...props
}: MessageBranchContentProps) => {
  const { currentBranch, setBranches, branches } = useMessageBranch();
  const childrenArray = Array.isArray(children) ? children : [children];

  // Use useEffect to update branches when they change
  useEffect(() => {
    if (branches.length !== childrenArray.length) {
      setBranches(childrenArray);
    }
  }, [childrenArray, branches, setBranches]);

  return childrenArray.map((branch, index) => (
    <div
      className={cn(
        "grid gap-2 overflow-hidden [&>div]:pb-0",
        index === currentBranch ? "block" : "hidden"
      )}
      key={branch.key}
      {...props}
    >
      {branch}
    </div>
  ));
};

export type MessageBranchSelectorProps = HTMLAttributes<HTMLDivElement> & {
  from: UIMessage["role"];
};

export const MessageBranchSelector = ({
  className,
  from,
  ...props
}: MessageBranchSelectorProps) => {
  const { totalBranches } = useMessageBranch();

  // Don't render if there's only one branch
  if (totalBranches <= 1) {
    return null;
  }

  return (
    <ButtonGroup
      className="[&>*:not(:first-child)]:rounded-l-md [&>*:not(:last-child)]:rounded-r-md"
      orientation="horizontal"
      {...props}
    />
  );
};

export type MessageBranchPreviousProps = ComponentProps<typeof Button>;

export const MessageBranchPrevious = ({
  children,
  ...props
}: MessageBranchPreviousProps) => {
  const { goToPrevious, totalBranches } = useMessageBranch();

  return (
    <Button
      aria-label="Previous branch"
      disabled={totalBranches <= 1}
      onClick={goToPrevious}
      size="icon-sm"
      type="button"
      variant="ghost"
      {...props}
    >
      {children ?? <ChevronLeftIcon size={14} />}
    </Button>
  );
};

export type MessageBranchNextProps = ComponentProps<typeof Button>;

export const MessageBranchNext = ({
  children,
  className,
  ...props
}: MessageBranchNextProps) => {
  const { goToNext, totalBranches } = useMessageBranch();

  return (
    <Button
      aria-label="Next branch"
      disabled={totalBranches <= 1}
      onClick={goToNext}
      size="icon-sm"
      type="button"
      variant="ghost"
      {...props}
    >
      {children ?? <ChevronRightIcon size={14} />}
    </Button>
  );
};

export type MessageBranchPageProps = HTMLAttributes<HTMLSpanElement>;

export const MessageBranchPage = ({
  className,
  ...props
}: MessageBranchPageProps) => {
  const { currentBranch, totalBranches } = useMessageBranch();

  return (
    <ButtonGroupText
      className={cn(
        "border-none bg-transparent text-muted-foreground shadow-none",
        className
      )}
      {...props}
    >
      {currentBranch + 1} of {totalBranches}
    </ButtonGroupText>
  );
};

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

export const MessageResponse = memo(
  ({ className, ...props }: MessageResponseProps) => (
    <Streamdown
      className={cn(
        "size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
        className
      )}
      linkSafety={linkSafetyConfig}
      remarkPlugins={CITATION_REMARK_PLUGINS as any}
      components={SECONDARY_CITATION_COMPONENTS}
      allowedTags={CITATION_ALLOWED_TAGS}
      {...props}
    />
  ),
  (prevProps, nextProps) => prevProps.children === nextProps.children
);

MessageResponse.displayName = "MessageResponse";

export type MessageAttachmentProps = HTMLAttributes<HTMLDivElement> & {
  data: FileUIPart;
  className?: string;
  onRemove?: () => void;
  /** When set, attachment is clickable and opens preview (e.g. PDF/DOCX drawer or new tab). */
  onPreviewClick?: (data: FileUIPart) => void;
};

const MESSAGE_ATTACHMENT_PREVIEW_LIMIT = 3;

function messageFileTypeLabel(filename: string, mediaType?: string): string {
  const name = filename.toLowerCase();
  const type = (mediaType || "").toLowerCase();
  if (name.endsWith(".pdf") || type.includes("pdf")) return "PDF";
  if (name.endsWith(".doc") || name.endsWith(".docx") || type.includes("word")) {
    return "DOC";
  }
  if (name.endsWith(".txt") || type.startsWith("text/")) return "TXT";
  if (name.endsWith(".csv") || type.includes("csv")) return "CSV";
  return "FILE";
}

function MessageFileTypeBadge({
  filename,
  mediaType,
}: {
  filename: string;
  mediaType?: string;
}) {
  const label = messageFileTypeLabel(filename, mediaType);
  return (
    <span
      className={cn(
        "flex size-5 items-center justify-center rounded text-[7px] font-bold leading-none",
        label === "PDF"
          ? "bg-red-500/10 text-red-600 dark:text-red-400"
          : "bg-muted text-muted-foreground"
      )}
    >
      {label}
    </span>
  );
}

export function MessageAttachment({
  data,
  className,
  onRemove,
  onPreviewClick,
  ...props
}: MessageAttachmentProps) {
  const filename = data.filename || "";
  const mediaType =
    data.mediaType?.startsWith("image/") && data.url ? "image" : "file";
  const isImage = mediaType === "image";
  const attachmentLabel = filename || (isImage ? "Image" : "Attachment");

  const content = (
    <>
      {isImage ? (
        <>
          <img
            alt={filename || "attachment"}
            className="size-5 shrink-0 rounded object-cover"
            height={20}
            src={data.url}
            width={20}
          />
          <span className="min-w-0 flex-1 truncate text-left">{attachmentLabel}</span>
          {onRemove && (
            <Button
              aria-label="Remove attachment"
              className="size-5 shrink-0 rounded p-0 opacity-0 transition-opacity hover:bg-accent group-hover:opacity-100 [&>svg]:size-2.5"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              type="button"
              variant="ghost"
            >
              <XIcon />
              <span className="sr-only">Remove</span>
            </Button>
          )}
        </>
      ) : (
        <>
          <MessageFileTypeBadge
            filename={filename}
            mediaType={data.mediaType}
          />
          <span className="min-w-0 flex-1 truncate text-left">{attachmentLabel}</span>
          {onRemove && (
            <Button
              aria-label="Remove attachment"
              className="size-5 shrink-0 rounded p-0 opacity-0 transition-opacity hover:bg-accent group-hover:opacity-100 [&>svg]:size-2.5"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              type="button"
              variant="ghost"
            >
              <XIcon />
              <span className="sr-only">Remove</span>
            </Button>
          )}
        </>
      )}
    </>
  );

  const wrapperClassName = cn(
    "group relative flex h-8 w-48 max-w-[70vw] items-center gap-1.5 overflow-hidden rounded-md border border-border bg-background px-1.5 text-sm font-medium transition-all hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
    onPreviewClick && "cursor-pointer hover:ring-2 hover:ring-primary/20",
    className
  );

  const attachment = onPreviewClick ? (
    <button
      type="button"
      className={wrapperClassName}
      onClick={() => onPreviewClick(data)}
      aria-label={`Preview ${attachmentLabel}`}
      {...(props as HTMLAttributes<HTMLButtonElement>)}
    >
      {content}
    </button>
  ) : (
    <div className={wrapperClassName} {...props}>
      {content}
    </div>
  );

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{attachment}</TooltipTrigger>
        <TooltipContent>
          <p>{attachmentLabel}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export type MessageAttachmentsProps = ComponentProps<"div">;

export function MessageAttachments({
  children,
  className,
  ...props
}: MessageAttachmentsProps) {
  const items = Children.toArray(children);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (items.length <= MESSAGE_ATTACHMENT_PREVIEW_LIMIT) {
      setExpanded(false);
    }
  }, [items.length]);

  if (!items.length) {
    return null;
  }

  const hiddenCount = Math.max(
    0,
    items.length - MESSAGE_ATTACHMENT_PREVIEW_LIMIT
  );
  const visibleItems = expanded
    ? items
    : items.slice(0, MESSAGE_ATTACHMENT_PREVIEW_LIMIT);

  return (
    <div
      className={cn(
        "ml-auto flex w-fit max-w-full flex-wrap items-center justify-end gap-2",
        className
      )}
      {...props}
    >
      {visibleItems}
      {hiddenCount > 0 && (
        <Button
          className="h-8 rounded-md border border-border px-2.5 text-sm font-medium"
          onClick={() => setExpanded((value) => !value)}
          type="button"
          variant="ghost"
        >
          {expanded ? "Show less" : `+${hiddenCount}`}
        </Button>
      )}
    </div>
  );
}

export type MessageToolbarProps = ComponentProps<"div">;

export const MessageToolbar = ({
  className,
  children,
  ...props
}: MessageToolbarProps) => (
  <div
    className={cn(
      "mt-4 flex w-full items-center justify-between gap-4",
      className
    )}
    {...props}
  >
    {children}
  </div>
);
