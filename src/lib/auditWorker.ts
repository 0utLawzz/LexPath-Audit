import { runNamingAudit, type RunAuditOptions } from './auditEngine';
import type { RawInventoryItem } from '../types/audit';

// The worker receives metadata only. It has no OAuth token and never writes to Drive.
self.onmessage = (event: MessageEvent<{ rawItems: RawInventoryItem[]; options: RunAuditOptions }>) => {
  try {
    self.postMessage({ report: runNamingAudit(event.data.rawItems, event.data.options) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Naming audit failed.' });
  }
};
