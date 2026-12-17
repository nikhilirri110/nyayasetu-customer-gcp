import { 
  SSEEventHandlers, 
  MetaStreamEvent, 
  StatusStreamEvent, 
  TextStreamEvent, 
  ToolStreamEvent, 
  AgentStreamEvent, 
  ErrorStreamEvent, 
  DoneEvent,
  SessionState,
  ToolExecutionState,
  AgentNodeState
} from './types/sse-events';

export class SSEEventHandler {
  private handlers: SSEEventHandlers;
  private sessionState: SessionState;

  constructor(handlers: SSEEventHandlers) {
    this.handlers = handlers;
    this.sessionState = {
      tool_executions: new Map(),
      agent_nodes: new Map(),
      errors: []
    };
  }

  /**
   * Process a raw SSE event and route it to the appropriate handler
   */
  handleEvent(rawEvent: any): void {
    try {
      // Parse the event data
      const eventData = typeof rawEvent === 'string' ? JSON.parse(rawEvent) : rawEvent;
      
      if (!eventData.category) {
        console.warn('SSE event missing category:', eventData);
        return;
      }

      // Route to appropriate handler based on category
      switch (eventData.category) {
        case 'meta-stream':
          this.handleMetaStream(eventData as MetaStreamEvent);
          break;
        case 'status-stream':
          this.handleStatusStream(eventData as StatusStreamEvent);
          break;
        case 'text-stream':
          this.handleTextStream(eventData as TextStreamEvent);
          break;
        case 'tool-stream':
          this.handleToolStream(eventData as ToolStreamEvent);
          break;
        case 'agent-stream':
          this.handleAgentStream(eventData as AgentStreamEvent);
          break;
        case 'error-stream':
          this.handleErrorStream(eventData as ErrorStreamEvent);
          break;
        case 'done':
          this.handleDone(eventData as DoneEvent);
          break;
        default:
          console.warn('Unknown SSE event category:', eventData.category);
      }
    } catch (error) {
      console.error('Error handling SSE event:', error, rawEvent);
    }
  }

  private handleMetaStream(event: MetaStreamEvent): void {
    console.log('Meta stream event:', event);
    
    // Update session state
    this.sessionState.session_id = event.session_id;
    this.sessionState.input_type = event.detected_input_type;
    this.sessionState.available_channels = event.available_channels;
    
    // Call handler
    this.handlers.onMetaStream?.(event);
  }

  private handleStatusStream(event: StatusStreamEvent): void {
    console.log('Status stream event:', event);
    
    // Update session state
    this.sessionState.current_phase = event.phase;
    
    // Call handler
    this.handlers.onStatusStream?.(event);
  }

  private handleTextStream(event: TextStreamEvent): void {
    console.log('Text stream event:', event);
    
    // Call handler
    this.handlers.onTextStream?.(event);
  }

  private handleToolStream(event: ToolStreamEvent): void {
    console.log('Tool stream event:', event);
    
    const toolCallId = event.tool_call_id;
    
    if (event.phase === 'start') {
      // Start tool execution tracking
      const toolState: ToolExecutionState = {
        tool_call_id: toolCallId,
        tool: event.tool,
        phase: 'start',
        startTime: Date.now(),
        input: event.input
      };
      this.sessionState.tool_executions.set(toolCallId, toolState);
    } else if (event.phase === 'end') {
      // End tool execution tracking
      const existingState = this.sessionState.tool_executions.get(toolCallId);
      if (existingState) {
        existingState.phase = 'end';
        existingState.endTime = Date.now();
        existingState.output = event.result;
      }
    } else if (event.phase === 'error') {
      // Error tool execution tracking
      const existingState = this.sessionState.tool_executions.get(toolCallId);
      if (existingState) {
        existingState.phase = 'error';
        existingState.endTime = Date.now();
        existingState.error = event.message;
      }
    }
    
    // Call handler
    this.handlers.onToolStream?.(event);
  }

  private handleAgentStream(event: AgentStreamEvent): void {
    console.log('Agent stream event:', event);
    
    if (event.node_name) {
      const nodeKey = `${event.node_name}_${event.node_type || 'unknown'}`;
      
      if (event.phase === 'node-start' || event.phase === 'chain-start' || event.phase === 'llm-start') {
        // Start node tracking
        const nodeState: AgentNodeState = {
          node_name: event.node_name,
          node_type: event.node_type || 'unknown',
          phase: 'start',
          startTime: Date.now(),
          input: event.input
        };
        this.sessionState.agent_nodes.set(nodeKey, nodeState);
      } else if (event.phase === 'node-end' || event.phase === 'chain-end' || event.phase === 'llm-end') {
        // End node tracking
        const existingState = this.sessionState.agent_nodes.get(nodeKey);
        if (existingState) {
          existingState.phase = 'end';
          existingState.endTime = Date.now();
          existingState.output = event.output;
        }
      }
    }
    
    // Call handler
    this.handlers.onAgentStream?.(event);
  }

  private handleErrorStream(event: ErrorStreamEvent): void {
    console.log('Error stream event:', event);
    
    // Add to session errors
    this.sessionState.errors.push(event);
    
    // Call handler
    this.handlers.onErrorStream?.(event);
  }

  private handleDone(event: DoneEvent): void {
    console.log('Done event:', event);
    
    // Call handler
    this.handlers.onDone?.(event);
  }

  /**
   * Get current session state
   */
  getSessionState(): SessionState {
    return { ...this.sessionState };
  }

  /**
   * Reset session state
   */
  resetSessionState(): void {
    this.sessionState = {
      tool_executions: new Map(),
      agent_nodes: new Map(),
      errors: []
    };
  }
}

/**
 * Parse SSE data from a raw chunk
 */
export function parseSSEData(chunk: string): any[] {
  const events: any[] = [];
  const lines = chunk.split('\n');

  for (const line of lines) {
    if (line.startsWith('data: ')) {
      try {
        const data = JSON.parse(line.slice(6));
        events.push(data);
      } catch (error) {
        console.warn('Failed to parse SSE data:', error, line);
      }
    }
  }

  return events;
}

/**
 * Create a new SSE event handler with the provided handlers
 */
export function createSSEHandler(handlers: SSEEventHandlers): SSEEventHandler {
  return new SSEEventHandler(handlers);
}
