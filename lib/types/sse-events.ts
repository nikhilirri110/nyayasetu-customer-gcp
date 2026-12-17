// SSE Event Types for Enhanced Backend API
// Every payload carries { category, timestamp, ... }

export interface BaseSSEEvent {
  category: string;
  timestamp: string;
}

// Meta Stream - First event with session info
export interface MetaStreamEvent extends BaseSSEEvent {
  category: 'meta-stream';
  session_id: string;
  detected_input_type: string;
  available_channels: string[];
}

// Status Stream - Lifecycle phases
export interface StatusStreamEvent extends BaseSSEEvent {
  category: 'status-stream';
  phase: 'started' | 'thinking' | 'tool-start' | 'tool-end' | 'completed' | 'error';
  message?: string;
  details?: Record<string, any>;
}

// Text Stream - Incremental deltas and final complete
export interface TextStreamDeltaEvent extends BaseSSEEvent {
  category: 'text-stream';
  type: 'delta';
  delta: string;
  accumulated: string;
}

export interface TextStreamCompleteEvent extends BaseSSEEvent {
  category: 'text-stream';
  type: 'complete';
  content: string;
}

export type TextStreamEvent = TextStreamDeltaEvent | TextStreamCompleteEvent;

// Tool Stream - Tool execution phases
export interface ToolStreamStartEvent extends BaseSSEEvent {
  category: 'tool-stream';
  phase: 'start';
  tool: string;
  tool_call_id: string;
  input?: any;
}

export interface ToolStreamEndEvent extends BaseSSEEvent {
  category: 'tool-stream';
  phase: 'end';
  tool: string;
  tool_call_id: string;
  output_preview?: string;
  result?: any;
}

export interface ToolStreamErrorEvent extends BaseSSEEvent {
  category: 'tool-stream';
  phase: 'error';
  tool: string;
  tool_call_id: string;
  message: string;
  error?: any;
}

export type ToolStreamEvent = ToolStreamStartEvent | ToolStreamEndEvent | ToolStreamErrorEvent;

// Agent Stream - node transitions
export interface AgentStreamEvent extends BaseSSEEvent {
  category: 'agent-stream';
  phase: 'chain-start' | 'llm-start' | 'llm-end' | 'chain-end' | 'node-start' | 'node-end';
  node_name?: string;
  node_type?: string;
  input?: any;
  output?: any;
  metadata?: Record<string, any>;
}

// Error Stream - Centralized failure surfaces
export interface ErrorStreamEvent extends BaseSSEEvent {
  category: 'error-stream';
  error_type: 'network' | 'validation' | 'execution' | 'timeout' | 'unknown';
  message: string;
  details?: Record<string, any>;
  retry_available?: boolean;
  retry_after?: number; // seconds
}

// Legacy Done Event - Backward compatibility
export interface DoneEvent extends BaseSSEEvent {
  category: 'done';
  content: string;
  thoughts?: string;
  sources?: any[];
  metadata?: Record<string, any>;
}

// Union type for all SSE events
export type SSEEvent = 
  | MetaStreamEvent
  | StatusStreamEvent
  | TextStreamEvent
  | ToolStreamEvent
  | AgentStreamEvent
  | ErrorStreamEvent
  | DoneEvent;

// Event handler types
export type SSEEventHandler<T extends SSEEvent = SSEEvent> = (event: T) => void;

export interface SSEEventHandlers {
  onMetaStream?: SSEEventHandler<MetaStreamEvent>;
  onStatusStream?: SSEEventHandler<StatusStreamEvent>;
  onTextStream?: SSEEventHandler<TextStreamEvent>;
  onToolStream?: SSEEventHandler<ToolStreamEvent>;
  onAgentStream?: SSEEventHandler<AgentStreamEvent>;
  onErrorStream?: SSEEventHandler<ErrorStreamEvent>;
  onDone?: SSEEventHandler<DoneEvent>;
}

// UI State interfaces for new events
export interface ToolExecutionState {
  tool_call_id: string;
  tool: string;
  phase: 'start' | 'end' | 'error';
  startTime: number;
  endTime?: number;
  input?: any;
  output?: any;
  error?: string;
}

export interface AgentNodeState {
  node_name: string;
  node_type: string;
  phase: 'start' | 'end';
  startTime: number;
  endTime?: number;
  input?: any;
  output?: any;
}

export interface SessionState {
  session_id?: string;
  input_type?: string;
  available_channels?: string[];
  current_phase?: string;
  tool_executions: Map<string, ToolExecutionState>;
  agent_nodes: Map<string, AgentNodeState>;
  errors: ErrorStreamEvent[];
}
