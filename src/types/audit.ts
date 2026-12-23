export type ScopedRootName = 'ALL CLIENTS' | 'CONSULTANTS';

export type RootScopeClassification = ScopedRootName | 'OUT_OF_SCOPE';

export type AuditStatus =
  | 'PROPOSED'
  | 'OFFICIAL_PRIORITY'
  | 'REVIEW'
  | 'COLLISION'
  | 'OUT_OF_SCOPE';

export type SampleSplit = 'DISCOVERY' | 'HOLDOUT';

export type SourceMode = 'drive' | 'csv';

export interface DriveFolderMatch {
  id: string;
  name: string;
  targetRoot: ScopedRootName;
  driveId?: string;
  sharedDriveName?: string;
  parentPathHint?: string;
  modifiedTime?: string;
}

export interface RawInventoryItem {
  id: string;
  source: SourceMode;
  driveFileId?: string;
  mimeType?: string;
  fullPath: string;
  segments: string[];
  rootClassification: RootScopeClassification;
  rootFolderName: string;
  clientOrConsultantFolder: string;
  caseFolder: string;
  stagePath: string;
  fileName: string;
  extension: string;
  sizeBytes?: number;
  md5Checksum?: string;
  modifiedTime?: string;
  webViewLink?: string;
  isGoogleWorkspaceFile?: boolean;
  isShortcut?: boolean;
}

export interface ContentInspectionResult {
  checkedAt: string;
  method: 'text' | 'google-export' | 'pdf-text-scan' | 'unsupported';
  snippet: string;
  extractedClientCode?: string;
  extractedCaseNumber?: string;
  extractedTmNumber?: string;
  extractedTrademarkName?: string;
  extractedDocType?: string;
  officialHeaderDetected: boolean;
  note: string;
  error?: string;
}

export interface ExtractedFields {
  clientCode: string | null;
  clientCodeSource: string;
  caseNumber: string | null;
  caseNumberSource: string;
  tmNumber: string | null;
  tmNumberSource: string;
  trademarkName: string | null;
  trademarkNameSource: string;
  stage: string | null;
  stageSource: string;
  documentType: string | null;
  documentTypeSource: string;
  dateToken: string | null;
  versionToken: string | null;
  isOfficialEvidence: boolean;
  officialReasons: string[];
}

export interface AuditedFileRecord {
  item: RawInventoryItem;
  caseKey: string;
  parentFolderPath: string;
  extracted: ExtractedFields;
  patternSignature: string;
  isRepeatedCopy: boolean;
  copyGroupId: string | null;
  copyReason: string | null;
  sampleSplit: SampleSplit;
  ruleId: string;
  ruleName: string;
  proposedFilename: string;
  proposedFullPath: string;
  status: AuditStatus;
  evidenceSummary: string;
  reviewReasons: string[];
  ambiguityTriggers: string[];
  canInspectContent: boolean;
  inspection?: ContentInspectionResult;
  conflictsWithCase?: string[];
  collisionWithIds: string[];
}

export interface PatternVariation {
  signature: string;
  exampleName: string;
  uniqueCount: number;
  rawCount: number;
  officialCount: number;
  shareOfUniquePct: number;
  isMajority: boolean;
  hasOfficialPriority: boolean;
}

export interface NamingRule {
  ruleId: string;
  name: string;
  scope: ScopedRootName | 'BOTH';
  documentScope: string;
  template: string;
  rationale: string;
  priorityNote: string;
  discoveryUniqueCount: number;
  holdoutUniqueCount: number;
  totalRawCount: number;
  officialEvidenceCount: number;
  majorityClueSignature: string;
  variations: PatternVariation[];
  examples: Array<{
    beforePath: string;
    afterFilename: string;
    evidence: string;
    isOfficial: boolean;
  }>;
  gapsOnHoldout: string[];
}

export interface CaseSummary {
  caseKey: string;
  root: RootScopeClassification;
  clientOrConsultantFolder: string;
  caseFolder: string;
  clientCode: string | null;
  caseNumber: string | null;
  tmNumber: string | null;
  trademarkName: string | null;
  sampleSplit: SampleSplit;
  totalFiles: number;
  uniqueFiles: number;
  repeatedCopies: number;
  officialDocs: number;
  reviewCount: number;
  collisionCount: number;
  stages: string[];
  hasConflict: boolean;
  conflictDetails: string[];
}

export interface ExceptionItem {
  id: string;
  category:
    | 'COLLISION'
    | 'CONFLICT'
    | 'MISSING_FIELD'
    | 'REPEATED_COPY'
    | 'MAJORITY_OVERRIDE'
    | 'OUT_OF_SCOPE'
    | 'GENERIC_NAME';
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  title: string;
  detail: string;
  affectedPaths: string[];
  proposedName?: string;
  root: RootScopeClassification;
  caseKey: string;
}

export interface HoldoutValidationSummary {
  seed: number;
  discoveryCaseCount: number;
  holdoutCaseCount: number;
  discoveryFileCount: number;
  holdoutFileCount: number;
  discoveryProposedPct: number;
  holdoutProposedPct: number;
  discoveryReviewPct: number;
  holdoutReviewPct: number;
  unseenPatternsInHoldout: Array<{
    signature: string;
    count: number;
    examplePath: string;
  }>;
  recommendationNote: string;
}

export interface AuditReport {
  generatedAt: string;
  sourceMode: SourceMode;
  sourceLabel: string;
  scopedRootsPresent: ScopedRootName[];
  outOfScopeCount: number;
  records: AuditedFileRecord[];
  cases: CaseSummary[];
  rules: NamingRule[];
  exceptions: ExceptionItem[];
  holdout: HoldoutValidationSummary;
  totals: {
    totalFiles: number;
    inScopeFiles: number;
    uniqueFiles: number;
    repeatedCopies: number;
    totalCases: number;
    proposedCount: number;
    officialPriorityCount: number;
    reviewCount: number;
    collisionCount: number;
  };
}
