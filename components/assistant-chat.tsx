'use client';
import { useRouter } from 'next/navigation';
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';
import {
  Message,
  MessageContent,
  MessageResponse,
  MessageActions,
  MessageAction,
  MessageAttachment,
  MessageAttachments,
} from '@/components/ai-elements/message';
import {
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuItem,
  PromptInputActionMenuTrigger,
  PromptInputAttachment,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputButton,
  PromptInputHeader,
  type PromptInputMessage,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputFooter,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input';
import { useState, useMemo, useRef, useEffect, useCallback, createContext, useContext, type ReactNode } from 'react';
import { useChat, type UIMessage } from '@ai-sdk/react';
import { DefaultChatTransport, type ToolUIPart, type FileUIPart } from 'ai';
import { buildAttachmentFileParts, filePartsToAttachedDocs } from '@/lib/chat-attachment-parts';
import { CopyIcon, GlobeIcon, RefreshCcwIcon, FileTextIcon, FolderOpen, RefreshCw, Folder, ChevronRight, Home, ChevronDown, Sparkles, Loader2Icon, SquareIcon, ArrowRightIcon, WrenchIcon, AlertCircle, BrainIcon, Download, Eye, PencilIcon, XIcon, CheckIcon, SendIcon, WorkflowIcon, MicIcon, ListChecks, HistoryIcon, Plus, UserPlus, MoreHorizontal, PenLine, MailIcon, CalendarIcon, HardDriveIcon, TableIcon, VideoIcon, Scale, Check, Gauge } from 'lucide-react';
import { marked } from 'marked';
import { generateJSON, generateText } from '@tiptap/core';
import { getEditorExtensions } from '@/components/editor/extensions';
import { deriveSnippet } from '@/components/editor/use-editor-doc';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useDocumentViewer, useViewerState, type ViewerDoc } from '@/components/document-viewer';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { AssistantArtifactPanel, type AssistantArtifact } from '@/components/assistant-artifact-panel';
import { useMediaQuery } from '@/hooks/use-breakpoint';
import {
  Source,
  Sources,
  SourcesContent,
  SourcesTrigger,
} from '@/components/ai-elements/sources';
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from '@/components/ai-elements/reasoning';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { useHeaderTitle, useHeaderActions } from '@/components/header-actions';
import { CollaborationDialog } from '@/components/collaboration-dialog';
import pb, { dataHelpers } from '@/lib/pocketbase';
import { useChatPresence } from '@/lib/presence';
import { findActiveRun, findLatestRun, resumeRun, cancelActiveRun, runToAssistantParts, isRunTerminal, type ResumeHandle } from '@/lib/agent-run-resume';
import { cn } from '@/lib/utils';
import { Streamdown } from 'streamdown';
import { linkSafetyConfig } from '@/components/ai-elements/link-safety-modal';
import {
  buildCitationComponents,
  CITATION_ALLOWED_TAGS,
  CITATION_REMARK_PLUGINS,
  SECONDARY_CITATION_COMPONENTS,
} from '@/lib/citations/streamdown-citations';
import { extractCitationUrls } from '@/lib/citations/remark-inline-citations';
import { sourceLabel } from '@/lib/citations/source-labels';
import { useCase } from '@/components/case-context';
import { useUser } from '@/components/user-context';
import { useCapabilities } from '@/components/capabilities-context';
import { toast } from 'sonner';
import { approveDocument, getDocumentApprovalStatus } from '@/lib/collaboration-access';
import { dedupeConnectorActionsForCards } from '@/lib/connectors/connector-action-card-dedupe';
import { ACCEPTABLE_FILE_ACCEPT } from '@/lib/acceptable-file-types';
import {
  uploadChatAttachments,
  validateAttachments,
  filesFromAttachments,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from '@/lib/chat-attachment-upload';
import { WorkflowSelectorDialog, type WorkflowTemplateItem } from '@/components/workflow-selector-dialog';
import { VoiceRecordingBar, type VoiceControls } from '@/components/assistant-voice-input';
import { type ActiveWorkflow } from '@/components/workflow-progress-banner';
import {
  PlanApprovalCard,
  PlanWritingCard,
  PlanProgress,
  type PlanData,
  type TodoStatus,
} from '@/components/plan-approval-card';
import {
  ConnectorActionApprovalCard,
  type ConnectorActionCardStatus,
  type ConnectorActionData,
} from '@/components/connector-action-approval-card';
import {
  Context,
  ContextTrigger,
  ContextContent,
  ContextContentHeader,
  ContextContentBody,
  ContextContentFooter,
  ContextInputUsage,
  ContextOutputUsage,
  ContextReasoningUsage,
  ContextCacheUsage,
} from '@/components/ai-elements/context';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';


/** Human-readable labels for sub-agent tools */
const AGENT_LABELS: Record<string, string> = {
  litigation: 'Litigation Specialist',
  immigration: 'Immigration Specialist',
  forensics: 'Forensics Specialist',
  corporate: 'Corporate Specialist',
  compliance: 'Compliance Specialist',
  personal_injury: 'Personal Injury Specialist',
  // Read-only research subagents (context isolation): the agent delegates a
  // read-heavy lookup, the subagent returns a concise briefing.
  case_file_research: 'Case File Researcher',
  case_law_research: 'Case Law Researcher',
  case_law_research_in: 'Indian Case Law Researcher',
  web_research: 'Web Researcher',
};

// Starter prompts shown on the empty/new-chat screen. Clicking one drops it into
// the composer so the user can edit or send it.
const EMPTY_SUGGESTIONS: Array<{ label: string; prompt: string; icon: typeof FolderOpen }> = [
  {
    label: 'Summarize the case vault',
    prompt: 'Summarize the key documents in this case vault and list the main legal issues across them.',
    icon: FolderOpen,
  },
  {
    label: 'Search recent case law',
    prompt: 'Search recent case law relevant to this matter and summarize the most on-point decisions.',
    icon: GlobeIcon,
  },
  {
    label: 'Draft a document',
    prompt: 'Help me draft a legal document for this case — ask me the type and the key details first.',
    icon: FileTextIcon,
  },
  {
    label: 'Plan the next steps',
    prompt: 'Propose a step-by-step plan to move this case forward based on what we have so far.',
    icon: ListChecks,
  },
];

// --- Tool display helpers for professional ChatGPT-like rendering ---

function truncateText(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str;
  return str.substring(0, maxLen) + '\u2026';
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace('www.', '');
  } catch {
    return url;
  }
}

function getToolDisplayInfo(toolPart: ToolUIPart): { label: string; Icon: typeof GlobeIcon } {
  const toolName = (toolPart.type as string).replace('tool-', '');
  const input = toolPart.input as Record<string, unknown> | undefined;

  // Sub-agent tool calls
  if (toolName.endsWith('_agent')) {
    const agentId = toolName.replace(/_agent$/, '');
    const label = AGENT_LABELS[agentId] || `${agentId} specialist`;
    return { label: `Consulted ${label}`, Icon: BrainIcon };
  }

  // Connector tools (Settings > Connectors) — the agent acting on the user's own
  // Gmail/Calendar/Meet/Drive/Sheets/Outlook. These must be matched BEFORE the
  // generic `includes('search')` / `includes('read')` catch-alls below, or
  // "gmail_search_messages" renders as a web search and "drive_read_file" as a
  // case document — both actively misleading about where the data came from.
  const CONNECTOR_TOOL_LABELS: Record<string, { label: string; Icon: typeof GlobeIcon }> = {
    gmail_search_messages: { label: 'Searched Gmail', Icon: MailIcon },
    gmail_read_message: { label: 'Read an email', Icon: MailIcon },
    gmail_send_message: { label: 'Sent an email', Icon: SendIcon },
    gmail_create_draft: { label: 'Saved an email draft', Icon: MailIcon },
    calendar_list_events: { label: 'Checked Google Calendar', Icon: CalendarIcon },
    calendar_create_event: { label: 'Added a calendar event', Icon: CalendarIcon },
    calendar_delete_event: { label: 'Removed a calendar event', Icon: CalendarIcon },
    create_meet_space: { label: 'Created a Meet link', Icon: VideoIcon },
    drive_search_files: { label: 'Searched Google Drive', Icon: HardDriveIcon },
    drive_read_file: { label: 'Read a Drive file', Icon: HardDriveIcon },
    sheets_read_range: { label: 'Read a Google Sheet', Icon: TableIcon },
    sheets_append_rows: { label: 'Updated a Google Sheet', Icon: TableIcon },
    outlook_search_messages: { label: 'Searched Outlook', Icon: MailIcon },
    outlook_read_message: { label: 'Read an email', Icon: MailIcon },
    outlook_send_message: { label: 'Sent an email', Icon: SendIcon },
    outlook_list_events: { label: 'Checked Outlook Calendar', Icon: CalendarIcon },
    outlook_create_event: { label: 'Added a calendar event', Icon: CalendarIcon },
  };
  const connectorLabel = CONNECTOR_TOOL_LABELS[toolName];
  if (connectorLabel) {
    const query = (input?.query || '') as string;
    return {
      label: query ? `${connectorLabel.label} for "${truncateText(query, 45)}"` : connectorLabel.label,
      Icon: connectorLabel.Icon,
    };
  }

  if (toolName === 'google_search' || toolName === 'googleSearch' || toolName === 'web_search' || toolName.includes('search')) {
    const query = (input?.query || input?.q || '') as string;
    return {
      label: query ? `Searched "${truncateText(query, 60)}"` : 'Searched the web',
      Icon: GlobeIcon,
    };
  }

  if (toolName === 'save_to_vault' || toolName === 'generate_document') {
    return { label: 'Created document', Icon: FileTextIcon };
  }

  // CourtListener case-law tools — label them as legal research, not web search,
  // so it's clear the agent is grounding in real authority (not a web snippet).
  if (toolName === 'search_case_law') {
    const queries = (input?.queries as string[] | undefined) || [];
    const q = queries[0] || (input?.query as string) || '';
    return { label: q ? `Searched case law "${truncateText(q, 50)}"` : 'Searched case law', Icon: GlobeIcon };
  }
  if (toolName === 'get_case_law_opinion') {
    return { label: 'Read a court opinion', Icon: FileTextIcon };
  }
  if (toolName === 'lookup_citations') {
    return { label: 'Verified citations', Icon: FileTextIcon };
  }

  // Document authoring runs on python-docx under the hood: the agent writes a
  // build script (Write), edits it (Edit), and runs it (bash). Lawyers shouldn't
  // see "Used bash" / "writing python script" — surface it as drafting work.
  if (
    toolName === 'bash' || toolName === 'Bash' ||
    toolName === 'Write' || toolName === 'write_file' ||
    toolName === 'Edit' || toolName === 'str_replace' || toolName === 'str_replace_editor'
  ) {
    return { label: 'Working on your request', Icon: PencilIcon };
  }

  if (toolName.includes('file') || toolName.includes('document') || toolName.includes('read') || toolName.includes('upload')) {
    const fileName = (input?.filename || input?.file_name || input?.path || '') as string;
    return {
      label: fileName ? `Analyzed "${truncateText(fileName, 40)}"` : 'Analyzed document',
      Icon: FileTextIcon,
    };
  }

  if (toolName.includes('generate') || toolName.includes('create') || toolName.includes('write')) {
    const cleanName = toolName.replace(/_/g, ' ');
    return { label: `Generated ${cleanName}`, Icon: Sparkles };
  }

  const humanName = toolName.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').toLowerCase().trim();
  return { label: `Used ${humanName}`, Icon: WrenchIcon };
}

function getToolSummary(toolPart: ToolUIPart): ReactNode {
  if (toolPart.state === 'output-error') {
    return <span className="text-red-500">{toolPart.errorText || 'An error occurred during execution'}</span>;
  }

  const toolName = (toolPart.type as string).replace('tool-', '');
  const output = toolPart.output as Record<string, unknown> | unknown[] | string | undefined;

  // Handle document output (save_to_vault — agent built the .docx, then saved it;
  // save_document_edits — agent redlined an existing one and saved a new version).
  if (
    (toolName === 'save_to_vault' ||
      toolName === 'generate_document' ||
      toolName === 'save_document_edits') &&
    output
  ) {
    try {
      const parsed = typeof output === 'string' ? JSON.parse(output) : output;
      if (parsed.status === 'success' && parsed.document) {
        return <DocumentFileCard document={parsed.document} />;
      }
      if (parsed.status === 'error') {
        return <span className="text-red-500">{parsed.message || 'Document generation failed'}</span>;
      }
    } catch {
      // Fall through to default
    }
  }

  if (toolName.includes('search') && output) {
    if (Array.isArray(output)) return `Found ${output.length} results`;
    if (output && typeof output === 'object' && 'results' in output && Array.isArray((output as Record<string, unknown>).results)) {
      return `Found ${((output as Record<string, unknown>).results as unknown[]).length} results`;
    }
  }

  return 'Completed successfully';
}

// --- Artifact panel routing --------------------------------------------
//
// On lg+ viewports, in-chat document previews (file cards, attachments) open
// in the side-by-side artifact panel instead of the full-screen overlay; on
// smaller viewports they keep opening the overlay. `DocumentFileCard` lives
// outside the main `Assistant` component (it's rendered from the standalone
// `getToolSummary` function), so it reaches the decision via this context
// rather than props. Falls back to the overlay if used without a provider.
type GeneratedDocumentCard = {
  title: string;
  id: string;
  url: string;
  filename: string;
  contentType: string;
  size: number;
  sizeLabel: string;
  approved?: boolean;
  requiresReviewBeforeDocusign?: boolean;
  /** Set by save_document_edits: the document this edit was derived from. */
  sourceDocumentId?: string;
};

const ArtifactRoutingContext = createContext<{
  openDoc: (doc: ViewerDoc) => void;
  /** Key (id, else url) of the document the side panel is showing, if any. */
  openDocKey?: string;
  /** Called after a DocuSign-ready generated document is approved in the vault. */
  onDocusignDocumentApproved?: (document: GeneratedDocumentCard) => Promise<void>;
  /** True while LISA is still generating, resuming, reconnecting, or submitting. */
  docusignActionBusy?: boolean;
} | null>(null);

// --- Document file card for generated documents ---

interface DocumentFileCardProps {
  document: GeneratedDocumentCard;
}

