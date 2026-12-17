export type ConnectorActionCardLike = {
  provider: string;
  operation: string;
  preview: {
    title: string;
    description: string;
    risk: string;
    details: Array<{ label: string; value: string }>;
  };
};

function connectorActionCardKey(action: ConnectorActionCardLike): string {
  return JSON.stringify({
    provider: action.provider,
    operation: action.operation,
    title: action.preview.title,
    description: action.preview.description,
    risk: action.preview.risk,
    details: action.preview.details,
  });
}

export function dedupeConnectorActionsForCards<T extends ConnectorActionCardLike>(actions: T[]): T[] {
  const byContent = new Map<string, T>();
  for (const action of actions) {
    byContent.set(connectorActionCardKey(action), action);
  }
  return Array.from(byContent.values());
}
