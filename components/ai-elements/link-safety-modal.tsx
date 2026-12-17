"use client";

/**
 * Portaled link-safety confirmation modal for Streamdown.
 *
 * Streamdown's BUILT-IN link-safety modal renders its overlay (`<div
 * className="fixed inset-0 …">`) INLINE inside the `<a>` it wraps — and that
 * `<a>` sits inside a markdown `<p>`. `<div>`/`<p>` cannot nest in HTML, which
 * throws a React hydration error the moment an answer contains a link (e.g. a
 * CourtListener/Indian Kanoon citation). See:
 * https://nextjs.org/docs/messages/react-hydration-error
 *
 * Streamdown accepts a custom `renderModal` (LinkSafetyConfig.renderModal). By
 * rendering the SAME modal through createPortal(document.body), the overlay is
 * hoisted out of the `<p>` subtree entirely — valid HTML, no hydration error,
 * and the click-to-confirm-external-link behavior is preserved.
 *
 * The UI mirrors streamdown's default modal (copy-link + confirm + cancel) so
 * the look is unchanged; only the DOM location differs.
 */
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { LinkSafetyModalProps } from "streamdown";

export function LinkSafetyModal({ url, isOpen, onClose, onConfirm }: LinkSafetyModalProps) {
  const [copied, setCopied] = useState(false);

  // Escape to dismiss + lock body scroll while open (matches the default modal).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable */
    }
  }, [url]);

  const confirm = useCallback(() => {
    onConfirm();
    onClose();
  }, [onConfirm, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/50 backdrop-blur-sm"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
      role="button"
      tabIndex={0}
    >
      <div
        className="relative mx-4 flex w-full max-w-md flex-col gap-4 rounded-xl border bg-background p-6 shadow-lg"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        role="presentation"
      >
        <button
          className="absolute top-4 right-4 rounded-md p-1 text-muted-foreground transition-all hover:bg-muted hover:text-foreground"
          onClick={onClose}
          title="Close"
          type="button"
        >
          <XIcon size={16} />
        </button>
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 font-semibold text-lg">
            <ExternalLinkIcon size={20} />
            <span>Open external link</span>
          </div>
          <p className="text-muted-foreground text-sm">
            This link will open in a new tab. Confirm you want to leave the app.
          </p>
        </div>
        <div
          className={cn(
            "break-all rounded-md bg-muted p-3 font-mono text-sm",
            url.length > 100 && "max-h-32 overflow-y-auto",
          )}
        >
          {url}
        </div>
        <div className="flex gap-2">
          <button
            className="flex flex-1 items-center justify-center gap-2 rounded-md border bg-background px-4 py-2 font-medium text-sm transition-all hover:bg-muted"
            onClick={copy}
            type="button"
          >
            {copied ? (
              <>
                <CheckIcon size={14} />
                <span>Copied</span>
              </>
            ) : (
              <>
                <CopyIcon size={14} />
                <span>Copy link</span>
              </>
            )}
          </button>
          <button
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground text-sm transition-all hover:bg-primary/90"
            onClick={confirm}
            type="button"
          >
            <ExternalLinkIcon size={14} />
            <span>Open link</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The `linkSafety` config to pass to every <Streamdown> instance. Keeps link-
 * safety ON (the confirm-before-leaving behavior) but routes the modal through
 * a portal so it never nests inside a markdown `<p>`.
 */
export const linkSafetyConfig = {
  enabled: true,
  renderModal: (props: LinkSafetyModalProps) => <LinkSafetyModal {...props} />,
};