function DocumentFileCard({ document }: DocumentFileCardProps) {
  const viewer = useDocumentViewer();
  const routing = useContext(ArtifactRoutingContext);
  const openDoc = routing?.openDoc ?? viewer.open;
  const docusignActionBusy = Boolean(routing?.docusignActionBusy);
  const viewerState = useViewerState();
  const followedRef = useRef<string | null>(null);

  // If the reader is watching the very document this edit came from (or an
  // earlier version of the result), re-point the panel at the new version.
  // Editing wrote to a different vault record, so without this the panel sat on
  // the pre-edit text and the redline looked like it had never been applied.
  //
  // Deliberately scoped to a panel that ALREADY shows the relevant document: on
  // a page reload every historical card mounts at once, and opening from those
  // would hijack the panel. A fresh load has nothing open, so nothing fires.
  //
  // Two places a document can be on screen: the artifact side panel (lg+
  // viewports, chat-local state reached through the routing context) and the
  // full-screen viewer overlay (smaller viewports). Check BOTH — checking only
  // the overlay meant this never fired on a desktop, which is exactly where the
  // panel sits open beside the chat.
  const panelKey = routing?.openDocKey;
  const openTabKeys = viewerState.tabs.map((t) => t.id ?? t.url).join(' ');
  const continueAfterApproval = routing?.onDocusignDocumentApproved;
  useEffect(() => {
    const keys = new Set<string>();
    if (viewerState.isOpen) for (const k of openTabKeys.split(' ')) if (k) keys.add(k);
    if (panelKey) keys.add(panelKey);
    if (keys.size === 0) return;
    const watching =
      (document.sourceDocumentId && keys.has(document.sourceDocumentId)) || keys.has(document.id);
    if (!watching) return;
    // One follow per revision — `url` carries the version stamp, so a later save
    // re-arms this while a re-render does not.
    if (followedRef.current === document.url) return;
    followedRef.current = document.url;
    openDoc({
      id: document.id,
      name: document.filename,
      url: document.url,
      fileType: document.contentType,
    });
  }, [
    viewerState.isOpen,
    openTabKeys,
    panelKey,
    document.id,
    document.url,
    document.filename,
    document.contentType,
    document.sourceDocumentId,
    openDoc,
  ]);

  const [reviewApproved, setReviewApproved] = useState(Boolean(document.approved));
  const [reviewBusy, setReviewBusy] = useState(false);
  const [continueBusy, setContinueBusy] = useState(false);
  const [routingRequested, setRoutingRequested] = useState(false);

  useEffect(() => {
    if (document.approved) setReviewApproved(true);
  }, [document.approved]);

  // `document.approved` is a snapshot frozen at generation time inside the
  // stored chat message — it never reflects an approval clicked later, so a
  // reload of this same conversation re-mounts the card with the stale
  // pre-approval value. Reconcile against the vault's live status once so a
  // previously-approved document doesn't ask for approval again.
  useEffect(() => {
    if (!document.requiresReviewBeforeDocusign || document.approved) return;
    let cancelled = false;
    (async () => {
      const approved = await getDocumentApprovalStatus(document.id);
      if (!cancelled && approved) setReviewApproved(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [document.id, document.requiresReviewBeforeDocusign, document.approved]);

  const proceedToDocusign = async (): Promise<boolean> => {
    if (docusignActionBusy) {
      toast.info('LISA is still working. Wait for this response to finish, then continue.');
      return false;
    }
    if (!continueAfterApproval) {
      toast.info('Document approved. Ask LISA to proceed with DocuSign routing.');
      return false;
    }
    setContinueBusy(true);
    try {
      await continueAfterApproval(document);
      setRoutingRequested(true);
      toast.message('Preparing DocuSign confirmation...');
      return true;
    } catch (error) {
      console.error('Failed to continue DocuSign routing:', error);
      toast.error(error instanceof Error ? error.message : 'Could not continue to DocuSign');
      return false;
    } finally {
      setContinueBusy(false);
    }
  };

  const approveForDocusign = async () => {
    if (docusignActionBusy) {
      toast.info('LISA is still working. Wait for this response to finish, then approve.');
      return;
    }
    setReviewBusy(true);
    try {
      const ok = await approveDocument(document.id);
      if (!ok) throw new Error('Approval failed');
      setReviewApproved(true);
      toast.success('Document approved for DocuSign');
      await proceedToDocusign();
    } catch (error) {
      console.error('Failed to approve document for DocuSign:', error);
      toast.error('Could not approve document for DocuSign');
    } finally {
      setReviewBusy(false);
    }
  };

  return (
    <div className="w-full max-w-sm rounded-lg border bg-card p-3">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950">
          <FileTextIcon className="h-5 w-5 text-blue-600 dark:text-blue-400" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{document.filename}</p>
          <p className="text-xs text-muted-foreground">{document.sizeLabel} &middot; {document.contentType.includes('pdf') ? 'PDF' : 'DOCX'}</p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          <button
            onClick={() =>
              openDoc({
                id: document.id,
                name: document.filename,
                url: document.url,
                fileType: document.contentType,
              })
            }
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Preview"
          >
            <Eye className="h-4 w-4" />
          </button>
          <a
            href={document.url}
            download={document.filename}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="Download"
          >
            <Download className="h-4 w-4" />
          </a>
        </div>
      </div>
      {document.requiresReviewBeforeDocusign && (
        <div
          className={cn(
            'mt-3 rounded-md border p-2.5 text-xs',
            reviewApproved
              ? 'bg-emerald-50 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100'
              : 'bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100',
          )}
        >
          <p className="font-medium">{reviewApproved ? 'Approved for DocuSign' : 'Review required before DocuSign'}</p>
          <p className="mt-1 leading-4">
            {reviewApproved
              ? routingRequested
                ? 'The assistant is preparing the DocuSign send confirmation.'
                : 'This document is approved. Proceed to generate the DocuSign send confirmation.'
              : 'Preview the document layout and fields. DocuSign routing is blocked until you approve this document.'}
          </p>
          {!reviewApproved ? (
            <button
              type="button"
              disabled={reviewBusy || docusignActionBusy}
              onClick={() => void approveForDocusign()}
              className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-md bg-amber-600 px-2.5 text-xs font-medium text-white transition-colors hover:bg-amber-700 disabled:opacity-60"
            >
              {reviewBusy ? <Loader2Icon className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Approve for DocuSign
            </button>
          ) : !routingRequested ? (
            <button
              type="button"
              disabled={continueBusy || docusignActionBusy}
              onClick={() => void proceedToDocusign()}
              className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 text-xs font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
            >
              {continueBusy ? <Loader2Icon className="h-3.5 w-3.5 animate-spin" /> : <SendIcon className="h-3.5 w-3.5" />}
              Proceed to DocuSign
            </button>
          ) : (
            <span className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-md border border-emerald-600/30 px-2.5 text-xs font-medium">
              <Check className="h-3.5 w-3.5" />
              Routing requested
            </span>
          )}
        </div>
      )}
    </div>
  );
}

// --- Auto-scrolling container for streaming content ---

function AutoScrollDiv({ children, className, active }: { children: React.ReactNode; className?: string; active?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  });
  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}

// --- Agent activity timeline (Legora-style) -------------------------------
//
// Renders the model's reasoning + tool calls as one clean, minimal vertical
// list. Live during streaming (expanded so the user watches progress), then —
// once the answer lands — auto-folded into a single summary line they can
// reopen on demand. Deliverables (document/file cards) are deliberately
// rendered OUTSIDE this panel so they stay visible after it collapses.

// Tools whose result is a document the user should be able to open. save_document_edits
// belongs here for the same reason the other two do: it returns a real vault record.
// Without it an agent edit produced a file the user was told about but had no way to
// reach from the conversation.
const DOC_TOOLS = new Set(['save_to_vault', 'generate_document', 'save_document_edits']);
// Doc-authoring scaffolding (python-docx build script). Surfaced to the user as
// generic "drafting" — never as raw steps when a drafting shimmer is showing.
const DRAFT_TOOLS = new Set([
  'bash', 'Bash', 'Write', 'write_file', 'Edit', 'str_replace', 'str_replace_editor',
]);

function rawToolName(toolPart: ToolUIPart): string {
  return (toolPart.type as string).replace('tool-', '');
}
function isDocTool(toolPart: ToolUIPart): boolean {
  return DOC_TOOLS.has(rawToolName(toolPart));
}
function isDraftTool(toolPart: ToolUIPart): boolean {
  return DRAFT_TOOLS.has(rawToolName(toolPart));
}
// The plan-proposal tool and the SDK's native todo tracker render as their own
// cards (PlanApprovalCard / PlanProgress), so they're pulled OUT of the activity
// timeline rather than shown as raw step chips. This SDK version tracks todos with
// incremental TaskCreate/TaskUpdate calls (older builds used a single TodoWrite).
function isPlanTool(toolPart: ToolUIPart): boolean {
  return rawToolName(toolPart) === 'present_plan';
}
function isConnectorRequestTool(toolPart: ToolUIPart): boolean {
  return rawToolName(toolPart) === 'request_connected_service_action';
}
function isTodoTool(toolPart: ToolUIPart): boolean {
  const n = rawToolName(toolPart);
  return n === 'TaskCreate' || n === 'TaskUpdate' || n === 'TodoWrite';
}

interface DisplayStep {
  key: string;
  label: string;
  Icon: typeof GlobeIcon;
  state: ToolUIPart['state'];
  isAgent: boolean;
  toolPart: ToolUIPart;
  count: number;
}

/** Build the visible step list: drop document tools (rendered as cards), and
 *  collapse runs of identical actions (e.g. repeated drafting writes) into one
 *  row with a count, so the timeline reads as distinct actions. */
function buildDisplaySteps(toolParts: ToolUIPart[]): DisplayStep[] {
  const steps: DisplayStep[] = [];
  toolParts.forEach((tp, idx) => {
    if (isDocTool(tp) || isPlanTool(tp) || isConnectorRequestTool(tp) || isTodoTool(tp)) return;
    const isAgent = rawToolName(tp).endsWith('_agent');
    const { label, Icon } = getToolDisplayInfo(tp);
    const prev = steps[steps.length - 1];
    if (prev && !isAgent && !prev.isAgent && prev.label === label) {
      prev.count += 1;
      prev.state = tp.state;
      prev.toolPart = tp;
      return;
    }
    steps.push({ key: `${idx}-${rawToolName(tp)}`, label, Icon, state: tp.state, isAgent, toolPart: tp, count: 1 });
  });
  return steps;
}

function stepStatus(state: ToolUIPart['state']): 'error' | 'active' | 'done' {
  if (state === 'output-error') return 'error';
  if (state === 'input-streaming' || state === 'input-available' || state === 'approval-requested') return 'active';
  return 'done';
}

/** One non-agent tool step row. */
function StepRow({ step }: { step: DisplayStep }) {
  const status = stepStatus(step.state);
  return (
    <div className="flex items-center gap-2.5 py-[3px]">
      <span className="flex h-4 w-4 items-center justify-center shrink-0">
        {status === 'error' ? (
          <AlertCircle className="h-3.5 w-3.5 text-red-500/70" />
        ) : status === 'active' ? (
          <Loader2Icon className="h-3.5 w-3.5 animate-spin text-muted-foreground/50" />
        ) : (
          <step.Icon className="h-3.5 w-3.5 text-muted-foreground/45" />
        )}
      </span>
      <span className={cn(
        "text-[13px] leading-5 truncate",
        status === 'error' ? "text-red-500/80" : status === 'active' ? "text-foreground/80" : "text-muted-foreground/70"
      )}>
        {status === 'active' ? <Shimmer duration={1.5}>{step.label}</Shimmer> : step.label}
        {step.count > 1 && <span className="text-muted-foreground/40"> · {step.count}</span>}
      </span>
    </div>
  );
}

/** Expandable sub-agent step row — reveals the specialist's notes + sources. */
function AgentStepRow({ step }: { step: DisplayStep }) {
  const agentId = rawToolName(step.toolPart).replace(/_agent$/, '');
  const agentLabel = AGENT_LABELS[agentId] || agentId;
  const output = step.toolPart.output as any;
  const outputParts = output?.parts || [];
  const subText = outputParts.filter((p: any) => p.type === 'text' && p.text?.trim());
  const subSources = outputParts.filter((p: any) => p.type === 'source-url' && p.url);
  const hasOutput = subText.length > 0 || subSources.length > 0;

  if (!hasOutput) {
    return (
      <div className="flex items-center gap-2.5 py-[3px]">
        <span className="flex h-4 w-4 items-center justify-center shrink-0">
          <BrainIcon className="h-3.5 w-3.5 text-muted-foreground/45" />
        </span>
        <span className="text-[13px] leading-5 text-muted-foreground/70 truncate">Consulted {agentLabel}</span>
      </div>
    );
  }

  return (
    <Collapsible>
      <CollapsibleTrigger className="group/agent flex w-full items-center gap-2.5 py-[3px] text-left">
        <span className="flex h-4 w-4 items-center justify-center shrink-0">
          <BrainIcon className="h-3.5 w-3.5 text-muted-foreground/45" />
        </span>
        <span className="flex-1 truncate text-[13px] leading-5 text-muted-foreground/70">Consulted {agentLabel}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground/40 transition-transform group-data-[state=open]/agent:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="activity-content">
        <div className="ml-[26px] mt-0.5 mb-1 max-h-[220px] overflow-y-auto border-l border-border/40 pl-3 text-[12px] leading-[1.5] text-muted-foreground/70 [&_*]:!text-[12px] [&_*]:!leading-[1.5] [&_li]:!my-0 [&_ol]:!my-1 [&_p]:!my-1 [&_strong]:!text-foreground/80 [&_ul]:!my-1">
          {subText.map((tp: any, ti: number) => (
            <Streamdown key={ti} mode="static" linkSafety={linkSafetyConfig} remarkPlugins={CITATION_REMARK_PLUGINS as any} components={SECONDARY_CITATION_COMPONENTS} allowedTags={CITATION_ALLOWED_TAGS}>{tp.text}</Streamdown>
          ))}
          {subSources.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {subSources.map((s: any, si: number) => (
                <a
                  key={si}
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground/70 transition-colors hover:text-foreground"
                >
                  <GlobeIcon className="h-2.5 w-2.5 shrink-0" />
                  <span className="max-w-[160px] truncate">{sourceLabel(s.url)}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The reasoning + step rows, on a subtle left rail. Shared by the live
 *  (streaming) view and the collapsed summary's expanded content. */
function ActivityTimeline({ messageId, steps, reasoningParts }: {
  messageId: string;
  steps: DisplayStep[];
  reasoningParts: Array<{ text: string }>;
}) {
  // Merge all reasoning segments into ONE "Thought process" row — six identical
  // "Thought for a few seconds" entries read as noise. One place to expand the
  // full thinking is cleaner.
  const reasoningText = reasoningParts
    .map((p) => p.text?.trim())
    .filter(Boolean)
    .join('\n\n');

  return (
    <div className="ml-1 space-y-0.5 border-l border-border/40 pl-3">
      {reasoningText && (
        <Reasoning
          key={`${messageId}-reasoning`}
          className="w-full !mb-0"
          isStreaming={false}
          defaultOpen={false}
        >
          <ReasoningTrigger
            className="py-[3px] !gap-2 !text-[13px] !text-muted-foreground/70 [&>svg:first-child]:!size-3.5"
            getThinkingMessage={() => <span>Thought process</span>}
          />
          <ReasoningContent className="!mt-1 ml-1 border-l border-border/40 pl-3 !text-[12px] text-muted-foreground/70">
            {reasoningText}
          </ReasoningContent>
        </Reasoning>
      )}
      {steps.map((step) =>
        step.isAgent ? <AgentStepRow key={step.key} step={step} /> : <StepRow key={step.key} step={step} />
      )}
    </div>
  );
}

/** One-line summary of what the agent did, shown on the collapsed trigger. */
function activitySummary(steps: DisplayStep[], hasReasoning: boolean): string {
  const agentCount = steps.filter((s) => s.isAgent).length;
  const toolActions = steps.filter((s) => !s.isAgent).reduce((n, s) => n + s.count, 0);
  const segs: string[] = [];
  if (agentCount > 0) segs.push(`Consulted ${agentCount} specialist${agentCount > 1 ? 's' : ''}`);
  if (toolActions > 0) segs.push(`${toolActions} step${toolActions > 1 ? 's' : ''}`);
  if (segs.length === 0) return hasReasoning ? 'Reasoning' : 'Details';
  return segs.join(' · ');
}

/** Post-stream, auto-collapsed activity panel. Closed by default once the
 *  answer is in — the user can reopen it to inspect the reasoning + steps. */
function AgentActivityPanel({ messageId, steps, reasoningParts }: {
  messageId: string;
  steps: DisplayStep[];
  reasoningParts: Array<{ text: string }>;
}) {
  const hasReasoning = reasoningParts.length > 0;
  const summary = activitySummary(steps, hasReasoning);
  return (
    <Collapsible defaultOpen={false} className="-ml-1.5 mb-3">
      <CollapsibleTrigger className="group/act flex items-center gap-1.5 rounded-md px-1.5 py-1 text-muted-foreground/60 transition-colors hover:bg-muted/40 hover:text-foreground">
        <ChevronRight className="h-3.5 w-3.5 transition-transform group-data-[state=open]/act:rotate-90" />
        {hasReasoning ? <BrainIcon className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
        <span className="text-[13px] font-medium">{summary}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="activity-content">
        <div className="pb-1 pl-1 pt-2">
          <ActivityTimeline messageId={messageId} steps={steps} reasoningParts={reasoningParts} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Deliverable cards (generated documents). Rendered OUTSIDE the collapsible
 *  so a produced file stays in view after the activity panel folds away. */
function DocumentCards({ toolParts }: { toolParts: ToolUIPart[] }) {
  const docParts = toolParts.filter(
    (tp) => isDocTool(tp) && (tp.state === 'output-available' || !!(tp as any).output),
  );
  if (docParts.length === 0) return null;

  // One card per document, showing its latest revision. A single edit request can
  // save several times (the agent verifies its own work and re-saves), and every
  // save used to stack another identical-looking card — three cards for one file
  // reads as three deliverables. Later parts win, so the newest bytes are what the
  // card links to. Parts with no readable document id keep their own slot.
  const latestByDoc = new Map<string, { part: ToolUIPart; index: number }>();
  docParts.forEach((tp, index) => {
    let id = '';
    try {
      const raw = (tp as any).output;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      id = parsed?.document?.id ?? '';
    } catch {
      id = '';
    }
    latestByDoc.set(id || `part-${index}`, { part: tp, index });
  });

  const deduped = [...latestByDoc.values()].sort((a, b) => a.index - b.index);

  return (
    <div className="my-3 flex flex-col gap-2">
      {deduped.map(({ part, index }) => (
        <div key={`${rawToolName(part)}-${index}`}>{getToolSummary(part)}</div>
      ))}
    </div>
  );
}

/** Parse a present_plan tool part into PlanData (output is preferred; input is the fallback). */
function parsePlan(tp: ToolUIPart): PlanData | null {
  const fromOutput = (() => {
    const out = (tp as any).output;
    if (!out) return null;
    try {
      const parsed = typeof out === 'string' ? JSON.parse(out) : out;
      return parsed?.plan ?? (parsed?.title && parsed?.todos ? parsed : null);
    } catch {
      return null;
    }
  })();
  const plan = fromOutput || ((tp as any).input as PlanData | undefined);
  if (!plan || !Array.isArray(plan.todos) || !plan.title) return null;
  return { title: plan.title, summary: plan.summary || '', todos: plan.todos };
}

/**
 * Reconstruct the live execution checklist from the SDK's todo tools. This build
 * tracks todos with incremental ops: TaskCreate {subject} (output "Task #N
 * created…") adds a step; TaskUpdate {taskId, status} changes one step's state.
 * (A single TodoWrite {todos:[…]} call is also handled for forward-compat.) We
 * replay the ops in chronological part order to get the current state.
 */
function reconstructTodos(toolParts: ToolUIPart[]): Array<{ title: string; status: TodoStatus }> {
  const byId = new Map<string, { order: number; title: string; status: TodoStatus }>();
  let created = 0;
  const norm = (s: unknown): TodoStatus =>
    s === 'completed' || s === 'in_progress' ? s : 'pending';

  for (const tp of toolParts) {
    const name = rawToolName(tp);
    const input = (tp as any).input ?? {};

    if (name === 'TaskCreate') {
      created += 1;
      // Prefer the id the tool assigned ("Task #N created…"); fall back to order.
      const out = typeof (tp as any).output === 'string' ? (tp as any).output : '';
      const m = out.match(/Task #(\d+)/);
      const id = m ? m[1] : String(created);
      const title = String(input.subject ?? input.title ?? '').trim();
      if (title && !byId.has(id)) byId.set(id, { order: created, title, status: 'pending' });
    } else if (name === 'TaskUpdate') {
      const id = String(input.taskId ?? '');
      const t = byId.get(id);
      if (t) {
        if (input.status === 'deleted') byId.delete(id);
        else t.status = norm(input.status);
      }
    } else if (name === 'TodoWrite' && Array.isArray(input.todos)) {
      // Whole-array form: this call's todos are the full current state.
      byId.clear();
      input.todos.forEach((t: any, i: number) => {
        const title = String(t?.content ?? t?.title ?? '').trim();
        if (title) byId.set(String(i), { order: i, title, status: norm(t?.status) });
      });
    }
  }

  return [...byId.values()].sort((a, b) => a.order - b.order).map(({ title, status }) => ({ title, status }));
}

interface PlanCardsProps {
  toolParts: ToolUIPart[];
  messageId: string;
  isLastMessage: boolean;
  streaming: boolean;
  busy: boolean;
  approvedPlanIds: Set<string>;
  onApprove: (key: string, plan: PlanData, planRunId?: string) => void;
}

/**
 * Renders the plan approval card (from a present_plan tool part) and/or the live
 * execution progress checklist (from TodoWrite). Lives OUTSIDE the collapsible
 * activity timeline so it stays visible — the same treatment as document cards.
 */
function PlanCards({ toolParts, messageId, isLastMessage, streaming, busy, approvedPlanIds, onApprove }: PlanCardsProps) {
  const planPart = toolParts.find(isPlanTool);

  let planCard: ReactNode = null;
  if (planPart) {
    const plan = parsePlan(planPart);
    if (plan) {
      const key = (planPart as any).toolCallId || `${messageId}-plan`;
      // Acted-upon if approved this session, or if a newer turn already follows it.
      const acted = approvedPlanIds.has(key) || !isLastMessage;
      const actionable = !acted && !streaming && !busy;
      const planRunId = messageId.startsWith('run-') ? messageId.slice(4) : undefined;
      planCard = (
        <PlanApprovalCard
          plan={plan}
          actionable={actionable}
          approved={acted}
          onApprove={() => onApprove(key, plan, planRunId)}
        />
      );
    } else if (streaming) {
      // present_plan is mid-stream (input not fully arrived) — show a placeholder.
      planCard = <PlanWritingCard />;
    }
  }

  const todos = reconstructTodos(toolParts);
  const progressCard = todos.length > 0 ? <PlanProgress todos={todos} /> : null;

  if (!planCard && !progressCard) return null;
  return (
    <>
      {progressCard}
      {planCard}
    </>
  );
}

// The DocuSign Sender View link only ever appears in the free-text response
// after execute_approved_connected_service_action returns — if that response
// gets cut short (token limit, stream drop, anything), the link is lost with
// no way to recover it, since nothing else in the transcript carries it. This
// pulls it directly from the tool's own output instead, the same way
// ConnectorActionCards pulls the approval card from structured data rather
// than trusting the model's prose to reproduce it faithfully.
function parseDocusignDraftReady(tp: ToolUIPart): { senderViewUrl: string; draftRequestId?: string } | null {
  if (rawToolName(tp) !== 'execute_approved_connected_service_action') return null;
  const output = (tp as any).output;
  if (!output) return null;
  try {
    const parsed = typeof output === 'string' ? JSON.parse(output) : output;
    const url = parsed?.result?.senderViewUrl;
    if (typeof url !== 'string' || !url) return null;
    return { senderViewUrl: url, draftRequestId: parsed?.result?.draftRequestId };
  } catch {
    return null;
  }
}

function DocusignDraftReadyCards({
  toolParts,
  busy,
  onContinue,
}: {
  toolParts: ToolUIPart[];
  busy: boolean;
  onContinue: (draft: { senderViewUrl: string; draftRequestId?: string }) => Promise<void>;
}) {
  const ready = toolParts.map(parseDocusignDraftReady).filter(Boolean) as Array<{ senderViewUrl: string; draftRequestId?: string }>;
  const [continuedDrafts, setContinuedDrafts] = useState<Set<string>>(() => new Set());
  if (!ready.length || busy) return null;
  return (
    <>
      {ready.map((r, i) => {
        const key = r.draftRequestId ?? `missing-${i}`;
        const continued = continuedDrafts.has(key);
        return (
          <div key={`docusign-draft-${key}`} className="my-3 w-full max-w-xl rounded-lg border bg-card p-4 shadow-sm">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <PenLine className="size-4" />
              DocuSign draft created
            </div>
            <p className="text-sm text-muted-foreground">
              The draft passed every placement check. Open it in DocuSign to double-check or fix where signatures and dates land, then continue here when you&apos;re ready.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href={r.senderViewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Open in DocuSign
              </a>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8"
                disabled={busy || continued || !r.draftRequestId}
                onClick={async () => {
                  await onContinue(r);
                  setContinuedDrafts((previous) => new Set(previous).add(key));
                }}
              >
                {continued ? <Check className="size-3.5" /> : <ArrowRightIcon className="size-3.5" />}
                Continue
              </Button>
            </div>
          </div>
        );
      })}
    </>
  );
}

function DocusignReturnedDraftCard({
  draft,
  busy,
  onContinue,
}: {
  draft: { senderViewUrl?: string; draftRequestId: string };
  busy: boolean;
  onContinue: (draft: { senderViewUrl?: string; draftRequestId: string }) => Promise<void>;
}) {
  const [continued, setContinued] = useState(false);
  return (
    <div className="mx-auto my-3 w-full max-w-xl rounded-lg border bg-card p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <PenLine className="size-4" />
        Returned from DocuSign
      </div>
      <p className="text-sm text-muted-foreground">
        The draft is back in this chat and ready for the final send confirmation.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {draft.senderViewUrl && (
          <a
            href={draft.senderViewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center rounded-md border border-input bg-background px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground"
          >
            Reopen DocuSign
          </a>
        )}
        <Button
          type="button"
          size="sm"
          className="h-8"
          disabled={busy || continued}
          onClick={async () => {
            await onContinue(draft);
            setContinued(true);
          }}
        >
          {continued ? <Check className="size-3.5" /> : <SendIcon className="size-3.5" />}
          Ready to send
        </Button>
      </div>
    </div>
  );
}

function parseConnectorAction(tp: ToolUIPart): ConnectorActionData | null {
  const output = (tp as any).output;
  if (!output) return null;
  try {
    const parsed = typeof output === 'string' ? JSON.parse(output) : output;
    const action = parsed?.connectorAction;
    if (!action?.id || !action?.provider || !action?.operation || !action?.preview) return null;
    return action as ConnectorActionData;
  } catch {
    return null;
  }
}

function ConnectorActionCards({
  toolParts,
  isLastMessage,
  streaming,
  busy,
  statuses,
  onApprove,
  onReject,
}: {
  toolParts: ToolUIPart[];
  isLastMessage: boolean;
  streaming: boolean;
  busy: boolean;
  statuses: Map<string, ConnectorActionCardStatus>;
  onApprove: (action: ConnectorActionData) => Promise<void>;
  onReject: (action: ConnectorActionData) => Promise<void>;
}) {
  const actions = dedupeConnectorActionsForCards(
    toolParts.filter(isConnectorRequestTool).map(parseConnectorAction).filter(Boolean) as ConnectorActionData[],
  ).filter((action) => {
    const local = statuses.get(action.id);
    if (local) return true;
    return isLastMessage && !streaming && !busy;
  });
  if (!actions.length) return null;
  return (
    <>
      {actions.map((action) => {
        const local = statuses.get(action.id);
        const status = local ?? 'pending';
        return (
          <ConnectorActionApprovalCard
            key={action.id}
            action={action}
            status={status}
            actionable={status === 'pending' && isLastMessage && !streaming && !busy}
            onApprove={() => onApprove(action)}
            onReject={() => onReject(action)}
          />
        );
      })}
    </>
  );
}

// --- End tool display helpers ---

// --- Context-window measurement helpers ---

// The worker's default orchestrator model (agent-worker config.orchestratorModel).
const DEFAULT_ASSISTANT_MODEL = 'claude-sonnet-4-6';

// Advertised Claude context windows. Models that ship the full 1M window vs the
// 200K standard tier. Keep in sync with Anthropic's model docs.
const CONTEXT_WINDOW_1M = 1_000_000;
const CONTEXT_WINDOW_STANDARD = 200_000;

function contextWindowForModel(model?: string): number {
  const m = (model || '').toLowerCase();
  // Sonnet 4.6, Opus 4.6/4.7/4.8, and Fable/Mythos 5 include the full 1M window.
  if (/(sonnet.?4.?6)|(opus.?4.?[678])|fable|mythos/.test(m)) return CONTEXT_WINDOW_1M;
  return CONTEXT_WINDOW_STANDARD;
}

interface ContextTurnUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Full prompt context for the turn = uncached input + cache reads + cache writes. */
  promptTokens: number;
  model?: string;
}

/** Normalize a persisted/streamed usage object (snake_case or camelCase) for the
 * context meter.
 *
 * The meter wants the context-window OCCUPANCY: how big the single largest prompt
 * was. The worker stamps that as `context_tokens` (the peak single model-call's
 * input + cache_read + cache_creation). Prefer it. Without it we fall back to
 * input + cache_read + cache_creation off the aggregate usage — but BEWARE: for an
 * agentic run that aggregate SUMS those across every tool step, so cache_read alone
 * can reach ~1M over ~15 steps and read as >100% even though no single prompt came
 * close to the window. `context_tokens` exists precisely to avoid that. */
function readTurnUsage(u: unknown): ContextTurnUsage | null {
  if (!u || typeof u !== 'object') return null;
  const o = u as Record<string, unknown>;
  const num = (...keys: string[]): number => {
    for (const k of keys) {
      const v = o[k];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
    }
    return 0;
  };
  const input = num('input_tokens', 'inputTokens');
  const output = num('output_tokens', 'outputTokens');
  const cacheRead = num('cache_read_input_tokens', 'cacheReadInputTokens', 'cachedInputTokens');
  const cacheWrite = num('cache_creation_input_tokens', 'cacheCreationInputTokens');
  const model = typeof o.model === 'string' ? o.model : undefined;
  const contextTokens = num('context_tokens', 'contextTokens');
  const promptTokens = contextTokens > 0 ? contextTokens : input + cacheRead + cacheWrite;
  return { input, output, cacheRead, cacheWrite, model, promptTokens };
}

interface AssistantProps {
  chatId: string;
  initialMessages?: UIMessage[];
  docusignReturnDraftRequestId?: string | null;
  chatMetadata?: {
    title?: string | null;
    metadata?: {
      assist?: boolean;
      files?: number;
      sourceCount?: number;
      created?: string | null;
      activeWorkflow?: ActiveWorkflow;
      caseId?: string | null;
      caseSearchEnabled?: boolean;
      /** v3 per-chat assistant mode (chats.assistant_mode). */
      assistantMode?: 'quick' | 'standard' | 'deep';
    };
  };
}

interface VaultFile {
  id: string;
  name: string;
  file: string | { url?: string; filename?: string };
  fileType: string;
  fileSize: number;
  caseId: string;
  uploadedBy: string;
  created: string;
  parent?: string;
  documentCount?: number;
}

/** A case document attached by reference. `fileType` is "folder" for a whole
 * folder, which the worker expands to its files (expandAttachmentRefs). */
type AttachedDoc = { id: string; name: string; fileType?: string };

// Cap on LOOSE case files attached by reference (Select-from-Vault and drawer
// drag share this limit — both funnel into the same attachedDocs state).
// A folder is exempt: it is one chip however many files it holds, because it is
// expanded worker-side where the native/text budgets already bound the cost.
const MAX_ATTACHED_DOCS = 10;

/** Loose (non-folder) attachments, the only ones MAX_ATTACHED_DOCS applies to. */
const looseCount = (docs: AttachedDoc[]) => docs.filter((d) => d.fileType !== 'folder').length;

// Component that handles vault file selection - must be inside PromptInput to access attachments context
function VaultFileSelector({
  selectedCase,
  vaultDialogOpen,
  setVaultDialogOpen,
  vaultFiles,
  loadingVaultFiles,
  fetchVaultFiles,
  selectedVaultFiles,
  setSelectedVaultFiles,
  formatFileSize,
  attachedDocCount,
  onAttachDocs,
}: {
  selectedCase: any;
  vaultDialogOpen: boolean;
  setVaultDialogOpen: (open: boolean) => void;
  vaultFiles: VaultFile[];
  loadingVaultFiles: boolean;
  fetchVaultFiles: (folderId?: string | null) => void;
  selectedVaultFiles: Set<string>;
  setSelectedVaultFiles: (set: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  formatFileSize: (bytes: number) => string;
  attachedDocCount: number;
  onAttachDocs: (docs: { id: string; name: string }[]) => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [folderPath, setFolderPath] = useState<{ id: string; name: string }[]>([]);

  const loadFolderPath = useCallback(async (folderId: string | null) => {
    if (!folderId) {
      setFolderPath([]);
      return;
    }

    try {
      const path: { id: string; name: string }[] = [];
      let currentId: string | null = folderId;

      while (currentId) {
        const folder: any = await pb.collection('documents').getOne(currentId);
        path.unshift({ id: folder.id, name: folder.name });
        currentId = folder.parent || null;
      }

      setFolderPath(path);
    } catch (error) {
      console.error('Failed to load folder path:', error);
      setFolderPath([]);
    }
  }, []);

  useEffect(() => {
    if (!vaultDialogOpen) return;
    setCurrentFolderId(null);
    setFolderPath([]);
    setSearchQuery('');
    setSelectedVaultFiles(new Set());
    if (selectedCase) {
      fetchVaultFiles(null);
    }
  }, [vaultDialogOpen, selectedCase, fetchVaultFiles, setSelectedVaultFiles]);

  useEffect(() => {
    if (!currentFolderId) {
      setFolderPath([]);
      return;
    }
    loadFolderPath(currentFolderId);
  }, [currentFolderId, loadFolderPath]);

  const MAX_DOCS = MAX_ATTACHED_DOCS;

  // Attach a vault doc by REFERENCE (id + name) rather than downloading its
  // bytes. The agent reads the document's extracted text server-side via its
  // fetch_file_content tool — so this is grounded, durable (works in the
  // background run), and avoids bloating the chat record with base64 blobs.
  const handleVaultFileSelect = (vaultFile: VaultFile) => {
    if (vaultFile.fileType === 'folder') return;
    if (attachedDocCount >= MAX_DOCS) {
      toast.error(`You can attach up to ${MAX_DOCS} documents`);
      return;
    }
    onAttachDocs([{ id: vaultFile.id, name: vaultFile.name }]);
    setVaultDialogOpen(false);
    toast.success(`Attached ${vaultFile.name}`);
  };

  const handleAttachSelectedVaultFiles = () => {
    const selectedFiles = vaultFiles.filter(
      (vf) => selectedVaultFiles.has(vf.id) && vf.fileType !== 'folder',
    );
    if (selectedFiles.length === 0) {
      toast.error('No files selected');
      return;
    }
    const availableSlots = MAX_DOCS - attachedDocCount;
    if (availableSlots <= 0) {
      toast.error(`You can attach up to ${MAX_DOCS} documents`);
      return;
    }
    const toAdd = selectedFiles.slice(0, availableSlots);
    const skipped = selectedFiles.length - toAdd.length;
    onAttachDocs(toAdd.map((vf) => ({ id: vf.id, name: vf.name })));
    setSelectedVaultFiles(new Set());
    setVaultDialogOpen(false);
    toast.success(
      `Attached ${toAdd.length} document${toAdd.length === 1 ? '' : 's'}` +
        (skipped > 0 ? ` (${skipped} skipped — limit ${MAX_DOCS})` : ''),
    );
  };

  const handleVaultFileToggle = (vaultFile: VaultFile) => {
    if (vaultFile.fileType === 'folder') return;
    setSelectedVaultFiles(prev => {
      const newSet = new Set(prev);
      if (newSet.has(vaultFile.id)) {
        newSet.delete(vaultFile.id);
      } else {
        newSet.add(vaultFile.id);
      }
      return newSet;
    });
  };

  const clearVaultSelection = () => {
    setSelectedVaultFiles(new Set());
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleItems = normalizedQuery
    ? vaultFiles.filter((item) => item.fileType !== 'folder' && item.name.toLowerCase().includes(normalizedQuery))
    : vaultFiles;
  const selectableItems = visibleItems.filter((item) => item.fileType !== 'folder');

  const handleFolderClick = (folderId: string) => {
    setCurrentFolderId(folderId);
    fetchVaultFiles(folderId);
    setSelectedVaultFiles(new Set());
  };

  const handleBreadcrumbClick = (index: number) => {
    if (index === -1) {
      setCurrentFolderId(null);
      fetchVaultFiles(null);
    } else {
      const targetFolder = folderPath[index];
      setCurrentFolderId(targetFolder.id);
      fetchVaultFiles(targetFolder.id);
    }
    setSelectedVaultFiles(new Set());
  };

  const toggleSelectAll = () => {
    if (selectedVaultFiles.size === selectableItems.length) {
      setSelectedVaultFiles(new Set());
    } else {
      setSelectedVaultFiles(new Set(selectableItems.map((item) => item.id)));
    }
  };

  return (
    <>
      <PromptInputActionMenuItem
        onSelect={(e) => {
          e.preventDefault();
          if (!selectedCase) {
            toast.error('Please select a case to access vault files');
            return;
          }
          setVaultDialogOpen(true);
        }}
      >
        <FolderOpen className="mr-2 size-4" /> Select from Vault
      </PromptInputActionMenuItem>

      {/* Vault File Selection Dialog */}
      <Dialog open={vaultDialogOpen} onOpenChange={setVaultDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col overflow-hidden p-0 [&>button]:z-10">
          <div className="flex flex-col h-full max-h-[85vh] overflow-hidden">
            <DialogHeader className="flex-shrink-0 px-6 pt-6 pb-4">
              <DialogTitle>Select Files from Vault</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 flex-1 min-h-0 flex flex-col overflow-hidden px-6 pb-6">
            {!selectedCase ? (
              <div className="text-center py-8 text-muted-foreground">
                Please select a case to access vault files
              </div>
            ) : (
              <>
                {/* Breadcrumb Navigation */}
                <div className="flex items-center gap-2 text-sm flex-shrink-0 overflow-x-auto">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 flex-shrink-0"
                    onClick={() => handleBreadcrumbClick(-1)}
                  >
                    <Home className="h-3 w-3 mr-1" />
                    Root
                  </Button>
                  {folderPath.map((folder, index) => (
                    <div key={folder.id} className="flex items-center gap-2 flex-shrink-0">
                      <ChevronRight className="h-3 w-3 text-muted-foreground" />
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        onClick={() => handleBreadcrumbClick(index)}
                      >
                        {folder.name}
                      </Button>
                    </div>
                  ))}
                </div>

                {/* Search */}
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Input
                    placeholder="Search documents..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="flex-1"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => fetchVaultFiles(currentFolderId)}
                    disabled={loadingVaultFiles}
                  >
                    <RefreshCw className={`h-4 w-4 ${loadingVaultFiles ? 'animate-spin' : ''}`} />
                  </Button>
                </div>

                {/* Select All Header */}
                {!searchQuery && selectableItems.length > 0 && (
                  <div className="flex items-center space-x-2 pb-2 border-b flex-shrink-0">
                    <Checkbox
                      checked={selectedVaultFiles.size === selectableItems.length && selectableItems.length > 0}
                      onCheckedChange={toggleSelectAll}
                      id="vault-select-all"
                    />
                    <Label htmlFor="vault-select-all" className="text-sm font-medium cursor-pointer">
                      Select All ({selectableItems.length} files)
                    </Label>
                    {selectedVaultFiles.size > 0 && (
                      <div className="ml-auto flex items-center gap-2">
                        <Button variant="outline" size="sm" onClick={clearVaultSelection}>
                          Clear
                        </Button>
                        <Button size="sm" onClick={handleAttachSelectedVaultFiles} disabled={loadingVaultFiles}>
                          Attach Selected ({selectedVaultFiles.size})
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* File/Folder List */}
                <div className="flex-1 min-h-0 border rounded-md overflow-y-auto">
                  {loadingVaultFiles ? (
                    <div className="flex items-center justify-center py-12">
                      <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
                    </div>
                  ) : visibleItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <FileTextIcon className="h-12 w-12 text-muted-foreground mb-4 opacity-50" />
                      <p className="text-sm text-muted-foreground">
                        {searchQuery ? 'No documents match your search' : 'No documents available'}
                      </p>
                    </div>
                  ) : (
                    <div className="p-2">
                      {visibleItems.map((item) => {
                        const isFolder = item.fileType === 'folder';
                        const isSelected = selectedVaultFiles.has(item.id);

                        if (isFolder) {
                          return (
                            <div
                              key={item.id}
                              className="flex items-center space-x-3 p-3 rounded-md hover:bg-muted/50 cursor-pointer group"
                              onClick={() => handleFolderClick(item.id)}
                            >
                              <div className="w-5 h-5 flex-shrink-0" />
                              <Folder className="h-5 w-5 text-yellow-500 flex-shrink-0" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate">{item.name}</p>
                                <p className="text-xs text-muted-foreground">
                                  {item.documentCount ?? 0} document{(item.documentCount ?? 0) !== 1 ? 's' : ''}
                                </p>
                              </div>
                              <ChevronRight className="h-4 w-4 text-muted-foreground flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                          );
                        }

                        return (
                          <div
                            key={item.id}
                            className="flex items-center space-x-3 p-3 rounded-md hover:bg-muted/50 cursor-pointer"
                            onClick={() => handleVaultFileToggle(item)}
                          >
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => handleVaultFileToggle(item)}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <div className="w-5 h-5 flex items-center justify-center flex-shrink-0">
                              {item.fileType.startsWith('image/') ? (
                                <img
                                  src={
                                    typeof item.file === 'string'
                                      ? (process.env.NEXT_PUBLIC_POCKETBASE_URL || 'https://us.councilgpt.com') + "/api/files/documents/" + item.id + "/" + item.file
                                      : (item.file as any).url || ''
                                  }
                                  alt={item.name}
                                  className="h-5 w-5 object-cover rounded"
                                />
                              ) : (
                                <FileTextIcon className="h-5 w-5 text-muted-foreground" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate">{item.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {formatFileSize(item.fileSize)} • {item.fileType}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

const ATTACHED_DOC_PREVIEW_LIMIT = 3;

function attachedDocTypeLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'PDF';
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) return 'DOC';
  if (lower.endsWith('.txt')) return 'TXT';
  if (lower.endsWith('.csv')) return 'CSV';
  return 'FILE';
}

function AttachedDocTypeBadge({ name }: { name: string }) {
  const label = attachedDocTypeLabel(name);
  return (
    <span
      className={cn(
        'flex size-5 items-center justify-center rounded text-[7px] font-bold leading-none',
        label === 'PDF'
          ? 'bg-red-500/10 text-red-600 dark:text-red-400'
          : 'bg-muted-foreground/10 text-muted-foreground',
      )}
    >
      {label}
    </span>
  );
}

function AttachedDocsPreview({
  docs,
  onRemove,
}: {
  docs: { id: string; name: string }[];
  onRemove: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const hiddenCount = Math.max(0, docs.length - ATTACHED_DOC_PREVIEW_LIMIT);
  const visibleDocs = expanded ? docs : docs.slice(0, ATTACHED_DOC_PREVIEW_LIMIT);

  useEffect(() => {
    if (docs.length <= ATTACHED_DOC_PREVIEW_LIMIT) setExpanded(false);
  }, [docs.length]);

  if (!docs.length) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2 py-1">
      {visibleDocs.map((doc) => (
        <span
          key={doc.id}
          className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground/80"
          title={doc.name}
        >
          <AttachedDocTypeBadge name={doc.name} />
          <span className="truncate">{doc.name}</span>
          <button
            type="button"
            className="ml-0.5 shrink-0 transition-colors hover:text-destructive"
            onClick={() => onRemove(doc.id)}
            aria-label={`Remove ${doc.name}`}
          >
            <XIcon className="size-3" />
          </button>
        </span>
      ))}
      {hiddenCount > 0 && (
        <Button
          type="button"
          variant="ghost"
          className="h-7 rounded-md border border-border px-2 text-xs font-medium"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : `+${hiddenCount}`}
        </Button>
      )}
    </div>
  );
}

export default function Assistant({ chatId, initialMessages = [], chatMetadata, docusignReturnDraftRequestId }: AssistantProps) {
  const [input, setInput] = useState('');
  const router = useRouter();
  const { selectedCase } = useCase();
  // Monthly spending cap — when reached, the composer is blocked client-side and
  // the server (createRun) rejects with 402 as the real gate.
  const { isOverCap, effectiveLimit } = useUser();

  // Tell the worker this tab is actively viewing this chat. While it is, a
  // finished run streams in front of the user, so the worker suppresses the push
  // notification; navigating away / closing the tab makes them eligible again.
  useChatPresence(chatId);

  // The case this chat belongs to (the URL carries it; fall back to the active
  // case). Used to build case-scoped links in the header.
  const caseId = chatMetadata?.metadata?.caseId ?? selectedCase?.id;

  // Vault file selection state
  const [vaultFiles, setVaultFiles] = useState<VaultFile[]>([]);
  const [loadingVaultFiles, setLoadingVaultFiles] = useState(false);
  const [vaultDialogOpen, setVaultDialogOpen] = useState(false);
  const [selectedVaultFiles, setSelectedVaultFiles] = useState<Set<string>>(new Set());
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const promptInputWrapperRef = useRef<HTMLDivElement>(null);
  const [returnedDocusignDraft, setReturnedDocusignDraft] = useState<{ senderViewUrl?: string; draftRequestId: string } | null>(null);
  const docusignReturnHandledRef = useRef<string | null>(null);

  // Voice input: when active, the textarea is swapped for an inline live
  // transcription bar; on confirm the transcript is appended to `input` so the
  // user can review and edit it before sending.
  const { isCapabilityEnabled } = useCapabilities();
  const voiceAccessEnabled = isCapabilityEnabled('voice_access');
  const [voiceActive, setVoiceActive] = useState(false);
  // Cancel/confirm live in the footer, in the mic/send buttons' own slot —
  // not a second pair of buttons in the bar itself. The bar hands its
  // controls up once the recording session exists.
  const [voiceControls, setVoiceControls] = useState<VoiceControls | null>(null);
  const [voiceStatus, setVoiceStatus] = useState({ isConnecting: true, isStopping: false });
  useEffect(() => {
    if (!voiceActive) {
      setVoiceControls(null);
      setVoiceStatus({ isConnecting: true, isStopping: false });
    }
  }, [voiceActive]);
  const appendTranscript = useCallback((text: string) => {
    setInput((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
  }, []);
  // Stable identity matters here: VoiceRecordingBar's commit/cancel callbacks
  // depend on this prop, and it hands them up via an effect keyed on their
  // identity (onControlsReady). An inline arrow here would give commit/cancel
  // a new identity every render, re-firing that effect -> setVoiceControls ->
  // re-render -> new inline arrow -> infinite loop.
  const closeVoiceBar = useCallback(() => setVoiceActive(false), []);
  // Mic amplitude drives the composer's glow. Written straight to a CSS
  // variable rather than state — this fires on every audio frame and would
  // otherwise re-render the entire chat tree several times a second.
  const handleVoiceAmplitude = useCallback((level: number) => {
    promptInputWrapperRef.current?.style.setProperty('--voice-level', level.toFixed(3));
  }, []);
  // Reset the glow when the bar closes, so the next session starts dark.
  useEffect(() => {
    if (!voiceActive) {
      promptInputWrapperRef.current?.style.setProperty('--voice-level', '0');
    }
  }, [voiceActive]);

  // Case documents the user has attached to the next message (by reference, not
  // bytes). `attachedDocsRef` is the authoritative copy read at send time; the
  // state drives the chip UI. The setters keep both in sync.
  const [attachedDocs, setAttachedDocs] = useState<AttachedDoc[]>([]);
  const attachedDocsRef = useRef<AttachedDoc[]>([]);
  // Non-null while dropped files are uploading to the vault ahead of a send.
  // Drives the composer's progress line and disables the send button.
  const [uploadingAttachments, setUploadingAttachments] = useState<{ done: number; total: number } | null>(null);
  // Synchronous re-entrancy guard for handleSubmit — a multi-file upload can
  // take real time, and the button's `disabled` prop only takes effect after
  // React re-renders, which isn't fast enough to stop a double-click or an
  // Enter-key repeat from firing a second upload+send of the same message
  // while the first is still in flight.
  const submittingRef = useRef(false);
  const addAttachedDocs = useCallback((docs: AttachedDoc[]) => {
    setAttachedDocs((prev) => {
      const seen = new Set(prev.map((d) => d.id));
      const next = [...prev, ...docs.filter((d) => !seen.has(d.id))];
      attachedDocsRef.current = next;
      return next;
    });
  }, []);
  const removeAttachedDoc = useCallback((id: string) => {
    setAttachedDocs((prev) => {
      const next = prev.filter((d) => d.id !== id);
      attachedDocsRef.current = next;
      return next;
    });
  }, []);

  // Drag-from-drawer attach: FilesDrawer rows set a custom
  // "application/x-lisa-doc" mime type on dragstart — an ARRAY of
  // { id, name, fileType }, since the drawer supports multi-select and folder
  // drags. OS file drags carry a "Files" type instead and are handled separately
  // by PromptInput's globalDrop, so the two never collide. `chatDropActive`
  // drives the ring while a valid drag hovers the prompt-input region.
  const [chatDropActive, setChatDropActive] = useState(false);
  const handleChatDocDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('application/x-lisa-doc')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setChatDropActive(true);
  }, []);
  const handleChatDocDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setChatDropActive(false);
  }, []);
  const handleChatDocDrop = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    const raw = e.dataTransfer.getData('application/x-lisa-doc');
    if (!raw) return;
    e.preventDefault();
    setChatDropActive(false);
    // The drawer sends an array; older surfaces may still send a single object.
    let dropped: AttachedDoc[];
    try {
      const parsed = JSON.parse(raw);
      dropped = (Array.isArray(parsed) ? parsed : [parsed]) as AttachedDoc[];
    } catch {
      return;
    }
    dropped = dropped.filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string');
    if (!dropped.length) return;

    const existing = attachedDocsRef.current;
    const seen = new Set(existing.map((d) => d.id));
    const fresh = dropped.filter((d) => !seen.has(d.id));
    if (!fresh.length) {
      toast.info(fresh.length === dropped.length ? 'Already attached' : `"${dropped[0].name}" is already attached`);
      return;
    }

    // Folders are exempt from the cap — see MAX_ATTACHED_DOCS.
    const accepted: AttachedDoc[] = [];
    let loose = looseCount(existing);
    let skipped = 0;
    for (const doc of fresh) {
      if (doc.fileType === 'folder') {
        accepted.push(doc);
        continue;
      }
      if (loose >= MAX_ATTACHED_DOCS) {
        skipped++;
        continue;
      }
      accepted.push(doc);
      loose++;
    }

    if (skipped > 0) {
      toast.warning(
        `Attached ${accepted.length} — ${skipped} skipped (max ${MAX_ATTACHED_DOCS} loose files; drag a folder to attach more at once)`,
      );
    }
    if (!accepted.length) return;

    addAttachedDocs(accepted);
    if (skipped === 0) {
      toast.success(
        accepted.length === 1 ? `Attached "${accepted[0].name}"` : `Attached ${accepted.length} items`,
      );
    }
  }, [addAttachedDocs]);

  // Workflow attachment state
  const [workflowSelectorOpen, setWorkflowSelectorOpen] = useState(false);
  const [activeWorkflow, setActiveWorkflow] = useState<ActiveWorkflow | null>(
    chatMetadata?.metadata?.activeWorkflow || null
  );

  // Attachment preview
  const viewer = useDocumentViewer();

  // Artifact side panel (Phase 2.4 doc preview, Phase 2.6 editor mode): on
  // lg+ viewports, in-chat document previews and "Open in Editor" open here
  // instead of the full-screen overlay / a page navigation. `artifact` is
  // local to this chat instance and intentionally does not persist across
  // chat/thread switches (cleared below whenever `chatId` changes).
  const [artifact, setArtifact] = useState<AssistantArtifact | null>(null);
  const isLargeViewport = useMediaQuery('(min-width: 1024px)');
  const openDoc = useCallback(
    (doc: ViewerDoc) => {
      if (isLargeViewport) {
        setArtifact({ kind: 'doc', doc });
      } else {
        viewer.open(doc);
      }
    },
    [isLargeViewport, viewer]
  );

  useEffect(() => {
    setArtifact(null);
  }, [chatId]);

  // If the viewport shrinks below the panel breakpoint while a doc is open
  // (e.g. window resize, not just initial load), fall back to the overlay
  // rather than leaving an unreachable split panel on screen.
  useEffect(() => {
    if (!isLargeViewport) setArtifact(null);
  }, [isLargeViewport]);

  // Task 3's viewer/drawer "Edit" handshake: dispatches `open-editor-pane`
  // with `{docId,title}` and expects a listener (this one, when mounted and
  // on lg+) to open the pane and synchronously flip `detail.handled = true`
  // so the dispatcher can fall back to a page navigation when no listener
  // picked it up (e.g. below lg, or the assistant isn't mounted at all).
  useEffect(() => {
    const handleOpenEditorPaneEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ docId: string; title?: string; handled?: boolean }>).detail;
      if (!detail?.docId || !isLargeViewport) return;
      setArtifact({ kind: 'editor', docId: detail.docId, title: detail.title || 'Untitled document' });
      detail.handled = true;
    };
    window.addEventListener('open-editor-pane', handleOpenEditorPaneEvent);
    return () => window.removeEventListener('open-editor-pane', handleOpenEditorPaneEvent);
  }, [isLargeViewport]);

  // Abort controller for cancelling requests
  const abortControllerRef = useRef<AbortController | null>(null);

  // Stall detection
  const streamingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastStreamingEventRef = useRef<number>(Date.now());

  // Track if tools are currently executing
  const [toolsExecuting, setToolsExecuting] = useState(false);

  // Track improve feature state
  const [isImproving, setIsImproving] = useState(false);

  // Message editing state
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  // Carries the branch point for the NEXT send when it originates from an edit,
  // so the backend can drop the edited message and everything after it from
  // history. Drained (read + cleared) in prepareSendMessagesRequest, mirroring
  // attachedDocsRef — a ref because the transport reads it at send time.
  const editCutoffRef = useRef<{ messageId: string; priorCount: number } | null>(null);

  // Plan approval: clicking "Approve Plan" drains this ref into the next send so
  // the run executes the approved plan; approvedPlanIds tracks which plans have
  // been approved this session so their cards switch to the "Approved" state.
  const approvedPlanRef = useRef<{ plan: PlanData; planRunId?: string } | null>(null);
  const [approvedPlanIds, setApprovedPlanIds] = useState<Set<string>>(() => new Set());
  const approvedConnectorActionRef = useRef<{ actionId: string } | null>(null);
  const [connectorActionStatuses, setConnectorActionStatuses] = useState<Map<string, ConnectorActionCardStatus>>(() => new Map());

  // "Plan first" toggle: when on, the next send asks the agent to research and
  // propose a plan for approval instead of executing. Sticky until toggled off;
  // the transport reads it via a ref at send time. Lives in the + action menu.
  const [planFirst, setPlanFirst] = useState(false);
  const planFirstRef = useRef(planFirst);
  planFirstRef.current = planFirst;

  // "Case search" toggle: per-CHAT state stored on the chats record
  // (chats.case_search_enabled) so web and mobile share it, and every chat is
  // isolated — a new chat always starts OFF regardless of what was toggled in
  // another chat. Default OFF; when on, the agent worker keeps the case-law
  // search tools available for this chat's runs (it re-reads the chat record at
  // every run start, so a flip applies to the next message). Optimistic update
  // with revert on a failed save.
  const [caseSearch, setCaseSearch] = useState<boolean>(
    () => chatMetadata?.metadata?.caseSearchEnabled === true,
  );
  const caseSearchRef = useRef(caseSearch);
  caseSearchRef.current = caseSearch;
  // Transient in-pill label: after a toggle the button briefly reads
  // "Case search is on/off" (~2s), then settles back to the plain label.
  const [caseSearchFlash, setCaseSearchFlash] = useState<'on' | 'off' | null>(null);
  const caseSearchFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toggleCaseSearch = useCallback(() => {
    const next = !caseSearchRef.current;
    setCaseSearch(next);
    setCaseSearchFlash(next ? 'on' : 'off');
    if (caseSearchFlashTimerRef.current) clearTimeout(caseSearchFlashTimerRef.current);
    caseSearchFlashTimerRef.current = setTimeout(() => setCaseSearchFlash(null), 2000);
    pb.collection('chats')
      .update(chatId, { case_search_enabled: next })
      .catch(() => {
        setCaseSearch(!next);
        setCaseSearchFlash(null);
        toast.error('Could not save the Case search preference — try again.');
      });
  }, [chatId]);
  useEffect(() => {
    return () => {
      if (caseSearchFlashTimerRef.current) clearTimeout(caseSearchFlashTimerRef.current);
    };
  }, []);

  // v3 "Mode" pill: quick | standard | deep. Per-CHAT, stored on
  // chats.assistant_mode (shared with mobile) and also sent per message so the
  // very next send uses it. The worker's router turns mode × task intent into a
  // model + reasoning effort (Sonnet 5 for quick/standard chat and research,
  // Opus 5 for drafting/review and for deep). Optimistic update, revert on
  // failure.
  type AssistantMode = 'quick' | 'standard' | 'deep';
  const ASSISTANT_MODE_ORDER: AssistantMode[] = ['quick', 'standard', 'deep'];
  const ASSISTANT_MODE_COPY: Record<AssistantMode, { label: string; hint: string }> = {
    quick: { label: 'Quick', hint: 'Fast answers on Sonnet 5 at low effort. Best for simple questions and follow-ups.' },
    standard: { label: 'Standard', hint: 'Balanced. Sonnet 5 for questions and research; Opus 5 for drafting and document review.' },
    deep: { label: 'Deep', hint: 'Maximum rigor on Opus 5 at extra-high effort with a larger research budget. Slower and costlier.' },
  };
  const [assistantMode, setAssistantMode] = useState<AssistantMode>(
    () => (chatMetadata?.metadata?.assistantMode as AssistantMode | undefined) ?? 'standard',
  );
  const assistantModeRef = useRef(assistantMode);
  assistantModeRef.current = assistantMode;
  const cycleAssistantMode = useCallback(() => {
    const prev = assistantModeRef.current;
    const next = ASSISTANT_MODE_ORDER[(ASSISTANT_MODE_ORDER.indexOf(prev) + 1) % ASSISTANT_MODE_ORDER.length];
    setAssistantMode(next);
    pb.collection('chats')
      .update(chatId, { assistant_mode: next })
      .catch(() => {
        setAssistantMode(prev);
        toast.error('Could not save the mode — try again.');
      });
  }, [chatId]);

  // Use refs to track current values for transport callbacks
  const selectedCaseRef = useRef(selectedCase);
  selectedCaseRef.current = selectedCase;
  const activeWorkflowRef = useRef(activeWorkflow);
  activeWorkflowRef.current = activeWorkflow;

  // Memoize transport to prevent recreating it on every render
  const transport = useMemo(() => {
    return new DefaultChatTransport({
      api: '/api/assistant',
      prepareSendMessagesRequest({ messages }) {
        const wf = activeWorkflowRef.current;
        // Build workflow context for the backend if a workflow is active
        const workflowCtx = wf && wf.status !== 'completed' ? {
          templateId: wf.templateId,
          templateName: wf.templateName,
          currentStep: wf.currentStep,
          totalSteps: wf.totalSteps,
          status: wf.status,
          collectedData: wf.collectedData || {},
          steps: (wf.steps || []).map(s => ({
            id: s.id,
            name: s.name,
            instructions: (s as any).instructions || '',
            authorizedTools: (s as any).authorizedTools || [],
            authorizedAgents: (s as any).authorizedAgents || [],
          })),
        } : undefined;

        // Drain the attached case docs (read + clear) so they ride with exactly
        // this request — the worker tells the agent to fetch their content.
        const attachedDocs = attachedDocsRef.current;
        attachedDocsRef.current = [];

        // Drain the edit branch point (set by handleEditSubmit) so it rides with
        // exactly this request and is cleared for the next, normal send.
        const editCutoff = editCutoffRef.current;
        editCutoffRef.current = null;

        // Drain an approved plan (set by handleApprovePlan) so this run executes it.
        const approved = approvedPlanRef.current;
        approvedPlanRef.current = null;
        const approvedConnectorAction = approvedConnectorActionRef.current;
        approvedConnectorActionRef.current = null;

        return {
          // Use fresh token on every request (not captured at transport creation)
          headers: {
            'Authorization': `Bearer ${pb.authStore.token}`,
          },
          body: {
            message: messages[messages.length - 1],
            id: chatId,
            caseId: selectedCaseRef.current?.id,
            workflow: workflowCtx,
            attachedDocs,
            editCutoff,
            approvedPlan: approved?.plan,
            planRunId: approved?.planRunId,
            approvedConnectorActionId: approvedConnectorAction?.actionId,
            // An explicit plan approval is itself an execution turn — never also
            // request a plan for it, even if the toggle is left on.
            planFirst: approved || approvedConnectorAction ? false : planFirstRef.current,
            // v3: the mode pill's current value rides with every send so the
            // worker's router sees it even before the chat record save lands.
            mode: assistantModeRef.current,
          },
        };
      },
    });
  }, [chatId]);

  // Capture initialMessages ONCE on mount
  const [stableInitialMessages] = useState<UIMessage[]>(() => initialMessages || []);

  const {
    messages,
    sendMessage,
    status,
    regenerate,
    setMessages,
    stop,
    error,
    clearError,
  } = useChat({
    id: chatId,
    transport,
    experimental_throttle: 50,
  });

  // Approve a proposed plan: stash it for the transport to send, mark the card as
  // approved, and kick off the execution run (a normal send the worker recognizes
  // as "execute this approved plan" via the drained approvedPlanRef).
  const handleApprovePlan = useCallback(
    (key: string, plan: PlanData, planRunId?: string) => {
      approvedPlanRef.current = { plan, planRunId };
      setApprovedPlanIds((prev) => {
        const next = new Set(prev);
        next.add(key);
        return next;
      });
      sendMessage({ text: 'Approved — proceed with the plan.' });
    },
    [sendMessage],
  );

  // Track previous status for detecting stream completion
  const prevStatusRef = useRef(status);
  // Cap the last-resort auto-continue retry per user turn (see the effect below).
  // Reset ONLY on a real user send (not on the retry's own stream) so a failing
  // run can't loop into repeated paid agent runs. Each retry is a full billable run.
  const autoContinueCountRef = useRef(0);
  const MAX_AUTO_CONTINUE = 1;

  // Approximate overhead: orchestrator system prompt (~700 tokens) + tool definitions (~300 tokens)
  const SYSTEM_PROMPT_OVERHEAD = 1000;

  // Accurate context-window utilization.
  //
  // The meter answers "how full is the model's context right now". The correct
  // measure is the MOST RECENT assistant turn's full prompt (uncached input +
  // cache reads + cache writes) plus its output — that is exactly what the next
  // request resends. We must NOT sum usage across turns: each turn's prompt
  // already contains all prior turns, so summing over-counts quadratically.
  const contextUsage = useMemo(() => {
    let latest: ContextTurnUsage | null = null;
    for (const msg of messages) {
      if ((msg as any).role !== 'assistant') continue;
      const u = readTurnUsage((msg as any).metadata?.usage);
      if (u && (u.promptTokens > 0 || u.output > 0)) latest = u; // keep the last with real data
    }

    if (latest) {
      const inputTokens = latest.promptTokens; // peak single-prompt context (worker's context_tokens)
      const outputTokens = latest.output;
      return {
        inputTokens,
        outputTokens,
        // cacheRead is the run's CUMULATIVE cache reads (summed over every step), so
        // it can exceed the single-prompt context — cap it for a sane "cached" stat.
        cachedInputTokens: Math.min(latest.cacheRead, inputTokens),
        reasoningTokens: 0, // Claude folds thinking tokens into output_tokens
        totalTokens: inputTokens + outputTokens,
        maxTokens: contextWindowForModel(latest.model ?? DEFAULT_ASSISTANT_MODEL),
        hasActualUsage: true,
      };
    }

    // Fallback (no usage yet, e.g. mid first stream): estimate the whole
    // conversation's text as the current context size.
    let estimatedTokens = SYSTEM_PROMPT_OVERHEAD;
    for (const msg of messages) {
      const parts = (msg as any).parts ?? [];
      for (const p of parts) {
        if ((p.type === 'text' || p.type === 'reasoning') && p.text) {
          estimatedTokens += Math.ceil(p.text.length / 4); // ~4 chars/token
        } else if (p.type === 'file' || p.type === 'image') {
          const mediaType = p.mediaType || p.mimeType || '';
          if (mediaType.startsWith('image/')) estimatedTokens += 765; // standard-res image
          else if (mediaType === 'application/pdf') estimatedTokens += 7500; // ~5 pages avg
          else estimatedTokens += 2000; // other docs (docx, etc.)
        }
      }
    }
    return {
      inputTokens: estimatedTokens,
      outputTokens: 0,
      cachedInputTokens: 0,
      reasoningTokens: 0,
      totalTokens: estimatedTokens,
      maxTokens: contextWindowForModel(DEFAULT_ASSISTANT_MODEL),
      hasActualUsage: false,
    };
  }, [messages]);

  // Track initialization
  const hasInitializedRef = useRef(false);
  const lastChatIdRef = useRef<string>(chatId);

  if (lastChatIdRef.current !== chatId) {
    hasInitializedRef.current = false;
    lastChatIdRef.current = chatId;
  }

  // Initialize messages from props when component mounts or chatId changes
  useEffect(() => {
    if (stableInitialMessages.length > 0 && !hasInitializedRef.current) {
      setMessages(stableInitialMessages);
      hasInitializedRef.current = true;
    }
  }, [stableInitialMessages, setMessages]);

  // Resume an in-flight background run after a refresh (Claude-web style): the
  // worker keeps generating server-side; we re-attach via PocketBase realtime and
  // render the streaming reasoning/tools/text into the assistant message.
  // True while we're re-attaching to an in-flight/just-finished run after a
  // refresh — drives a "Resuming…" indicator since useChat is idle here.
  const [resuming, setResuming] = useState(false);
  useEffect(() => {
    // Only resume when the loaded history is awaiting a reply (last msg is a
    // user turn). The run may still be streaming OR have just completed in the
    // refresh window (its answer not yet in the loaded history).
    const last = stableInitialMessages[stableInitialMessages.length - 1] as any;
    if (!last || last.role !== 'user') return;

    // Show the indicator immediately while we look up + re-attach to the run.
    setResuming(true);

    let handle: ResumeHandle | undefined;
    let cancelled = false;
    (async () => {
      const run = await findLatestRun(chatId);
      if (cancelled) return;
      if (!run) {
        setResuming(false);
        return;
      }
      handle = await resumeRun(
        run,
        (runId, parts) => {
          if (cancelled || !parts.length) return;
          setMessages((prev) => {
            const base = prev.filter((m) => (m as any).id !== `run-${runId}`);
            return [...base, { id: `run-${runId}`, role: 'assistant', parts } as any];
          });
        },
        () => {
          handle?.stop();
          resumeHandleRef.current = null;
          setResuming(false);
        },
      );
      resumeHandleRef.current = handle;
      if (cancelled) handle?.stop();
    })();

    return () => {
      cancelled = true;
      setResuming(false);
      handle?.stop();
      resumeHandleRef.current = null;
    };
  }, [chatId, setMessages]);

  // Auto-reconnect to an in-flight run when the LIVE stream drops mid-turn.
  //
  // The send path streams the run back over an HTTP response capped at 300s
  // (route maxDuration). A long legal task can exceed that, and a proxy/LB idle
  // timeout or a backend deploy cycling the revision can cut it even sooner. When
  // that happens useChat ends (status → ready/error) but the worker keeps
  // generating and persisting to the run record. Without this the user sees a
  // frozen/empty turn until they manually refresh. `reconnecting` drives the
  // "Reconnecting…" indicator (useChat is idle while we tail the run instead).
  const [reconnecting, setReconnecting] = useState(false);
  const reconnectHandleRef = useRef<ResumeHandle | null>(null);
  const reconnectedRunIdRef = useRef<string | null>(null);
  // The post-refresh resume tail (separate from the mid-turn reconnect tail), so
  // the Stop button can tear it down when the user cancels a resumed run.
  const resumeHandleRef = useRef<ResumeHandle | null>(null);
  // Set when the user clicks Stop. The server can take a few seconds to act on
  // cancel_requested, during which the run is still 'running' — without this the
  // auto-reconnect/auto-continue effects would re-attach (or even retry) and the
  // turn would visibly keep streaming after Stop. Cleared on the next send.
  const userStoppedRef = useRef(false);

  const stopReconnect = useCallback(() => {
    reconnectHandleRef.current?.stop();
    reconnectHandleRef.current = null;
    reconnectedRunIdRef.current = null;
    setReconnecting(false);
  }, []);

  // Re-attach to the chat's still-running worker over realtime. Returns true if a
  // run was in flight (queued/running) and we attached; false if nothing is
  // running server-side (caller decides whether to reload or retry).
  const tryReconnect = useCallback(async (): Promise<boolean> => {
    // The user explicitly stopped this turn — don't re-attach to a run that's
    // only still 'running' because the server hasn't processed the cancel yet.
    if (userStoppedRef.current) return false;
    const run = await findActiveRun(chatId);
    if (!run) return false;
    // Already tailing this run — don't double-subscribe.
    if (reconnectedRunIdRef.current === run.id && reconnectHandleRef.current) return true;

    reconnectHandleRef.current?.stop();
    reconnectHandleRef.current = null;
    reconnectedRunIdRef.current = run.id;
    setReconnecting(true);

    // The dropped HTTP stream may have left a stale/partial assistant bubble for
    // this turn. The run record is the source of truth, so drop that bubble and
    // rebuild the turn as a run-scoped message fed entirely by realtime.
    setMessages((prev) => {
      const last = prev[prev.length - 1] as any;
      if (last && last.role === 'assistant' && last.id !== `run-${run.id}`) {
        return prev.slice(0, -1);
      }
      return prev;
    });

    reconnectHandleRef.current = await resumeRun(
      run,
      (runId, parts) => {
        if (!parts.length) return;
        setMessages((prev) => {
          const base = prev.filter((m) => (m as any).id !== `run-${runId}`);
          return [...base, { id: `run-${runId}`, role: 'assistant', parts } as any];
        });
      },
      () => {
        reconnectHandleRef.current?.stop();
        reconnectHandleRef.current = null;
        setReconnecting(false);
      },
    );
    return true;
  }, [chatId, setMessages]);

  // A fresh send (or regenerate/edit) makes the live HTTP stream the authority
  // again — tear down any stale reconnect subscription from the previous turn.
  useEffect(() => {
    if (status === 'submitted' || status === 'streaming') stopReconnect();
  }, [status, stopReconnect]);

  // Realtime safety net. PocketBase realtime can silently drop its socket (proxy
  // idle timeout, sleep/wake, a network blip) without surfacing an error, which
  // would freeze a resumed/reconnected turn until the next manual refresh. While
  // we're tailing a run over realtime, poll the run record as a backstop so the
  // turn keeps advancing and terminates cleanly even if a realtime event is missed.
  useEffect(() => {
    if (!resuming && !reconnecting) return;
    let cancelled = false;
    const interval = setInterval(async () => {
      const run = await findLatestRun(chatId);
      if (cancelled || !run) return;
      const parts = runToAssistantParts(run);
      if (parts.length) {
        setMessages((prev) => {
          const base = prev.filter((m) => (m as any).id !== `run-${run.id}`);
          return [...base, { id: `run-${run.id}`, role: 'assistant', parts } as any];
        });
      }
      if (isRunTerminal(run.status)) {
        resumeHandleRef.current?.stop();
        resumeHandleRef.current = null;
        stopReconnect();
        setResuming(false);
      }
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [resuming, reconnecting, chatId, setMessages, stopReconnect]);

  // Cleanup function for streaming timeout
  const clearStreamingTimeout = useCallback(() => {
    if (streamingTimeoutRef.current) {
      clearInterval(streamingTimeoutRef.current);
      streamingTimeoutRef.current = null;
    }
  }, []);

  // Function to reload messages from the server
  const reloadMessages = useCallback(async () => {
    try {
      const response = await fetch(`/api/assistant/${chatId}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${pb.authStore.token}`,
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        const data = await response.json();
        if (data.messages && Array.isArray(data.messages)) {
          setMessages(data.messages);
          toast.success('Messages reloaded successfully');
        }
      }
    } catch (error) {
      console.error('Failed to reload messages:', error);
      toast.error('Failed to reload messages');
    }
  }, [chatId, setMessages]);

  // Stall check every 10s. The worker can legitimately go a while between visible
  // tokens — a single long tool call (vault OCR, a research subagent, CourtListener),
  // model thinking before the first token, or context compaction on a long chat. At
  // 45s those normal gaps tripped stop()+reconnect and the user saw the answer
  // "interrupted" mid-wait. 120s tolerates real tool latency; a genuinely dropped
  // connection is still caught immediately by the error handler below, not here.
  const STALL_THRESHOLD_MS = 120000;

  useEffect(() => {
    const isActive = status === 'submitted' || status === 'streaming';

    if (isActive) {
      lastStreamingEventRef.current = Date.now();
      clearStreamingTimeout();

      streamingTimeoutRef.current = setInterval(() => {
        const timeSinceLastEvent = Date.now() - lastStreamingEventRef.current;
        if (timeSinceLastEvent > STALL_THRESHOLD_MS) {
          console.warn('Stream stalled — reconnecting to the run...');
          stop();
          clearStreamingTimeout();
          // Prefer re-attaching to the still-running worker over realtime; only
          // fall back to a history reload if nothing is running server-side.
          void tryReconnect().then((attached) => {
            if (!attached) reloadMessages();
          });
        }
      }, 10000);
    } else {
      clearStreamingTimeout();
    }

    return () => clearStreamingTimeout();
  }, [status, clearStreamingTimeout, stop, reloadMessages, tryReconnect]);

  // Update lastStreamingEventRef when messages change during streaming
  useEffect(() => {
    if (status === 'streaming') {
      lastStreamingEventRef.current = Date.now();
    }
  }, [messages, status]);

  // Error handler with specific feedback
  useEffect(() => {
    if (error) {
      const msg = (error as any)?.message || String(error);
      console.error('Chat stream error:', msg, error);

      // The user stopped the turn — any abort surfacing here is expected, not a
      // dropped connection. Clear it silently; don't toast or reconnect.
      if (userStoppedRef.current) {
        clearError();
        stop();
        return;
      }

      const isAuth = msg.includes('401') || msg.includes('auth') || msg.includes('Unauthorized');
      const isQuota = msg.includes('402') || msg.includes('quota_exceeded') || msg.includes('spending limit');
      // Provide actionable feedback based on error type.
      if (isQuota) {
        // Cap was hit between page load and submit — nothing started, don't reconnect.
        toast.error('Monthly spending limit reached. Contact your admin to raise it.');
        clearError();
        stop();
        return;
      } else if (isAuth) {
        toast.error('Session expired. Please refresh the page.');
      } else if (msg.includes('429') || msg.includes('rate')) {
        toast.error('Rate limited. Please wait a moment and try again.');
      } else {
        // A dropped connection commonly surfaces here even though the worker is
        // fine and still generating — reconnect quietly rather than alarming the
        // user, and only toast if there's genuinely nothing to recover.
        toast.message('Reconnecting…');
      }

      clearError();
      stop();
      if (isAuth) return; // can't recover without a fresh session.
      // Re-attach to the still-running worker if possible; otherwise pull the
      // persisted history.
      void tryReconnect().then((attached) => {
        if (!attached) reloadMessages();
      });
    }
  }, [error, clearError, stop, reloadMessages, tryReconnect]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      clearStreamingTimeout();
      reconnectHandleRef.current?.stop();
    };
  }, [clearStreamingTimeout]);

  // Track tool execution state
  useEffect(() => {
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage || lastMessage.role !== 'assistant') {
      setToolsExecuting(false);
      return;
    }

    const allToolParts = lastMessage.parts.filter((part): part is ToolUIPart =>
      typeof part.type === 'string' && part.type.startsWith('tool-')
    );

    const hasExecutingTools = allToolParts.some(part => {
      const state = part.state;
      return state === 'input-streaming' || state === 'input-available' || state === 'approval-requested';
    });

    setToolsExecuting(hasExecutingTools && status === 'streaming');
  }, [messages, status]);

  // Auto-continue (LAST-RESORT SAFETY NET ONLY).
  //
  // Continuation is now handled server-side: the agent worker bounds each segment
  // with maxTurns, and when a run ends without a clean final answer (truncated, or
  // stopped right after a tool with no closing text) it resumes its OWN session to
  // finish — all inside the single billed run — and always returns non-empty text.
  // So a *completed* run reaches us with a real answer and this never fires.
  //
  // We keep a single retry for the one case nothing else can cover: the stream
  // dropped or the run failed before producing ANYTHING and nothing was
  // persisted. A run that clearly did work (tools ran / a document saved) is
  // left alone even if its summary text is briefly late to hydrate — retrying
  // there would spawn a duplicate paid run for a turn that already succeeded.
  useEffect(() => {
    const wasStreaming = prevStatusRef.current === 'streaming' || prevStatusRef.current === 'submitted';
    const isNowReady = status === 'ready';
    prevStatusRef.current = status;

    if (!wasStreaming || !isNowReady || resuming) return;
    // The user stopped this turn — don't reconnect or retry. The stream ending
    // here is the cancellation we asked for, not a dropped connection.
    if (userStoppedRef.current) return;

    let cancelled = false;
    (async () => {
      // FIRST: did the live stream end while the worker is still generating
      // (300s cap / proxy timeout / deploy mid-run)? Re-attach over realtime so
      // progress and the final answer arrive without a manual refresh.
      if (await tryReconnect()) return;
      if (cancelled) return;

      const lastMessage = messages[messages.length - 1];
      const isEmptyAssistant =
        !lastMessage ||
        lastMessage.role !== 'assistant' ||
        // No meaningful text, no produced document, and no tool activity.
        !lastMessage.parts.some((p: any) => {
          if (p.type === 'text') return !!p.text && p.text.trim().length > 0;
          if (typeof p.type !== 'string') return false;
          return p.type.startsWith('tool-'); // any tool ran → real work happened
        });

      // The turn already has content → done, nothing to recover.
      if (lastMessage && lastMessage.role === 'assistant' && !isEmptyAssistant) return;
      if (!isEmptyAssistant) return;

      // The turn looks empty. The run may have actually COMPLETED during the drop
      // window with an answer we never received — render that persisted result
      // instead of burning a fresh run.
      const latest = await findLatestRun(chatId);
      if (cancelled) return;
      if (latest) {
        const parts = runToAssistantParts(latest);
        const hasContent = parts.some(
          (p: any) =>
            (p.type === 'text' && p.text?.trim()) ||
            (typeof p.type === 'string' && p.type.startsWith('tool-')),
        );
        if (isRunTerminal(latest.status) && hasContent) {
          setMessages((prev) => {
            const base = prev.filter((m) => (m as any).id !== `run-${latest.id}`);
            const last = base[base.length - 1] as any;
            const trimmed =
              last && last.role === 'assistant' && last.id !== `run-${latest.id}`
                ? base.slice(0, -1)
                : base;
            return [...trimmed, { id: `run-${latest.id}`, role: 'assistant', parts } as any];
          });
          return;
        }
        // Not terminal after all (race) → attach and keep streaming it.
        if (!isRunTerminal(latest.status) && (await tryReconnect())) return;
      }

      // Genuinely nothing produced or persisted anywhere — last-resort single retry.
      if (!cancelled && autoContinueCountRef.current < MAX_AUTO_CONTINUE) {
        autoContinueCountRef.current += 1;
        console.log(
          `[auto-continue] Empty assistant turn (nothing persisted) — retrying ${autoContinueCountRef.current}/${MAX_AUTO_CONTINUE}`,
        );
        lastStreamingEventRef.current = Date.now();
        sendMessage({ text: 'continue' });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [status, resuming, messages, sendMessage, tryReconnect, chatId, setMessages]);

  // Watch for workflow tool results and update local workflow state
  useEffect(() => {
    if (!activeWorkflow || activeWorkflow.status === 'completed') return;

    // Check the latest assistant message for workflow tool completions
    const lastMsg = messages[messages.length - 1];
    if (!lastMsg || lastMsg.role !== 'assistant') return;

    for (const part of lastMsg.parts) {
      if (typeof (part as any).type !== 'string') continue;
      const p = part as any;

      if (p.type === 'tool-update_workflow_step' || p.type === 'tool-result-update_workflow_step') {
        if (p.state === 'result' && p.result) {
          try {
            const res = typeof p.result === 'string' ? JSON.parse(p.result) : p.result;
            if (res.status === 'success') {
              setActiveWorkflow(prev => {
                if (!prev) return prev;
                if (res.workflowStatus === 'completed') {
                  return { ...prev, status: 'completed' };
                }
                return { ...prev, currentStep: res.currentStep };
              });
            }
          } catch { /* ignore parse errors */ }
        }
      }

      if (p.type === 'tool-update_workflow_data' || p.type === 'tool-result-update_workflow_data') {
        if (p.state === 'result' && p.result) {
          try {
            const res = typeof p.result === 'string' ? JSON.parse(p.result) : p.result;
            if (res.status === 'success' && res.collectedData) {
              setActiveWorkflow(prev => prev ? { ...prev, collectedData: res.collectedData } : prev);
            }
          } catch { /* ignore parse errors */ }
        }
      }
    }
  }, [messages, activeWorkflow]);

  const displayMessages = messages.length > 0 ? messages : stableInitialMessages;

  // Kept in sync with `displayMessages` on every render (a plain assignment,
  // not state) so `handleExport` below can read the latest messages without
  // depending on `displayMessages` directly — that dependency rebuilds the
  // callback (and therefore `headerActionsNode`, which depends on it) on
  // every streamed token, forcing SiteHeader to re-render per token.
  const displayMessagesRef = useRef(displayMessages);
  displayMessagesRef.current = displayMessages;

  // True while we're waiting for the first piece of assistant content — either no
  // assistant message yet (last is the user turn) or an assistant message the
  // stream opened but hasn't filled. Used to keep "Thinking…" visible across the
  // worker's start-up gap (background run: queued → running → first token).
  const isAwaitingFirstContent = (() => {
    const lm = displayMessages[displayMessages.length - 1] as any;
    if (!lm) return false;
    if (lm.role === 'user') return true;
    if (lm.role === 'assistant') {
      const parts = lm.parts ?? [];
      return !parts.some((p: any) =>
        (p.type === 'text' && p.text) ||
        (p.type === 'reasoning' && p.text) ||
        (typeof p.type === 'string' && p.type.startsWith('tool-')) ||
        p.type === 'source-url');
    }
    return false;
  })();

  // A run is in flight from ANY source: the live useChat HTTP stream, a
  // post-refresh resume, or a mid-turn realtime reconnect. The Stop button and
  // the working indicators key off this — NOT the useChat `status` alone, which
  // is idle ('ready') whenever we're tailing the run over PocketBase realtime.
  const isRunActive =
    status === 'submitted' || status === 'streaming' || resuming || reconnecting;

  const handleApproveConnectorAction = useCallback(
    async (action: ConnectorActionData) => {
      if (isRunActive) {
        toast.error('LISA is still working. Wait for this response to finish, then confirm.');
        throw new Error('Cannot approve a connector action while a run is still active.');
      }
      if (submittingRef.current) {
        toast.error('Another message is already being sent.');
        throw new Error('Another message is already being sent.');
      }
      if (!pb.authStore.token) {
        toast.error('You must be logged in to approve this action.');
        throw new Error('Missing auth token.');
      }
      const response = await fetch(`/api/connector-actions/${encodeURIComponent(action.id)}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${pb.authStore.token}` },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(body?.error || 'Could not approve the connected-service action');
        throw new Error(body?.error || 'Approval failed');
      }
      approvedConnectorActionRef.current = { actionId: action.id };
      setConnectorActionStatuses((previous) => new Map(previous).set(action.id, 'approved'));
      sendMessage({ text: 'Confirmed — execute the approved connected-service action.' });
    },
    [isRunActive, sendMessage],
  );

  const handleRejectConnectorAction = useCallback(async (action: ConnectorActionData) => {
    const response = await fetch(`/api/connector-actions/${encodeURIComponent(action.id)}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pb.authStore.token}` },
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast.error(body?.error || 'Could not reject the connected-service action');
      throw new Error(body?.error || 'Rejection failed');
    }
    setConnectorActionStatuses((previous) => new Map(previous).set(action.id, 'rejected'));
  }, []);

  const handleSubmit = useCallback(async (message: PromptInputMessage) => {
    if (isRunActive) {
      // Stop everything feeding this turn: the live HTTP stream AND any realtime
      // tail from a resume/reconnect. Disconnecting no longer cancels the server
      // run, so explicitly request server-side cancellation too. The flag keeps
      // the auto-reconnect/auto-continue effects from re-attaching during the
      // brief window before the server acts on the cancel.
      userStoppedRef.current = true;
      stop();
      stopReconnect();
      resumeHandleRef.current?.stop();
      resumeHandleRef.current = null;
      setResuming(false);
      void cancelActiveRun(chatId);
      return;
    }
    // Already sending this turn (e.g. still uploading attachments) — ignore a
    // repeat click or Enter-key press rather than starting a second upload
    // and a duplicate message. Checked synchronously so it can't race a
    // fast double-submit that fires before the disabled button re-renders.
    if (submittingRef.current) {
      return;
    }
    // The assistant operates on a case (vault search, document generation, etc.),
    // so a case must be selected before chatting.
    if (!selectedCase) {
      toast.error('Select a case first — the assistant works within a case.');
      return;
    }
    if (isOverCap) {
      toast.error('Monthly spending limit reached. Contact your admin to raise it.');
      return;
    }
    const hasText = Boolean(message.text);
    const hasAttachments = Boolean(message.files?.length);
    const hasDocs = attachedDocsRef.current.length > 0;
    if (!(hasText || hasAttachments || hasDocs)) {
      return;
    }

    submittingRef.current = true;
    try {
      lastStreamingEventRef.current = Date.now();
      autoContinueCountRef.current = 0; // fresh user turn — allow one auto-continue
      userStoppedRef.current = false; // a new send re-enables reconnect/continue

      // Dropped files are uploaded to the case vault FIRST and attached by
      // reference. They used to be base64'd into the request body, which landed in
      // `agent_runs.input_message` — a field capped at 5MB, so more than ~3.6MB of
      // attachments failed the whole send with an opaque 500. Now the request
      // carries only {id, name}, identical to the vault picker.
      // Throwing (rather than returning) on an attachment failure matters: PromptInput
      // only clears the composer when onSubmit RESOLVES, so a throw keeps the user's
      // files attached for a retry instead of silently discarding them.
      let uploadedDocs: { id: string; name: string }[] = [];
      if (hasAttachments) {
        const { files: dropped, unreadable } = await filesFromAttachments(message.files ?? []);
        for (const name of unreadable) toast.error(`Could not read ${name}. Please re-attach it.`);

        const { accepted, rejected } = validateAttachments(dropped);
        for (const r of rejected) toast.error(`${r.name}: ${r.reason}`);
        if (accepted.length === 0) throw new Error('No attachment could be uploaded');

        setUploadingAttachments({ done: 0, total: accepted.length });
        try {
          const result = await uploadChatAttachments({
            caseId: selectedCase.id,
            files: accepted,
            onProgress: (p) => setUploadingAttachments({ done: p.done, total: p.total }),
          });
          for (const f of result.failed) toast.error(`Failed to upload ${f.name}: ${f.reason}`);
          uploadedDocs = result.attached;
          // Every file failed — don't send a message that claims to have attachments.
          if (uploadedDocs.length === 0) throw new Error('All attachment uploads failed');
        } catch (error) {
          console.error('Attachment upload failed:', error);
          toast.error('Failed to upload attachments. Please try again.');
          throw error;
        } finally {
          setUploadingAttachments(null);
        }
      }

      try {
        // Merge uploads into the ref that prepareSendMessagesRequest drains at send
        // time. Assign the ref directly rather than going through addAttachedDocs —
        // that setter updates the ref inside a state updater, which React may not
        // have run by the time sendMessage reads it.
        if (uploadedDocs.length > 0) {
          const seen = new Set(attachedDocsRef.current.map((d) => d.id));
          const merged = [...attachedDocsRef.current, ...uploadedDocs.filter((d) => !seen.has(d.id))];
          attachedDocsRef.current = merged;
          setAttachedDocs(merged);
        }

        const totalDocs = attachedDocsRef.current.length;
        // Put the attachments ON the message, not just in the request. The
        // sent-message renderer reads `message.parts` for file entries, and the
        // edit path re-reads them to recover what to re-send — without this a sent
        // message shows no chips and editing it drops every file.
        const files = await buildAttachmentFileParts(attachedDocsRef.current);
        sendMessage({
          text: message.text || (totalDocs > 0 ? 'Review the attached document(s).' : 'Sent with attachments'),
          ...(files.length ? { files: files as unknown as FileUIPart[] } : {}),
        });
        setInput('');
        // The attached docs were drained into the request by prepareSendMessagesRequest;
        // clear the chip UI now.
        setAttachedDocs([]);
      } catch (error) {
        console.error('Error sending message:', error);
        toast.error('Failed to send message. Please try again.');
      }
    } finally {
      submittingRef.current = false;
    }
  }, [isRunActive, status, stop, stopReconnect, sendMessage, selectedCase, chatId, isOverCap]);

  const handleDocusignDocumentApproved = useCallback(
    async (document: GeneratedDocumentCard) => {
      if (isRunActive) {
        throw new Error('LISA is still working. Wait for the current run to finish, then proceed to DocuSign.');
      }
      if (!selectedCase) {
        throw new Error('Select a case first — DocuSign routing needs the case vault document.');
      }
      if (isOverCap) {
        throw new Error('Monthly spending limit reached. Contact your admin to raise it.');
      }
      if (submittingRef.current) {
        throw new Error('Another message is already being sent.');
      }

      submittingRef.current = true;
      try {
        lastStreamingEventRef.current = Date.now();
        autoContinueCountRef.current = 0;
        userStoppedRef.current = false;
        planFirstRef.current = false;
        setPlanFirst(false);
        sendMessage({
          text:
            `Approved ${document.filename} for DocuSign. ` +
            `Use this exact approved vault document for any DocuSign routing ` +
            `(document id: ${document.id}). If signer names/emails or routing details were not already provided, ` +
            `ask for them before requesting the DocuSign connector action. Do not create an entirely different ` +
            `replacement document or remove/downgrade declared signing/date fields after approval. Two distinct ` +
            `preflight errors need two different responses: (1) an UNDECLARED anchor (e.g. \\d1\\ or \\d2\\ reported ` +
            `as not declared) means keep this exact document as-is and declare the matching anchor field in the ` +
            `envelope payload instead — do not edit the document for this. (2) A PHYSICALLY MISPLACED anchor (e.g. ` +
            `"too far to the right of its visible label", "not on a writable line", or similar placement errors) ` +
            `means the anchor's position inside this document is the bug — fix ONLY that anchor's position in this ` +
            `same approved document (keep all other visible content, labels, and declared fields unchanged), save ` +
            `it, and ask for re-approval before routing. Do not stop and ask permission for case (2); regenerating ` +
            `to fix a misplaced anchor is expected and allowed.`,
          // The model still needs the full instruction above — only the chat bubble
          // shown to the human is shortened (see the user-message renderer, which
          // prefers metadata.displayText). Without this, clicking one Approve
          // button renders as if the user typed several paragraphs of DocuSign
          // preflight instructions themselves.
          metadata: { displayText: `Approved ${document.filename} for DocuSign.` } as any,
        });
      } finally {
        submittingRef.current = false;
      }
    },
    [isRunActive, selectedCase, isOverCap, sendMessage],
  );

  const handleDocusignDraftContinue = useCallback(
    async (draft: { senderViewUrl?: string; draftRequestId?: string }) => {
      if (!draft.draftRequestId) {
        throw new Error('This DocuSign draft is missing its draft request id. Ask LISA to check the draft status.');
      }
      if (isRunActive) {
        throw new Error('LISA is still working. Wait for the current run to finish, then continue.');
      }
      if (!selectedCase) {
        throw new Error('Select a case first — DocuSign sending needs the original case context.');
      }
      if (isOverCap) {
        throw new Error('Monthly spending limit reached. Contact your admin to raise it.');
      }
      if (submittingRef.current) {
        throw new Error('Another message is already being sent.');
      }

      submittingRef.current = true;
      try {
        lastStreamingEventRef.current = Date.now();
        autoContinueCountRef.current = 0;
        userStoppedRef.current = false;
        planFirstRef.current = false;
        setPlanFirst(false);
        sendMessage({
          text:
            `I finished reviewing the DocuSign draft. Request the final send confirmation for ` +
            `docusign_send_approved_draft using this exact draftRequestId: ${draft.draftRequestId}. ` +
            `Do not create a new draft, do not reuse the vault document id, and do not send without the confirmation card.`,
          metadata: { displayText: 'I finished reviewing the DocuSign draft. Continue.' } as any,
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not continue DocuSign routing');
        throw error;
      } finally {
        submittingRef.current = false;
      }
    },
    [isRunActive, selectedCase, isOverCap, sendMessage],
  );

  useEffect(() => {
    const draftRequestId = docusignReturnDraftRequestId?.trim();
    if (!draftRequestId || docusignReturnHandledRef.current === draftRequestId) return;
    docusignReturnHandledRef.current = draftRequestId;

    let cancelled = false;
    const clearReturnParams = () => {
      if (typeof window === 'undefined') return;
      const url = new URL(window.location.href);
      url.searchParams.delete('docusignReturn');
      url.searchParams.delete('docusignDraftRequestId');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    };

    (async () => {
      try {
        if (!pb.authStore.token) throw new Error('You must be logged in to continue DocuSign routing.');
        const response = await fetch(`/api/connector-actions/${encodeURIComponent(draftRequestId)}/docusign-draft`, {
          headers: { Authorization: `Bearer ${pb.authStore.token}` },
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(typeof payload?.error === 'string' ? payload.error : 'Could not restore the DocuSign draft.');
        }
        const draft = payload?.draft;
        if (!draft?.draftRequestId) throw new Error('DocuSign returned without a usable draft reference.');
        if (draft.chatId && draft.chatId !== chatId) throw new Error('This DocuSign draft belongs to a different chat.');
        if (!cancelled) {
          setReturnedDocusignDraft({
            draftRequestId: draft.draftRequestId,
            senderViewUrl: typeof draft.senderViewUrl === 'string' ? draft.senderViewUrl : undefined,
          });
          toast.success('DocuSign review complete. Ready for final send confirmation.');
        }
      } catch (error) {
        if (!cancelled) toast.error(error instanceof Error ? error.message : 'Could not restore the DocuSign draft.');
      } finally {
        clearReturnParams();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [chatId, docusignReturnDraftRequestId]);

  const handleWorkflowSelect = useCallback((template: WorkflowTemplateItem) => {
    const def = template.workflowDefinition || {};
    const steps = Array.isArray(def.steps) ? def.steps : [];
    setActiveWorkflow({
      templateId: template.id,
      templateName: template.name,
      currentStep: 1,
      totalSteps: steps.length,
      status: 'active',
      collectedData: {},
      startedAt: new Date().toISOString(),
      steps: steps.map((s: any, i: number) => ({
        id: s.id || `step_${i + 1}`,
        name: s.name || `Step ${i + 1}`,
        instructions: s.instructions || s.description || '',
        authorizedTools: s.authorizedTools || [],
        authorizedAgents: s.authorizedAgents || [],
      })),
    });
    setActionMenuOpen(false);
    toast.success(`Workflow "${template.name}" attached`);
  }, []);

  const handleWorkflowDetach = useCallback(() => {
    setActiveWorkflow(null);
    toast('Workflow detached');
  }, []);

  const handleRegenerate = useCallback(() => {
    lastStreamingEventRef.current = Date.now();
    regenerate();
  }, [regenerate]);

  const handleEditStart = useCallback((messageId: string, currentText: string) => {
    setEditingMessageId(messageId);
    setEditingText(currentText);
  }, []);

  const handleEditCancel = useCallback(() => {
    setEditingMessageId(null);
    setEditingText('');
  }, []);

  const handleEditSubmit = useCallback(() => {
    if (!editingMessageId || !editingText.trim()) return;

    const messageIndex = messages.findIndex(m => m.id === editingMessageId);
    if (messageIndex === -1) return;

    // Truncate all messages from the edited message onward
    const truncated = messages.slice(0, messageIndex);
    setMessages(truncated);

    // Tell the backend to branch the persisted history at this point too — drop
    // the edited message and everything after it — so the worker doesn't rebuild
    // context from the stale tail. priorCount mirrors the local slice above;
    // messageId lets the server branch precisely for reloaded (DB-backed) messages.
    editCutoffRef.current = { messageId: editingMessageId, priorCount: messageIndex };

    // Clear editing state
    setEditingMessageId(null);
    setEditingText('');

    // Carry the original message's attachments into the edited turn. The ref was
    // drained by the first send, so without this the edit goes out as text only
    // and the agent silently loses every file the user attached.
    const editedMessage = messages[messageIndex];
    const carriedFiles = ((editedMessage as { parts?: unknown }).parts ?? []) as unknown[];
    const carriedDocs = filePartsToAttachedDocs(carriedFiles);
    attachedDocsRef.current = carriedDocs;
    const fileParts = carriedFiles.filter(
      (p) => (p as { type?: string })?.type === 'file' && (p as { docId?: string })?.docId,
    );

    // Send the edited text as a new message
    lastStreamingEventRef.current = Date.now();
    autoContinueCountRef.current = 0; // fresh user turn — allow one auto-continue
    sendMessage({
      text: editingText.trim(),
      ...(fileParts.length ? { files: fileParts as unknown as FileUIPart[] } : {}),
    });
  }, [editingMessageId, editingText, messages, setMessages, sendMessage]);

  const handleAttachmentPreviewClick = useCallback(
    (data: { url?: string; filename?: string; mediaType?: string }) => {
      const url = data.url;
      if (!url) return;
      openDoc({
        name: data.filename || 'Attachment',
        url,
        fileType: data.mediaType,
      });
    },
    [openDoc]
  );

  const handleImprove = useCallback(async () => {
    if (!input.trim() || isImproving) return;

    setIsImproving(true);
    try {
      const response = await fetch('/api/ai/refine', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pb.authStore.token}`,
        },
        body: JSON.stringify({ lastResponse: input }),
      });

      if (!response.ok) {
        throw new Error('Failed to improve message');
      }

      const data = await response.json();
      const enhanced = data.enhancedDescription;

      setInput(enhanced);
      toast.success('Message improved!');
    } catch (error) {
      console.error('Error improving message:', error);
      toast.error('Failed to improve message');
    } finally {
      setIsImproving(false);
    }
  }, [input, isImproving, setInput]);

  const [chatTitle, setChatTitle] = useState(chatMetadata?.title || 'New Chat');

  useEffect(() => {
    setChatTitle(chatMetadata?.title || 'New Chat');
  }, [chatMetadata?.title]);

  // --- Global header wiring ---------------------------------------------
  // This component owns the chat's title and controls; instead of rendering
  // its own header bar (which used to stack under the global breadcrumb), it
  // pushes the title into the breadcrumb and its actions into the global
  // header's action slot. Only done once a real thread is loaded (chatId is
  // always present when this component mounts — the route layer creates the
  // chat record before rendering — but this stays defensive).
  const [shareOpen, setShareOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState(chatTitle);
  const [isSavingTitle, setIsSavingTitle] = useState(false);

  useEffect(() => {
    if (!renameOpen) setRenameValue(chatTitle);
  }, [chatTitle, renameOpen]);

  const handleSaveTitle = useCallback(async () => {
    const trimmed = renameValue.trim();
    const newTitle = trimmed || 'New Chat';
    if (newTitle === chatTitle) {
      setRenameOpen(false);
      return;
    }
    setIsSavingTitle(true);
    try {
      const response = await fetch(`/api/assistant/${chatId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${pb.authStore.token}`,
        },
        body: JSON.stringify({ title: newTitle }),
      });
      if (!response.ok) throw new Error('Failed to update title');
      setChatTitle(newTitle);
      setRenameOpen(false);
      toast.success('Title updated successfully');
    } catch (error) {
      console.error('Failed to update title:', error);
      toast.error('Failed to update title');
    } finally {
      setIsSavingTitle(false);
    }
  }, [renameValue, chatTitle, chatId]);

  const handleNewThread = useCallback(() => {
    router.push(caseId ? `/dashboard/${caseId}/assistant/new` : '/dashboard');
  }, [router, caseId]);

  const handleHistory = useCallback(() => {
    router.push(caseId ? `/dashboard/${caseId}/assistant` : '/dashboard');
  }, [router, caseId]);

  const handleExport = useCallback(() => {
    try {
      const payload = {
        chatId,
        title: chatTitle,
        exportedAt: new Date().toISOString(),
        messages: displayMessagesRef.current,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `chat-${chatId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Export failed:', err);
      toast.error('Failed to export chat');
    }
  }, [chatId, chatTitle]);

  useHeaderTitle(chatId ? chatTitle : undefined);

  // "Open in Editor": converts an assistant answer's markdown into a new
  // `editor_docs` record, then either opens it in the side artifact panel
  // (lg+, Phase 2.6 — no navigation, matches the panel's doc-preview UX) or
  // navigates to the full editor page (below lg, unchanged). Markdown -> HTML
  // via `marked`, then HTML -> tiptap JSON via `@tiptap/core`'s `generateJSON`
  // using the exact extension set EditorPane's `useEditor` is configured with
  // (components/editor/extensions.ts) — a divergent schema would silently
  // drop nodes/marks the editor can't parse. The `editor_docs` collection may
  // not exist yet on every deployment (its creation rides the same pending
  // one-time `setup:pb` run as the rest of the Editor feature), so this fails
  // gracefully with a toast rather than crashing the chat.
  const [openingInEditorId, setOpeningInEditorId] = useState<string | null>(null);
  const handleOpenInEditor = useCallback(async (key: string, markdown: string) => {
    if (!caseId) {
      toast.error('Open a case to use the Editor');
      return;
    }
    const userId = pb.authStore.record?.id;
    if (!userId) {
      toast.error('Session expired. Please log in again.');
      return;
    }
    setOpeningInEditorId(key);
    try {
      const html = await marked.parse(markdown);
      const json = generateJSON(html, getEditorExtensions());
      const plainText = generateText(json, getEditorExtensions());
      const snippet = deriveSnippet(plainText);
      const title = chatTitle || 'Untitled document';
      const created = await pb.collection('editor_docs').create({
        caseId,
        userId,
        title,
        content: json,
        snippet,
      });
      if (isLargeViewport) {
        setArtifact({ kind: 'editor', docId: created.id, title });
      } else {
        router.push(`/dashboard/${caseId}/editor/${created.id}`);
      }
    } catch (err) {
      console.error('Failed to open in editor:', err);
      const status = (err as { status?: number; response?: { status?: number } } | null)?.status
        ?? (err as { response?: { status?: number } } | null)?.response?.status;
      toast.error(status === 404 ? "Editor isn't set up on this workspace yet" : 'Failed to open in editor');
    } finally {
      setOpeningInEditorId(null);
    }
  }, [caseId, chatTitle, router, isLargeViewport]);

  // Memoized so this doesn't get rebuilt (and re-pushed into the shared header
  // context) on every render — the chat re-renders per streamed token, but the
  // header controls only need to change when their own state actually does.
  const headerActionsNode = useMemo(
    () =>
      chatId ? (
      <>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setShareOpen(true)}
          className="h-8 w-8 text-muted-foreground hover:text-foreground"
          aria-label="Share chat"
          title="Share with collaborators"
        >
          <UserPlus className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleExport}
          className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground hidden lg:inline-flex"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export</span>
        </Button>
        <Button variant="outline" size="sm" onClick={handleNewThread} className="h-8 gap-1.5 text-xs">
          <Plus className="h-3.5 w-3.5" />
          <span>New chat</span>
        </Button>
        <Button variant="outline" size="sm" onClick={handleHistory} className="h-8 gap-1.5 text-xs">
          <HistoryIcon className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Chat history</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" aria-label="More options">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            <DropdownMenuItem onClick={() => setRenameOpen(true)}>
              <PencilIcon className="h-3.5 w-3.5" />
              Rename chat
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <CollaborationDialog open={shareOpen} onOpenChange={setShareOpen} />

        <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Rename chat</DialogTitle>
            </DialogHeader>
            <Input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveTitle();
                }
              }}
              disabled={isSavingTitle}
              placeholder="Enter chat title"
              autoFocus
            />
            <DialogFooter>
              <Button variant="outline" onClick={() => setRenameOpen(false)} disabled={isSavingTitle}>
                Cancel
              </Button>
              <Button onClick={handleSaveTitle} disabled={isSavingTitle}>
                {isSavingTitle ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </>
      ) : null,
    [
      chatId,
      shareOpen,
      renameOpen,
      renameValue,
      isSavingTitle,
      handleExport,
      handleNewThread,
      handleHistory,
      handleSaveTitle,
    ]
  );
  useHeaderActions(headerActionsNode);

  // Count documents in folder
  const countDocumentsInFolder = useCallback(async (folderId: string): Promise<number> => {
    if (!selectedCase) return 0;
    try {
      const children = await pb.collection('documents').getFullList({
        filter: `caseId="${selectedCase.id}" && parent="${folderId}"`,
      });
      let count = 0;
      for (const child of children as { fileType?: string; id: string }[]) {
        if (child.fileType === 'folder') {
          count += await countDocumentsInFolder(child.id);
        } else {
          count += 1;
        }
      }
      return count;
    } catch (error) {
      console.error('Error counting documents in folder:', error);
      return 0;
    }
  }, [selectedCase]);

  // Fetch vault files
  const fetchVaultFiles = useCallback(async (folderId: string | null = null) => {
    if (!selectedCase) {
      setVaultFiles([]);
      return;
    }
    setLoadingVaultFiles(true);
    try {
      let filter = `caseId="${selectedCase.id}"`;
      if (folderId) {
        filter += ` && parent="${folderId}"`;
      } else {
        filter += ` && (parent="" || parent=null)`;
      }
      const response = await dataHelpers.fetchCollectionData("documents", {
        sort: "-created",
        filter,
      });
      if (response.success && response.records) {
        const docs = await Promise.all(
          (response.records as any[]).map(async (doc: any) => {
            const baseDoc: VaultFile = {
              id: doc.id,
              name: doc.name,
              file: doc.file,
              fileType: doc.fileType || 'unknown',
              fileSize: doc.fileSize || 0,
              caseId: doc.caseId,
              uploadedBy: doc.uploadedBy,
              created: doc.created,
              parent: doc.parent,
            };
            if (doc.fileType === 'folder') {
              const count = await countDocumentsInFolder(doc.id);
              return { ...baseDoc, documentCount: count };
            }
            return baseDoc;
          })
        );
        const sorted = docs.sort((a, b) => {
          if (a.fileType === 'folder' && b.fileType !== 'folder') return -1;
          if (a.fileType !== 'folder' && b.fileType === 'folder') return 1;
          const dateA = new Date(a.created).getTime();
          const dateB = new Date(b.created).getTime();
          return dateB - dateA;
        });
        setVaultFiles(sorted);
      } else {
        setVaultFiles([]);
      }
    } catch (error) {
      console.error('Failed to fetch vault files:', error);
      toast.error('Failed to load vault files');
      setVaultFiles([]);
    } finally {
      setLoadingVaultFiles(false);
    }
  }, [selectedCase, countDocumentsInFolder]);

  useEffect(() => {
    if (!selectedCase) {
      setVaultFiles([]);
    }
  }, [selectedCase]);

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Single delayed title check after 5s
  useEffect(() => {
    if (chatTitle !== 'New Chat' || displayMessages.length === 0) return;

    const hasUserMessage = displayMessages.some(m => m.role === 'user');
    if (!hasUserMessage) return;

    const timeout = setTimeout(async () => {
      try {
        const pbResponse = await pb.collection('chats').getOne(chatId);
        const newTitle = pbResponse.metadata?.title;
        if (newTitle && newTitle !== 'New Chat' && newTitle !== chatTitle) {
          setChatTitle(newTitle);
        }
      } catch {
        // Silently fail
      }
    }, 5000);

    return () => clearTimeout(timeout);
  }, [chatId, chatTitle, displayMessages.length]);

  // `openDocKey` lets a document card tell whether the reader is currently
  // looking at the document it just edited, so an agent edit can re-point the
  // panel instead of leaving stale text on screen. On lg+ viewports previews go
  // to this local artifact panel rather than the viewer overlay, so the overlay's
  // tab list alone would always look empty here.
  const openDocKey =
    artifact?.kind === 'doc' ? (artifact.doc.id ?? artifact.doc.url) : undefined;
  const artifactRouting = useMemo(
    () => ({
      openDoc,
      openDocKey,
      onDocusignDocumentApproved: handleDocusignDocumentApproved,
      docusignActionBusy: isRunActive,
    }),
    [openDoc, openDocKey, handleDocusignDocumentApproved, isRunActive],
  );

  return (
    <ArtifactRoutingContext.Provider value={artifactRouting}>
    <div className="flex flex-col h-full w-full relative">
      <div className="flex-1 min-h-0 overflow-hidden">
        <div className="max-w-full mx-auto p-2 relative size-full h-full">
          {/* The panel group always wraps the conversation; the right panel
              only mounts when a doc is open in the artifact panel (Phase 2.4).
              Closed, this renders as a single 100%-wide panel — visually and
              behaviorally identical to the pre-2.4 layout.
              Deliberately NOT keyed on open/closed: keying the group forces
              React to unmount/remount the whole conversation subtree on every
              toggle, resetting scroll position, collapsed reasoning/activity
              state, and input focus. Instead we rely on react-resizable-panels
              (v4) itself: each Panel keeps a stable id via useId() across
              re-renders (unaffected by a sibling mounting/unmounting), and the
              library caches layouts keyed by the *set* of currently-registered
              panel ids. Unmounting the right panel changes that id-set, so the
              cache misses and the layout is recomputed from each panel's live
              defaultSize prop — which we already flip to 100% for the left
              panel when artifact is falsy — so the left panel provably
              fills the full width on close without remounting. */}
          <ResizablePanelGroup
            orientation="horizontal"
            className="h-full"
          >
          <ResizablePanel
            defaultSize={artifact ? '55%' : '100%'}
            minSize="40%"
            className="flex min-h-0 h-full flex-col overflow-hidden"
          >
          <div className="flex flex-col h-full">
            {/* Workflow progress banner removed — not needed by users */}
            <Conversation className="flex-1 min-h-0">
              <ConversationContent className="max-w-3xl mx-auto pt-6">
                    {displayMessages.length === 0 && status !== 'streaming' && !resuming && (
                      <div className="flex h-full min-h-[60vh] flex-col items-center justify-center px-4 text-center">
                        <h2 className="text-3xl font-semibold tracking-tight">How can I help?</h2>
                        <p className="mt-2 max-w-md text-sm text-muted-foreground">
                          Ask a legal question, search real case law, or work with your case vault.
                        </p>
                        {selectedCase && (
                          <div className="mt-7 flex flex-wrap items-center justify-center gap-2 max-w-xl">
                            {EMPTY_SUGGESTIONS.map((s) => (
                              <button
                                key={s.label}
                                type="button"
                                onClick={() => {
                                  setInput(s.prompt);
                                  setTimeout(() => {
                                    promptInputWrapperRef.current
                                      ?.querySelector<HTMLTextAreaElement>('textarea[name="message"]')
                                      ?.focus();
                                  }, 0);
                                }}
                                className="group inline-flex items-center gap-2 rounded-full border border-border/60 bg-background/40 px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-border hover:bg-muted/50 hover:text-foreground"
                              >
                                <s.icon className="size-3.5 text-muted-foreground/70 transition-colors group-hover:text-foreground" />
                                {s.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {displayMessages.map((message) => {
                      const sourceParts = message.parts.filter((part) => part.type === 'source-url');
                      const toolParts = message.parts.filter((part): part is ToolUIPart =>
                        typeof part.type === 'string' && part.type.startsWith('tool-')
                      );
                      const textParts = message.parts.filter((part) => part.type === 'text');
                      const reasoningParts = message.parts.filter((part) => part.type === 'reasoning');

                      // Collect source-url parts from sub-agent outputs too
                      const allSourceParts = (() => {
                        const collected = [...sourceParts] as Array<{ type: string; url: string }>;
                        const seenUrls = new Set(collected.map(s => (s as any).url));
                        toolParts.forEach(tp => {
                          const rawName = (tp.type as string).replace('tool-', '');
                          if (rawName.endsWith('_agent') && tp.output) {
                            const subParts = (tp.output as any)?.parts || [];
                            subParts
                              .filter((p: any) => p.type === 'source-url' && p.url)
                              .forEach((s: any) => {
                                if (!seenUrls.has(s.url)) {
                                  seenUrls.add(s.url);
                                  collected.push(s);
                                }
                              });
                          }
                        });
                        return collected;
                      })();

                      // Citation sources for THIS answer: inline [[@url]] markers the
                      // model emitted (claim-level — the sources it actually cited in the
                      // text). This drives both the inline chip numbering and the bottom
                      // "Used N sources" summary, so they agree.
                      //
                      // allSourceParts is used ONLY when there are zero inline markers at
                      // all (an older message, or a run whose model didn't comply with the
                      // inline-citation instructions) — a true fallback, not a top-up. Do
                      // NOT union it in whenever inline markers are also present: worker
                      // source-url parts cover every document/section the run verified or
                      // read anywhere (case-law research, statute cross-checks, sub-agent
                      // calls), whether or not the final answer actually relied on it.
                      // Unioning that on top of real inline citations is exactly the
                      // "N read vs M shown" inflation the worker-side extraction in
                      // chat.ts's extractSourceUrls() was built to avoid — it silently
                      // reappeared here, ballooning the bottom count (e.g. to 40+) with
                      // sources that have no corresponding chip anywhere in the text.
                      const citationSources = (() => {
                        const answerText = textParts.map((p: any) => p.text ?? '').join('\n');
                        const rawInline = extractCitationUrls(answerText);
                        // Verification backstop: only trust a [[@url]] marker whose exact
                        // url is among the run's real tool-returned source-url parts — on
                        // ANY domain, not just CourtListener/Indian Kanoon/India Code. The
                        // worker now tracks WebFetch (the exact url it requested) and
                        // WebSearch (urls its own results returned) the same way it tracks
                        // the 3 legal-research tools (see chat.ts's collectVerifiedSourceUrls
                        // / extractWebToolUrls), so there is no longer a "some other domain
                        // is trusted as-is" escape hatch here. The worker itself already
                        // strips a fabricated marker before persisting (stripUnverifiedCitations
                        // in chat.ts/server.ts) — this check is defense-in-depth for whatever
                        // reaches the client regardless (older messages, races, etc.), not the
                        // only line of defense.
                        const verified = new Set(allSourceParts.map((s) => s.url).filter(Boolean));
                        const inline = rawInline.filter((u) => verified.has(u));
                        if (inline.length > 0) return inline;
                        const seen = new Set<string>();
                        const fallback: string[] = [];
                        for (const s of allSourceParts) {
                          if (s.url && !seen.has(s.url)) {
                            seen.add(s.url);
                            fallback.push(s.url);
                          }
                        }
                        return fallback;
                      })();
                      // Streamdown config bound to this answer's sources (for chip numbering).
                      const citationComponents = buildCitationComponents(citationSources);

                      const isLastMessage = message.id === displayMessages.at(-1)?.id;
                      // Keyed off isRunActive, not the useChat `status` alone. A run
                      // tailed over PocketBase realtime — after a refresh, or when the
                      // live SSE stream drops mid-turn — reports status 'ready' while
                      // the run is very much in flight, which silently hid the reasoning,
                      // the step timeline and the sub-agent panels for exactly the long
                      // runs that need them most. That is the "sometimes there's no
                      // live status" case: it depended on whether the stream survived.
                      const isStreaming = isRunActive && isLastMessage;

                      return (
                        <div key={message.id}>
                          {message.role === 'assistant' && (() => {
                            const hasTextResponse = textParts.some((p: any) => p.text?.trim());

                            // Extract sub-agent streaming output for inline display
                            const activeSubAgentParts = toolParts.filter(p => {
                              const rawName = (p.type as string).replace('tool-', '');
                              return rawName.endsWith('_agent') && (
                                p.state === 'input-available' ||
                                p.state === 'input-streaming' ||
                                (p.state === 'output-available' && (p as any).preliminary)
                              );
                            });

                            // Clean step list (document tools become cards; runs grouped).
                            const displaySteps = buildDisplaySteps(toolParts);
                            // Show the auto-collapsed activity panel once the answer is in and
                            // there's actually something to inspect (reasoning or steps).
                            const hasActivity = !isStreaming && (reasoningParts.length > 0 || displaySteps.length > 0);
                            // Live progress rows while streaming: real actions (searches, lookups),
                            // minus drafting scaffolding (covered by the drafting shimmer) and
                            // sub-agents (shown richly below).
                            const liveSteps = isStreaming
                              ? displaySteps.filter((s) => !s.isAgent && !isDraftTool(s.toolPart))
                              : [];

                            return (
                              <>
                                {/* During streaming: show reasoning inline */}
                                {isStreaming && reasoningParts.map((part, i) => (
                                  <Reasoning
                                    key={`${message.id}-reasoning-${i}`}
                                    className="w-full"
                                    isStreaming={i === reasoningParts.length - 1}
                                  >
                                    <ReasoningTrigger />
                                    <ReasoningContent>{part.text}</ReasoningContent>
                                  </Reasoning>
                                ))}

                                {/* During streaming: live step list (real actions appear as they run) */}
                                {isStreaming && liveSteps.length > 0 && (
                                  <div className="mb-2 animate-in fade-in duration-300">
                                    <ActivityTimeline messageId={message.id} steps={liveSteps} reasoningParts={[]} />
                                  </div>
                                )}

                                {/* During streaming: sub-agent thoughts */}
                                {isStreaming && toolParts.length > 0 && !hasTextResponse && (
                                  <div className="mb-4 animate-in fade-in duration-300 space-y-3">
                                    {/* Sub-agent streaming thoughts */}
                                    {activeSubAgentParts.map((toolPart, i) => {
                                      const rawName = (toolPart.type as string).replace('tool-', '');
                                      const agentId = rawName.replace(/_agent$/, '');
                                      const agentLabel = AGENT_LABELS[agentId] || agentId;
                                      const output = toolPart.output as any;

                                      const outputParts = output?.parts || [];
                                      const subReasoning = outputParts.filter((p: any) => p.type === 'reasoning');
                                      const subText = outputParts.filter((p: any) => p.type === 'text' && p.text?.trim());

                                      // Show loading shimmer when sub-agent is processing but has no output yet
                                      if (subReasoning.length === 0 && subText.length === 0) {
                                        return (
                                          <div key={`${message.id}-agent-stream-${i}`} className="pl-4 border-l border-muted-foreground/10 mt-1">
                                            <div className="flex items-center gap-1.5 mb-0.5">
                                              <div className="h-1 w-1 rounded-full bg-muted-foreground/30 animate-pulse" />
                                              <span className="text-[10px] text-muted-foreground/40 font-medium uppercase tracking-wider">
                                                {agentLabel}
                                              </span>
                                            </div>
                                            <div className="flex items-center gap-2 py-1 text-muted-foreground/40 text-xs">
                                              <Loader2Icon className="h-3 w-3 animate-spin" />
                                              <Shimmer duration={1.5}>Drafting...</Shimmer>
                                            </div>
                                          </div>
                                        );
                                      }

                                      return (
                                        <div key={`${message.id}-agent-stream-${i}`} className="pl-4 border-l border-muted-foreground/10 mt-1">
                                          <div className="flex items-center gap-1.5 mb-0.5">
                                            <div className="h-1 w-1 rounded-full bg-muted-foreground/30 animate-pulse" />
                                            <span className="text-[10px] text-muted-foreground/40 font-medium uppercase tracking-wider">
                                              {agentLabel}
                                            </span>
                                          </div>
                                          {subReasoning.map((rp: any, ri: number) => (
                                            <AutoScrollDiv key={ri} active={true} className="max-h-[150px] overflow-y-auto text-[10px] text-muted-foreground/30 leading-snug">
                                              <p>{rp.text}</p>
                                            </AutoScrollDiv>
                                          ))}
                                          {subText.map((tp: any, ti: number) => (
                                            <AutoScrollDiv key={ti} active={true} className="mt-0.5 max-h-[200px] overflow-y-auto text-[11px] leading-[1.4] text-muted-foreground/35 [&_*]:!text-[11px] [&_*]:!leading-[1.4] [&_*]:!text-muted-foreground/35 [&_strong]:!text-muted-foreground/45 [&_h1]:!text-[11px] [&_h2]:!text-[11px] [&_h3]:!text-[11px] [&_ul]:!my-0 [&_ol]:!my-0 [&_p]:!my-0.5 [&_li]:!my-0">
                                              <Streamdown mode="streaming" linkSafety={linkSafetyConfig} remarkPlugins={CITATION_REMARK_PLUGINS as any} components={SECONDARY_CITATION_COMPONENTS} allowedTags={CITATION_ALLOWED_TAGS}>{tp.text}</Streamdown>
                                            </AutoScrollDiv>
                                          ))}
                                        </div>
                                      );
                                    })}

                                    {/* Shimmer while the document is being drafted/saved. The agent
                                        builds the .docx by writing + running a script (Write/Edit/bash)
                                        and then calls save_to_vault — present all of that as "drafting"
                                        so the user never sees the scripting machinery. */}
                                    {toolParts.some(p => {
                                      const name = (p.type as string).replace('tool-', '');
                                      const isDocWork =
                                        name === 'save_to_vault' || name === 'generate_document' ||
                                        name === 'bash' || name === 'Bash' ||
                                        name === 'Write' || name === 'write_file' ||
                                        name === 'Edit' || name === 'str_replace' || name === 'str_replace_editor';
                                      return isDocWork && p.state !== 'output-available' && p.state !== 'output-error';
                                    }) && (
                                      <div className="flex items-center gap-2 py-2 text-muted-foreground/50 text-xs">
                                        <Loader2Icon className="h-3.5 w-3.5 animate-spin" />
                                        <Shimmer duration={1.5}>Drafting the document...</Shimmer>
                                      </div>
                                    )}

                                    {/* Shimmer while waiting for final response after tools complete */}
                                    {activeSubAgentParts.length === 0 && toolParts.length > 0 &&
                                      toolParts.every(p => p.state === 'output-available') && (
                                      <div className="flex items-center gap-2 py-2 text-muted-foreground/50 text-xs">
                                        <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                                        <Shimmer duration={1.5}>Generating response...</Shimmer>
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* After streaming: auto-collapsed activity (reasoning + steps) */}
                                {hasActivity && (
                                  <AgentActivityPanel
                                    messageId={message.id}
                                    steps={displaySteps}
                                    reasoningParts={reasoningParts}
                                  />
                                )}

                                {/* Deliverables (generated documents) — always visible, outside the collapse */}
                                <DocumentCards toolParts={toolParts} />

                                {/* Plan approval card + live execution progress — outside the collapse */}
                                <PlanCards
                                  toolParts={toolParts}
                                  messageId={message.id}
                                  isLastMessage={isLastMessage}
                                  streaming={isStreaming}
                                  busy={status === 'streaming' || status === 'submitted'}
                                  approvedPlanIds={approvedPlanIds}
                                  onApprove={handleApprovePlan}
                                />

                                <ConnectorActionCards
                                  toolParts={toolParts}
                                  isLastMessage={isLastMessage}
                                  streaming={isStreaming}
                                  busy={status === 'streaming' || status === 'submitted'}
                                  statuses={connectorActionStatuses}
                                  onApprove={handleApproveConnectorAction}
                                  onReject={handleRejectConnectorAction}
                                />

                                <DocusignDraftReadyCards
                                  toolParts={toolParts}
                                  busy={status === 'streaming' || status === 'submitted'}
                                  onContinue={handleDocusignDraftContinue}
                                />

                                {/* Text response */}
                                {textParts.map((part, i) => {
                                  const isLastTextPart = i === textParts.length - 1;
                                  const isActivelyStreaming = isStreaming && isLastTextPart;
                                  return (
                                  <Message key={`${message.id}-text-${i}`} from={message.role}>
                                    <MessageContent>
                                      <Streamdown
                                        className="size-full text-sm [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
                                        mode={isActivelyStreaming ? 'streaming' : 'static'}
                                        linkSafety={linkSafetyConfig}
                                        remarkPlugins={CITATION_REMARK_PLUGINS as any}
                                        components={citationComponents}
                                        allowedTags={CITATION_ALLOWED_TAGS}
                                      >
                                        {part.text}
                                      </Streamdown>
                                    </MessageContent>
                                    {isLastMessage && i === textParts.length - 1 && status !== 'streaming' && (
                                      <MessageActions>
                                        <MessageAction
                                          onClick={handleRegenerate}
                                          label="Retry"
                                        >
                                          <RefreshCcwIcon className="size-3" />
                                        </MessageAction>
                                        <MessageAction
                                          onClick={() =>
                                            navigator.clipboard.writeText(part.text)
                                          }
                                          label="Copy"
                                        >
                                          <CopyIcon className="size-3" />
                                        </MessageAction>
                                        <MessageAction
                                          onClick={() => handleOpenInEditor(`${message.id}-text-${i}`, part.text)}
                                          disabled={openingInEditorId === `${message.id}-text-${i}`}
                                          label="Open in Editor"
                                          tooltip="Open in Editor"
                                        >
                                          {openingInEditorId === `${message.id}-text-${i}` ? (
                                            <Loader2Icon className="size-3 animate-spin" />
                                          ) : (
                                            <PenLine className="size-3" />
                                          )}
                                        </MessageAction>
                                      </MessageActions>
                                    )}
                                  </Message>
                                  );
                                })}

                                {/* Sources after response — exactly the inline citations
                                    the agent actually used in the text (or, only when the
                                    answer has none, the worker-tracked sources as a
                                    fallback). Labels are clean source names, not raw
                                    domains/URLs. */}
                                {citationSources.length > 0 && (
                                  <div className="mt-2 mb-4">
                                    <Sources>
                                      <SourcesTrigger count={citationSources.length} />
                                      {citationSources.map((url: string, i: number) => (
                                        <SourcesContent key={`${message.id}-source-${i}`}>
                                          <Source
                                            href={url}
                                            title={sourceLabel(url)}
                                          />
                                        </SourcesContent>
                                      ))}
                                    </Sources>
                                  </div>
                                )}
                              </>
                            );
                          })()}

                          {message.role === 'user' && (() => {
                            const fileParts = message.parts.filter((p) => (p as { type?: string }).type === 'file' || (p as { type?: string }).type === 'image') as Array<{ url?: string; filename?: string; name?: string; mediaType?: string }>;
                            // A handful of user-role sends are synthetic — generated by a
                            // button click (Approve for DocuSign, approve a plan, etc.),
                            // not typed by a human. Those carry a short displayText so the
                            // chat bubble reads like what the person actually did, while the
                            // full instructional text still rides in message.parts to the
                            // model unchanged. Without this, one Approve click would render
                            // as if the human typed several paragraphs themselves.
                            const displayText = (message as unknown as { metadata?: { displayText?: string } }).metadata?.displayText;
                            const rawTextParts = message.parts.filter((p) => p.type === 'text') as Array<{ text?: string }>;
                            const textParts = displayText ? [{ text: displayText }] : rawTextParts;
                            const isEditing = editingMessageId === message.id;
                            const fullText = rawTextParts.map(p => p.text ?? '').join('\n').trim();
                            const canEdit = !displayText && status !== 'streaming' && status !== 'submitted';

                            return (
                              <div className="flex flex-col gap-3">
                                {fileParts.length > 0 && (
                                  <Message from={message.role}>
                                    <MessageContent>
                                      <MessageAttachments>
                                        {fileParts.map((part, i) => (
                                          <MessageAttachment
                                            key={`${message.id}-file-${i}`}
                                            data={{
                                              ...part,
                                              url: part.url ?? '',
                                              filename: part.filename || part.name || (part.mediaType?.startsWith('image/') ? 'Image' : 'Attachment'),
                                              mediaType: part.mediaType ?? '',
                                            } as Parameters<typeof MessageAttachment>[0]['data']}
                                            onPreviewClick={handleAttachmentPreviewClick}
                                          />
                                        ))}
                                      </MessageAttachments>
                                    </MessageContent>
                                  </Message>
                                )}
                                {isEditing ? (
                                  <div className="ml-auto w-full max-w-[95%]">
                                    <div className="rounded-lg border bg-secondary p-3">
                                      <textarea
                                        className="w-full resize-none bg-transparent text-sm text-foreground outline-none min-h-[60px] max-h-[300px]"
                                        value={editingText}
                                        onChange={(e) => {
                                          setEditingText(e.target.value);
                                          // Auto-resize
                                          e.target.style.height = 'auto';
                                          e.target.style.height = e.target.scrollHeight + 'px';
                                        }}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleEditSubmit();
                                          }
                                          if (e.key === 'Escape') {
                                            handleEditCancel();
                                          }
                                        }}
                                        autoFocus
                                      />
                                      <div className="flex items-center justify-end gap-2 mt-2">
                                        <Button
                                          variant="ghost"
                                          size="sm"
                                          onClick={handleEditCancel}
                                          className="h-7 px-2.5 text-xs"
                                        >
                                          Cancel
                                        </Button>
                                        <Button
                                          size="sm"
                                          onClick={handleEditSubmit}
                                          disabled={!editingText.trim()}
                                          className="h-7 px-2.5 text-xs gap-1"
                                        >
                                          <SendIcon className="size-3" />
                                          Send
                                        </Button>
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  textParts.map((part, i) => (
                                    <Message key={`${message.id}-text-${i}`} from={message.role}>
                                      <MessageContent>
                                        <MessageResponse>{part.text ?? ''}</MessageResponse>
                                        {/* v3: which model / effort produced this answer (from the router). */}
                                        {message.role === 'assistant' &&
                                          i === textParts.length - 1 &&
                                          typeof (message as any).metadata?.usage?.routing?.label === 'string' && (
                                            <div
                                              className="mt-2 text-[11px] text-muted-foreground/80"
                                              title={(message as any).metadata?.usage?.routing?.reason ?? undefined}
                                            >
                                              {(message as any).metadata.usage.routing.label}
                                            </div>
                                          )}
                                      </MessageContent>
                                      {canEdit && i === textParts.length - 1 && (
                                        <MessageActions className="ml-auto opacity-0 group-hover:opacity-100 transition-opacity">
                                          <MessageAction
                                            onClick={() => handleEditStart(message.id, fullText)}
                                            label="Edit"
                                          >
                                            <PencilIcon className="size-3" />
                                          </MessageAction>
                                        </MessageActions>
                                      )}
                                    </Message>
                                  ))
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                    {returnedDocusignDraft && (
                      <DocusignReturnedDraftCard
                        draft={returnedDocusignDraft}
                        busy={status === 'streaming' || status === 'submitted'}
                        onContinue={handleDocusignDraftContinue}
                      />
                    )}
                    {/* Loading shimmer — shown whenever a run is in flight (live,
                        resuming, or reconnecting) and no content has arrived yet. */}
                    {isRunActive && isAwaitingFirstContent && (
                      <div className="flex items-center gap-2 py-2 text-muted-foreground text-sm">
                        <Sparkles className="h-4 w-4 animate-pulse" />
                        <Shimmer duration={1.5}>
                          {status === 'submitted' || status === 'streaming'
                            ? 'Thinking...'
                            : reconnecting
                              ? 'Reconnecting…'
                              : resuming
                                ? 'Resuming…'
                                : 'Thinking...'}
                        </Shimmer>
                      </div>
                    )}
                    {/* Working cue when we're tailing a run over realtime (resume
                        after refresh, or a reconnect after the live stream dropped)
                        and content is already on screen — so the shimmer above is
                        hidden. Without this the page looks frozen mid-answer. */}
                    {(resuming || reconnecting) &&
                      status !== 'streaming' &&
                      status !== 'submitted' &&
                      !isAwaitingFirstContent && (
                        <div className="flex items-center gap-2 py-2 text-muted-foreground/70 text-xs">
                          <Loader2Icon className="h-3.5 w-3.5 animate-spin" />
                          <Shimmer duration={1.5}>
                            {reconnecting ? 'Reconnected — still working…' : 'Still working…'}
                          </Shimmer>
                        </div>
                      )}
                  </ConversationContent>
                  <ConversationScrollButton />
                </Conversation>
                <div
                  ref={promptInputWrapperRef}
                  className={cn(
                    "relative rounded-2xl transition-shadow",
                    chatDropActive && "ring-2 ring-primary/40"
                  )}
                  onDragOver={handleChatDocDragOver}
                  onDragLeave={handleChatDocDragLeave}
                  onDrop={handleChatDocDrop}
                >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-full h-10 bg-linear-to-t from-background to-transparent"
                />
                {isOverCap && (
                  <div className="max-w-3xl mx-auto mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                    You&apos;ve reached your monthly limit of {isFinite(effectiveLimit) ? `$${effectiveLimit % 1 === 0 ? effectiveLimit : effectiveLimit.toFixed(2)}` : ''}. New messages are paused — contact your admin to raise it.
                  </div>
                )}
                <PromptInput
                  onSubmit={handleSubmit}
                  className={cn('max-w-3xl mx-auto', voiceActive && 'voice-active')}
                  globalDrop
                  multiple
                  accept={ACCEPTABLE_FILE_ACCEPT}
                  maxFiles={MAX_ATTACHMENTS_PER_MESSAGE}
                  maxFileSize={MAX_ATTACHMENT_BYTES}
                  onAttachmentsAdded={() => {
                    setActionMenuOpen(false);
                    setTimeout(() => {
                      promptInputWrapperRef.current?.querySelector<HTMLTextAreaElement>('textarea[name="message"]')?.focus();
                    }, 0);
                  }}
                >
                  <PromptInputHeader>
                    <PromptInputAttachments>
                      {(attachment) => <PromptInputAttachment data={attachment} />}
                    </PromptInputAttachments>
                    {uploadingAttachments && (
                      <div
                        className="flex items-center gap-2 px-2 py-1 text-xs text-muted-foreground"
                        role="status"
                        aria-live="polite"
                      >
                        <Loader2Icon className="size-3 animate-spin shrink-0" />
                        <span>
                          Uploading {uploadingAttachments.done} of {uploadingAttachments.total} file
                          {uploadingAttachments.total === 1 ? '' : 's'} to the vault…
                        </span>
                      </div>
                    )}
                    <AttachedDocsPreview docs={attachedDocs} onRemove={removeAttachedDoc} />
                    {activeWorkflow && activeWorkflow.status === 'active' && (
                      <div className="flex items-center gap-1.5 px-2 py-1">
                        <span className="inline-flex items-center gap-1.5 text-xs bg-primary/10 text-primary rounded-md px-2 py-1 font-medium">
                          <WorkflowIcon className="size-3" />
                          {activeWorkflow.templateName}
                          <button
                            type="button"
                            className="ml-0.5 hover:text-destructive transition-colors"
                            onClick={handleWorkflowDetach}
                          >
                            <XIcon className="size-3" />
                          </button>
                        </span>
                      </div>
                    )}
                    {planFirst && (
                      /* Plan first now lives in the + menu; this chip keeps the
                         sticky state visible and offers a one-click way off. */
                      <div className="flex items-center gap-1.5 px-2 py-1">
                        <span className="inline-flex items-center gap-1.5 text-xs bg-primary/10 text-primary rounded-md px-2 py-1 font-medium">
                          <ListChecks className="size-3" />
                          Plan first
                          <button
                            type="button"
                            aria-label="Turn off Plan first"
                            className="ml-0.5 hover:text-destructive transition-colors"
                            onClick={() => setPlanFirst(false)}
                          >
                            <XIcon className="size-3" />
                          </button>
                        </span>
                      </div>
                    )}
                  </PromptInputHeader>
                  <PromptInputBody>
                    {voiceActive ? (
                      <VoiceRecordingBar
                        onTranscript={appendTranscript}
                        onAmplitude={handleVoiceAmplitude}
                        onClose={closeVoiceBar}
                        onControlsReady={setVoiceControls}
                        onStatusChange={setVoiceStatus}
                      />
                    ) : (
                      <PromptInputTextarea
                        onChange={(e) => setInput(e.target.value)}
                        value={input}
                        disabled={!selectedCase}
                        placeholder={selectedCase ? undefined : 'Select a case to start chatting…'}
                      />
                    )}
                  </PromptInputBody>
                  <PromptInputFooter>
                    <PromptInputTools>
                      <PromptInputActionMenu open={actionMenuOpen} onOpenChange={setActionMenuOpen}>
                        <PromptInputActionMenuTrigger className="rounded-full" />
                        <PromptInputActionMenuContent>
                          <PromptInputActionAddAttachments />
                          <VaultFileSelector
                            selectedCase={selectedCase}
                            vaultDialogOpen={vaultDialogOpen}
                            setVaultDialogOpen={setVaultDialogOpen}
                            vaultFiles={vaultFiles}
                            loadingVaultFiles={loadingVaultFiles}
                            fetchVaultFiles={fetchVaultFiles}
                            selectedVaultFiles={selectedVaultFiles}
                            setSelectedVaultFiles={setSelectedVaultFiles}
                            formatFileSize={formatFileSize}
                            // Loose files only: an attached folder must not eat
                            // a slot in the file picker's budget.
                            attachedDocCount={looseCount(attachedDocs)}
                            onAttachDocs={addAttachedDocs}
                          />
                          <PromptInputActionMenuItem
                            onSelect={(e) => {
                              e.preventDefault();
                              setWorkflowSelectorOpen(true);
                              setActionMenuOpen(false);
                            }}
                          >
                            <WorkflowIcon className="mr-2 size-4" />
                            Attach Workflow
                          </PromptInputActionMenuItem>
                          <PromptInputActionMenuItem
                            // preventDefault keeps the menu open so the checkmark
                            // reflects the new state immediately.
                            onSelect={(e) => {
                              e.preventDefault();
                              setPlanFirst((v) => !v);
                            }}
                            aria-checked={planFirst}
                            role="menuitemcheckbox"
                            title="The assistant proposes a plan you approve before it does the work"
                          >
                            <ListChecks className="mr-2 size-4" />
                            Plan first
                            {planFirst && <Check className="ml-auto size-4 text-primary" />}
                          </PromptInputActionMenuItem>
                        </PromptInputActionMenuContent>
                      </PromptInputActionMenu>
                    </PromptInputTools>
                    <div className="flex items-center gap-1.5">
                      {messages.length > 0 && (
                        <Context
                          maxTokens={contextUsage.maxTokens}
                          usedTokens={contextUsage.totalTokens}
                          usage={{
                            inputTokens: contextUsage.inputTokens,
                            outputTokens: contextUsage.outputTokens,
                            cachedInputTokens: contextUsage.cachedInputTokens,
                            reasoningTokens: contextUsage.reasoningTokens,
                            totalTokens: contextUsage.totalTokens,
                          } as any}
                        >
                          <ContextTrigger className="h-8 px-2 text-xs gap-1" />
                          <ContextContent side="top" align="end">
                            <ContextContentHeader />
                            <ContextContentBody className="space-y-1.5">
                              <ContextInputUsage />
                              <ContextOutputUsage />
                              <ContextReasoningUsage />
                              <ContextCacheUsage />
                            </ContextContentBody>
                            {!contextUsage.hasActualUsage && (
                              <div className="px-3 pb-2 text-[10px] text-muted-foreground">
                                Estimated from message text
                              </div>
                            )}
                          </ContextContent>
                        </Context>
                      )}
                      <PromptInputButton
                        variant="ghost"
                        onClick={toggleCaseSearch}
                        aria-pressed={caseSearch}
                        aria-label="Case search — let the assistant search real case law"
                        title={
                          caseSearch
                            ? 'Case search is on — the assistant can search real case law. Click to turn off.'
                            : 'Case search is off — case-law search tools are disabled. Click to turn on.'
                        }
                        className={cn(
                          'gap-1.5 transition-colors h-9 px-3 rounded-full',
                          caseSearch
                            ? 'bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400'
                            : 'text-muted-foreground hover:text-foreground hover:bg-muted/60',
                        )}
                      >
                        <Scale className={cn('size-3.5', caseSearch && 'text-emerald-600 dark:text-emerald-400')} />
                        <span
                          className={cn(
                            'text-sm font-medium',
                            caseSearchFlash ? 'inline' : 'hidden sm:inline',
                          )}
                        >
                          {caseSearchFlash ? `Case search is ${caseSearchFlash}` : 'Case search'}
                        </span>
                      </PromptInputButton>
                      <PromptInputButton
                        variant="ghost"
                        onClick={cycleAssistantMode}
                        aria-label={`Mode: ${ASSISTANT_MODE_COPY[assistantMode].label}. Click to change.`}
                        title={`${ASSISTANT_MODE_COPY[assistantMode].label} mode — ${ASSISTANT_MODE_COPY[assistantMode].hint} Click to cycle Quick → Standard → Deep.`}
                        className={cn(
                          'gap-1.5 transition-colors h-9 px-3 rounded-full',
                          assistantMode === 'deep'
                            ? 'bg-violet-500/15 text-violet-600 hover:bg-violet-500/25 dark:text-violet-400'
                            : assistantMode === 'quick'
                              ? 'bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-400'
                              : 'text-muted-foreground hover:text-foreground hover:bg-muted/60',
                        )}
                      >
                        <Gauge className="size-3.5" />
                        <span className="text-sm font-medium hidden sm:inline">{ASSISTANT_MODE_COPY[assistantMode].label}</span>
                      </PromptInputButton>
                      {voiceAccessEnabled ? (
                        voiceActive ? (
                          // Same slot the mic button just occupied — cancels the
                          // recording without keeping anything.
                          <PromptInputButton
                            variant="ghost"
                            onClick={() => voiceControls?.cancel()}
                            disabled={voiceStatus.isStopping}
                            aria-label="Cancel recording"
                            className={cn(
                              "transition-colors h-9 w-9 p-0 rounded-full",
                              "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                            )}
                          >
                            <XIcon className="size-4" />
                          </PromptInputButton>
                        ) : (
                          <PromptInputButton
                            variant="ghost"
                            onClick={() => {
                              if (!selectedCase) {
                                toast.error('Select a case first — the assistant works within a case.');
                                return;
                              }
                              setVoiceActive(true);
                            }}
                            disabled={!selectedCase || status === 'streaming'}
                            aria-label="Speak your message"
                            title="Speak your message — transcribes Telugu and English live"
                            className={cn(
                              "transition-colors h-9 w-9 p-0 rounded-full",
                              "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                            )}
                          >
                            <MicIcon className="size-4" />
                          </PromptInputButton>
                        )
                      ) : null}
                      {input.trim() && (
                        <PromptInputButton
                          variant="ghost"
                          onClick={handleImprove}
                          disabled={isImproving || status === 'streaming'}
                          className={cn(
                            "gap-1.5 transition-colors h-9 px-3 rounded-full",
                            "text-muted-foreground hover:text-foreground hover:bg-muted/60",
                            isImproving && "text-foreground bg-muted/60"
                          )}
                        >
                          {isImproving ? (
                            <Loader2Icon className="size-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="size-3.5" />
                          )}
                          <span className="text-sm font-medium hidden sm:inline">Improve</span>
                        </PromptInputButton>
                      )}
                      <div className="h-5 w-px bg-border/40" />
                      {voiceActive ? (
                        // Same slot the Send button normally occupies — stops the
                        // recording and drops the transcript into the composer for
                        // review; it never sends on its own.
                        <button
                          type="button"
                          onClick={() => voiceControls?.commit()}
                          disabled={voiceStatus.isConnecting || voiceStatus.isStopping}
                          aria-label="Stop and use this transcript"
                          className="rounded-full h-9 w-9 p-0 flex items-center justify-center transition-colors active:scale-95 bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                        >
                          {voiceStatus.isStopping ? (
                            <Loader2Icon className="size-4 animate-spin" />
                          ) : (
                            <CheckIcon className="size-4 stroke-[2.5]" />
                          )}
                        </button>
                      ) : (
                        <PromptInputSubmit
                          status={status}
                          variant="ghost"
                          // Stay clickable while a run is active (from any source) so
                          // the user can always stop it; only gate the *send* action
                          // on case selection / spend cap / an upload already in flight
                          // (a multi-file upload can take real time — without this the
                          // button stays clickable the whole time and a second click
                          // re-uploads the same files as a duplicate message).
                          disabled={(!selectedCase || isOverCap || Boolean(uploadingAttachments)) && !isRunActive}
                          aria-label={isRunActive ? 'Stop' : 'Send'}
                          title={isRunActive ? 'Stop' : 'Send'}
                          className={cn(
                            "rounded-full h-9 w-9 p-0 flex items-center justify-center transition-colors active:scale-95",
                            "bg-neutral-900 text-white hover:bg-neutral-700",
                            "dark:bg-white dark:text-black dark:hover:bg-neutral-200"
                          )}
                        >
                          {isRunActive ? (
                            <SquareIcon className="size-4 fill-current" />
                          ) : (
                            <ArrowRightIcon className="size-4 stroke-[2.5]" />
                          )}
                        </PromptInputSubmit>
                      )}
                    </div>
                  </PromptInputFooter>
                </PromptInput>
                </div>
              </div>
          </ResizablePanel>
          {artifact && (
            <>
              <ResizableHandle withHandle />
              <ResizablePanel defaultSize="45%" minSize="30%" maxSize="60%" className="min-h-0 h-full overflow-hidden">
                <AssistantArtifactPanel
                  artifact={artifact}
                  onClose={() => setArtifact(null)}
                  onOpenFullScreen={(d) => {
                    setArtifact(null);
                    viewer.open(d);
                  }}
                />
              </ResizablePanel>
            </>
          )}
          </ResizablePanelGroup>
            </div>
      </div>

      <WorkflowSelectorDialog
        open={workflowSelectorOpen}
        onOpenChange={setWorkflowSelectorOpen}
        onSelect={handleWorkflowSelect}
      />
    </div>
    </ArtifactRoutingContext.Provider>
  );
}
