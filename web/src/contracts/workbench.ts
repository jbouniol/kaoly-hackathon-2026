import type { Job, Part, Group, HistoryItem, Manifest, Metric } from './snapshot';
import type { Review, Action, Candidate, CaseFile } from './events';
import type {
  IngestInput,
  WorkspaceState,
  Capabilities,
  Extraction,
  Usage,
  ChatInput,
  ChatReply,
  SummarizeInput,
  SummaryDraft,
} from './http';
import type { StorageMode, Policy } from './policy';

export type Workbench = WorkspaceState & {
  ready: boolean;
  storage: StorageMode;
  capabilities: Capabilities;
  notice: string | null;
  manifest: Manifest;
  job: Job;
  jobs: Job[];
  parts: Part[];
  candidates: Candidate[];
  metrics: Metric[];
  groups: Group[];
  selectJob: (id: string) => void;
  extract: (input: IngestInput) => Promise<Extraction>;
  confirm: (input: IngestInput) => Promise<CaseFile>;
  review: (action: Action, review: Review) => Promise<void>;
  setPolicy: (next: Policy) => Promise<void>;
  pair: (code?: string) => Promise<string>;
  sos: (id: string) => Promise<HistoryItem[]>;
  recordUsage?: (usage: Usage) => void;
  exportAudit: () => void;
  chat?: (input: ChatInput) => Promise<ChatReply>;
  summarize?: (input: SummarizeInput) => Promise<SummaryDraft>;
  resetSession?: () => void;
};
