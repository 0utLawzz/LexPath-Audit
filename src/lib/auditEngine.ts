import type {
  AuditedFileRecord,
  AuditReport,
  AuditStatus,
  CaseSummary,
  ContentInspectionResult,
  ExceptionItem,
  ExtractedFields,
  HoldoutValidationSummary,
  NamingRule,
  PatternVariation,
  RawInventoryItem,
  SampleSplit,
  ScopedRootName,
  SourceMode,
} from '../types/audit';
import { splitFileExtension } from './driveClient';

// Deterministic 32-bit FNV-1a hash for reproducible 70/30 discovery/holdout splitting.
function hashString(input: string, seed: number): number {
  let hash = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

function sanitizeToken(value: string): string {
  return value
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
}

const GENERIC_STEM_PATTERNS = [
  /^scan[\s_-]*\d*$/i,
  /^img[\s_-]*\d+$/i,
  /^dsc[\s_-]*\d+$/i,
  /^document[\s_-]*\d*$/i,
  /^untitled[\s_-]*\d*$/i,
  /^file[\s_-]*\d*$/i,
  /^new\s+document/i,
  /^copy\s+of\b/i,
  /^download[\s_-]*\d*$/i,
  /^screenshot[\s_-]*\d*/i,
  /^\d{6,}$/,
  /^doc\d+$/i,
  /^pdf\d*$/i,
  /^temp[\s_-]*\d*$/i,
  /^final[\s_-]*\d*$/i,
  /^draft[\s_-]*\d*$/i,
];

const COPY_SUFFIX_REGEX =
  /(?:\s*\(\d+\)|\s*[-_ ]\s*copy(?:\s*\d+)?|\s*[-_ ]\s*dup(?:licate)?|\s*copy\s+of\s+)/i;

function stripCopySuffix(stem: string): { cleaned: string; isCopyNamed: boolean; copyReason: string | null } {
  let cleaned = stem;
  let isCopyNamed = false;
  let copyReason: string | null = null;

  if (/^copy\s+of\s+/i.test(cleaned)) {
    cleaned = cleaned.replace(/^copy\s+of\s+/i, '');
    isCopyNamed = true;
    copyReason = 'Filename starts with "Copy of"';
  }
  if (/\s*\(\d+\)\s*$/.test(cleaned)) {
    cleaned = cleaned.replace(/\s*\(\d+\)\s*$/, '');
    isCopyNamed = true;
    copyReason = copyReason || 'Browser duplicate suffix "(n)"';
  }
  if (/[-_ ]\s*copy(?:\s*\d+)?$/i.test(cleaned)) {
    cleaned = cleaned.replace(/[-_ ]\s*copy(?:\s*\d+)?$/i, '');
    isCopyNamed = true;
    copyReason = copyReason || 'Trailing "copy" marker';
  }
  if (/[-_ ]\s*dup(?:licate)?(?:\s*\d+)?$/i.test(cleaned)) {
    cleaned = cleaned.replace(/[-_ ]\s*dup(?:licate)?(?:\s*\d+)?$/i, '');
    isCopyNamed = true;
    copyReason = copyReason || 'Trailing "duplicate" marker';
  }

  return { cleaned: cleaned.trim(), isCopyNamed, copyReason };
}

function normalizeDateToken(raw: string): string | null {
  const iso = raw.match(/(20\d{2})[-_/.](0[1-9]|1[0-2])[-_/.](0[1-9]|[12]\d|3[01])/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const compact = raw.match(/\b(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\b/);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;

  const dmy = raw.match(/\b(0?[1-9]|[12]\d|3[01])[-_/.](0?[1-9]|1[0-2])[-_/.](20\d{2})\b/);
  if (dmy) {
    return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
  }

  return null;
}

const DOC_TYPE_MATCHERS: Array<{ pattern: RegExp; label: string; official: boolean; reason?: string }> = [
  { pattern: /\bform[\s_-]*2\b/i, label: 'Form 2', official: false },
  { pattern: /\b(reply[\s_-]*examination|examination[\s_-]*reply)\b/i, label: 'Reply Examination', official: false },
  { pattern: /\b(reg(?:istration)?[\s_-]*cert(?:ificate)?|cert(?:ificate)?[\s_-]*of[\s_-]*reg)\b/i, label: 'Registration_Cert', official: true, reason: 'Official registration certificate filename' },
  { pattern: /\b(filing[\s_-]*receipt|official[\s_-]*receipt|ack(?:nowledg(?:e)?ment)?[\s_-]*receipt|uspto[\s_-]*receipt)\b/i, label: 'Filing_Receipt', official: true, reason: 'Official filing/registry receipt' },
  { pattern: /\b(office[\s_-]*action|examiner[\s_-]*(?:report|letter|notice)|oa\b)/i, label: 'Office_Action', official: true, reason: 'Official office action / examiner notice' },
  { pattern: /\b(notice[\s_-]*of[\s_-]*allowance|noa\b)/i, label: 'Notice_of_Allowance', official: true, reason: 'Official Notice of Allowance' },
  { pattern: /\b(response[\s_-]*(?:to[\s_-]*)?oa|oa[\s_-]*response|office[\s_-]*action[\s_-]*response)\b/i, label: 'OA_Response', official: false },
  { pattern: /\b(poa|power[\s_-]*of[\s_-]*attorney)\b/i, label: 'POA', official: true, reason: 'Executed/official Power of Attorney' },
  { pattern: /\b(statement[\s_-]*of[\s_-]*use|sou\b)\b/i, label: 'Statement_of_Use', official: true, reason: 'Official Statement of Use filing' },
  { pattern: /\b(pub(?:lication)?[\s_-]*notice|opposition[\s_-]*notice)\b/i, label: 'Publication_Notice', official: true, reason: 'Official publication/opposition notice' },
  { pattern: /\b(specimen|evidence[\s_-]*of[\s_-]*use|proof[\s_-]*of[\s_-]*use)\b/i, label: 'Specimen', official: false },
  { pattern: /\b(tm[\s_-]*app(?:lication)?|trademark[\s_-]*app(?:lication)?|application[\s_-]*form)\b/i, label: 'Application', official: false },
  { pattern: /\b(renewal|sec[\s_-]*8|section[\s_-]*8|dec(?:laration)?[\s_-]*of[\s_-]*use)\b/i, label: 'Renewal', official: true, reason: 'Official renewal / declaration filing' },
  { pattern: /\b(assignment|deed[\s_-]*of[\s_-]*assignment|transfer[\s_-]*agreement)\b/i, label: 'Assignment', official: true, reason: 'Official assignment/transfer record' },
  { pattern: /\b(opposition|counter[\s_-]*statement|pleading|written[\s_-]*submission)\b/i, label: 'Opposition', official: false },
  { pattern: /\b(invoice|inv[\s_-]*\d+|bill(?:ing)?|fee[\s_-]*schedule|quote|quotation|proposal)\b/i, label: 'Invoice', official: false },
  { pattern: /\b(engagement|retainer|nda|confidentiality|consulting[\s_-]*agreement|agreement|contract|sow|msa)\b/i, label: 'Agreement', official: false },
  { pattern: /\b(search[\s_-]*report|clearance|knockout|availability[\s_-]*report|opinion)\b/i, label: 'Search_Report', official: false },
  { pattern: /\b(correspondence|letter|email|memo|summary|notes|meeting[\s_-]*notes)\b/i, label: 'Correspondence', official: false },
  { pattern: /\b(cease[\s_-]*and[\s_-]*desist|c\s*&\s*d|demand[\s_-]*letter)\b/i, label: 'Demand_Letter', official: false },
  { pattern: /\b(report|deliverable|analysis|audit)\b/i, label: 'Report', official: false },
];

const OFFICIAL_AUTHORITY_REGEX = /\b(USPTO|EUIPO|UKIPO|WIPO|CIPO|IPAU|IP[\s_-]*AUSTRALIA|IPO|TMO|JPO|KIPO|CNIPA|OFFICIAL|VERIFIED|SIGNED[\s_-]*FILED|SEALED)\b/i;

// Recognise the canonical Brandex references and their legacy short-prefix forms.
// Preserve original paths; zero-padding is a proposed naming convention only.
function normalizeBrandexReference(raw: string): string | null {
  const m = raw.match(/^([ANX])[- ]?(\d{1,3})-(\d{3})$/i);
  if (m) return m[1].toUpperCase() + m[2].padStart(3, '0') + '-' + m[3];
  const bare = raw.match(/^(\d{3})-(\d{3})$/);
  return bare ? bare[0] : null;
}

function findBrandexReference(text: string): string | null {
  // A case ID is a legal Brandex series/code plus a three-digit sequence,
  // not a month/year date, examination number or generic external docket.
  const m = text.match(/(?:^|[^A-Z0-9])([ANX][ -]?\d{1,3}-\d{3}|\d{3}-\d{3})(?=$|[^A-Z0-9])/i);
  return m ? normalizeBrandexReference(m[1]) : null;
}

function parseBrandexFolder(folder: string) {
  const m = folder.trim().match(/^([ANX][ -]?\d{1,3}-\d{3}|\d{3}-\d{3})\s+(.+)$/i);
  if (!m) return null;
  const reference = normalizeBrandexReference(m[1]);
  if (!reference) return null;
  // Explicit class and at most one adjacent six/seven-digit TM. Older cases
  // may have class before the TM or a trailing known status marker.
  const tail = m[2]
    .replace(/\s+\[[^\]]+\]$/,'')
    .replace(/\s+(?:COM|COMPLETE|COMPLETED|COMPLETE CERTIFICATE|S[1-4]|TM[ -]?1 UPDATED|LOGO)$/i,'')
    .replace(/(\s+C\s*-?\s*\d{1,2})\s+SELF[ -]APPLIED\s+(\d{6,7})$/i,'$1 $2');
  const before = tail.match(/^(.+?)\s+(?:(\d{6,7})\s+)?C\s*-?\s*(\d{1,2})$/i);
  const after = tail.match(/^(.+?)\s+C\s*-?\s*(\d{1,2})\s+(\d{6,7})$/i);
  const mark = (before?.[1] ?? after?.[1] ?? '').trim();
  const cls = Number(before?.[3] ?? after?.[2] ?? 0);
  const tm = before?.[2] ?? after?.[3] ?? null;
  if (!mark || cls < 1 || cls > 45) return null;
  return { client: reference.slice(0, reference.lastIndexOf('-')), reference, mark, tm, cls: 'C' + cls };
}

function extractClientCode(item: RawInventoryItem, inspection?: ContentInspectionResult): { value: string | null; source: string } {
  if (inspection?.extractedClientCode) {
    return { value: inspection.extractedClientCode.toUpperCase(), source: 'Inspected file content' };
  }

  const brandex = parseBrandexFolder(item.caseFolder);
  if (brandex) return { value: brandex.client, source: 'Brandex case folder' };
  const folder = item.clientOrConsultantFolder;
  if (folder && folder !== '(Root-level)') {
    const brandexClient = folder.match(/^([ANX])[- ]?(\d{1,3})(?=\s|$|[-_])/i);
    if (brandexClient) return { value: brandexClient[1].toUpperCase() + brandexClient[2].padStart(3, '0'), source: 'Brandex client folder' };

    // Pattern: "ACME - Acme Corp" or "C014_Acme" or "CL-102 Acme"
    const prefixMatch = folder.match(/^([A-Z]{2,6}\d{0,4}|[A-Z]\d{2,5})(?:\s*[-_–—]\s*|\s+)/);
    if (prefixMatch && !['ALL', 'NEW', 'OLD', 'THE', 'CASE', 'MISC', 'TEMP'].includes(prefixMatch[1].toUpperCase())) {
      return { value: prefixMatch[1].toUpperCase(), source: `Folder "${folder}"` };
    }

    const bracketMatch = folder.match(/\[([A-Z0-9-]{2,8})\]|\(([A-Z0-9-]{2,8})\)/);
    if (bracketMatch) {
      return { value: (bracketMatch[1] || bracketMatch[2]).toUpperCase(), source: `Folder "${folder}"` };
    }

    // Consultants folder might use initials or short code
    if (/^[A-Z0-9]{2,6}$/.test(folder.trim())) {
      return { value: folder.trim().toUpperCase(), source: `Folder "${folder}"` };
    }
  }

  const filePrefix = item.fileName.match(/^([A-Z]{2,5}\d{0,3})[-_]/);
  if (filePrefix && !['TM', 'OA', 'POA', 'REG', 'APP', 'INV', 'IMG', 'DOC', 'PDF', 'COPY', 'SCAN', 'NEW', 'FILE', 'DRAFT', 'FINAL', 'SER', 'SN'].includes(filePrefix[1].toUpperCase())) {
    return { value: filePrefix[1].toUpperCase(), source: 'Filename prefix' };
  }

  return { value: null, source: 'Missing' };
}

function extractCaseNumber(item: RawInventoryItem, inspection?: ContentInspectionResult): { value: string | null; source: string } {
  if (inspection?.extractedCaseNumber) {
    return { value: inspection.extractedCaseNumber.toUpperCase(), source: 'Inspected file content' };
  }

  const brandex = parseBrandexFolder(item.caseFolder);
  if (brandex) return { value: brandex.reference, source: 'Brandex case folder' };
  const sources: Array<{ text: string; label: string }> = [
    { text: item.caseFolder, label: `Case folder "${item.caseFolder}"` },
    { text: item.fileName, label: 'Filename' },
    { text: item.stagePath, label: 'Subfolder path' },
  ];

  for (const source of sources) {
    const reference = findBrandexReference(source.text || '');
    if (reference) return { value: reference, source: source.label };
  }

  return { value: null, source: 'Missing' };
}

function extractTmNumber(item: RawInventoryItem, inspection?: ContentInspectionResult): { value: string | null; source: string } {
  if (inspection?.extractedTmNumber) {
    const clean = inspection.extractedTmNumber.toUpperCase().replace(/^(?:TM|REG|SER|SN)[-_ ]?/, '');
    return { value: `TM${clean}`, source: 'Inspected file content' };
  }

  const brandex = parseBrandexFolder(item.caseFolder);
  if (brandex?.tm) return { value: 'TM' + brandex.tm, source: 'Brandex case folder' };
  const sources = [
    { text: item.caseFolder, label: `Case folder "${item.caseFolder}"` },
    { text: item.fileName, label: 'Filename' },
    { text: item.stagePath, label: 'Subfolder path' },
  ];

  for (const s of sources) {
    if (!s.text) continue;
    const m = s.text.match(/\b(?:TM|TRADEMARK|REG|SER|SN|APP|IR)[\s#:_-]*(\d{6,7})\b/i);
    if (m && m[1]) {
      return { value: `TM${m[1].toUpperCase()}`, source: s.label };
    }
    // Bare numbers only count when parseBrandexFolder has verified class adjacency.
  }

  return { value: null, source: 'Missing' };
}

function extractTrademarkName(item: RawInventoryItem, inspection?: ContentInspectionResult): { value: string | null; source: string } {
  if (inspection?.extractedTrademarkName) {
    return { value: sanitizeToken(inspection.extractedTrademarkName), source: 'Inspected file content' };
  }

  const brandex = parseBrandexFolder(item.caseFolder);
  if (brandex) return { value: brandex.mark, source: 'Brandex case folder' };
  const folder = item.caseFolder;
  if (folder && folder !== '(Unassigned)' && folder !== item.clientOrConsultantFolder) {
    // Strip leading case/client numbers, TM numbers, brackets, dates
    const cleaned = folder
      .replace(/\b(?:TM|REG|SER|SN|APP|CASE|MATTER|REF)[\s#:_-]*[A-Z0-9-]+\b/gi, ' ')
      .replace(/\b[A-Z]{2,5}[-_](?:20\d{2}[-_])?\d{2,6}\b/gi, ' ')
      .replace(/\b20\d{2}[-_]\d{2}[-_]\d{2}\b/g, ' ')
      .replace(/\b\d{6,}\b/g, ' ')
      .replace(/^[_\s\-–—]+|[_\s\-–—]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (cleaned.length >= 2 && cleaned.length <= 40 && /[A-Za-z]{2,}/.test(cleaned)) {
      if (!/^(general|misc|admin|archive|correspondence|filings|contracts|invoices)$/i.test(cleaned)) {
        return { value: sanitizeToken(cleaned), source: `Case folder "${folder}"` };
      }
    }
  }

  return { value: null, source: 'Missing' };
}

function extractStage(item: RawInventoryItem): { value: string | null; source: string } {
  if (!item.stagePath) return { value: null, source: 'No stage subfolder' };

  const lastSegment = item.stagePath.split('/').pop()?.trim() || item.stagePath.trim();
  const cleaned = lastSegment.replace(/^\d+[\s._-]+/, '').trim();
  if (!cleaned) return { value: null, source: 'No stage subfolder' };

  const mapping: Array<[RegExp, string]> = [
    [/\b(pre[- ]?fil|clearance|search|intake)\b/i, 'PreFiling'],
    [/\b(fil(?:ing|ed)?|application|submission)\b/i, 'Filing'],
    [/\b(exam(?:ination)?|office[\s_-]*action|oa|prosecution)\b/i, 'Examination'],
    [/\b(pub(?:lication)?|opposition|dispute)\b/i, 'Publication'],
    [/\b(reg(?:istration|istered)?|cert(?:ificate)?|allowance)\b/i, 'Registration'],
    [/\b(renew(?:al)?|maintenance|post[- ]?reg)\b/i, 'Renewal'],
    [/\b(bill(?:ing)?|invoice|finance|fees|payment)\b/i, 'Billing'],
    [/\b(contract|agreement|engagement|poa|nda)\b/i, 'Agreements'],
    [/\b(correspondence|email|letters|comms)\b/i, 'Correspondence'],
    [/\b(evidence|specimen|use)\b/i, 'Evidence'],
    [/\b(deliverable|report|output|final)\b/i, 'Deliverables'],
  ];

  for (const [rx, label] of mapping) {
    if (rx.test(cleaned)) {
      return { value: label, source: `Subfolder "${lastSegment}"` };
    }
  }

  return { value: sanitizeToken(cleaned) || null, source: `Subfolder "${lastSegment}"` };
}

// Owner-approved document taxonomy. Administrative material is never forced into a trademark case.
function officeRecordType(item: RawInventoryItem): 'ADDRESS' | 'NTN' | 'BILLING' | null {
  const name = item.fileName.replace(/_/g, ' ');
  const directClient = item.caseFolder === item.clientOrConsultantFolder && item.clientOrConsultantFolder !== '(Root-level)';
  if (directClient && /\.pdf$/i.test(item.fileName) && /^(?:TAG[ -]*ADDRESS|ADDRESS(?:[ -]*TAG)?)(?:[ -]*[ANX][ -]?\d{1,3})?\s*\.pdf$/i.test(name)) return 'ADDRESS';
  if (/\bNTN\b|NATIONAL[ -]TAX[ -]NUMBER/i.test(name)) return 'NTN';
  if (/invoice|\bestimate\b|\bquotation\b/i.test(name)) return 'BILLING';
  return null;
}

function officialShortLabel(type: string | null, filename: string): string | null {
  if (!type) return null;
  const key = type.toUpperCase().replace(/[_-]+/g, ' ').trim();
  if (key === 'EXAMINATION') return /\brepl(?:y|ies)\b/i.test(filename.replace(/_/g,' ')) ? 'REPLY' : 'EXAM';
  const labels: Record<string,string> = {
    'ACKNOWLEDGMENT':'ACK','CERTIFICATE ACKNOWLEDGMENT':'CER ACK',
    'CERTIFICATE':'CER','REGISTRATION CERT':'CER','REPLY EXAMINATION':'REPLY',
    'ACCEPTANCE':'ACCEPTANCE','DEMAND NOTE':'DN','PUBLICATION':'PUB',
    'PUBLICATION NOTICE':'PUB','FILING RECEIPT':'FILING RECEIPT',
    'OFFICE ACTION':'OFFICE ACTION','NOTICE OF ALLOWANCE':'ALLOWANCE',
    'OA RESPONSE':'REPLY','STATEMENT OF USE':'SOU','RENEWAL':'RENEWAL','ASSIGNMENT':'ASSIGNMENT'
  };
  return labels[key] || null;
}

function extractDocTypeAndOfficial(
  item: RawInventoryItem,
  inspection?: ContentInspectionResult
): {
  docType: string | null;
  docTypeSource: string;
  isOfficial: boolean;
  officialReasons: string[];
} {
  const officialReasons: string[] = [];
  const name = item.fileName.replace(/_/g, ' ');
  if (!inspection?.extractedDocType) {
    const admin = officeRecordType(item);
    if (admin) return {
      docType: admin === 'ADDRESS' ? 'TAG ADDRESS' : admin === 'NTN' ? 'NTN PROFILE' : (/estimate/i.test(name) ? 'ESTIMATE' : 'INVOICE'),
      docTypeSource: 'Owner-approved office naming clue; content unverified', isOfficial: false, officialReasons
    };
  }
  const forms = [...name.matchAll(/(?:^|[^A-Z0-9])TM[\s-]*(\d{1,2})(?=$|[^A-Z0-9])/gi)];
  const distinctForms = [...new Set(forms.map(m => Number(m[1])))];
  if (distinctForms.length === 1 && !inspection?.extractedDocType)
    return { docType: 'TM-' + distinctForms[0], docTypeSource: 'Filename document type', isOfficial: false, officialReasons };
  if (distinctForms.length > 1 && !inspection?.extractedDocType)
    return { docType: null, docTypeSource: 'Conflicting form labels', isOfficial: false, officialReasons };
  if (!inspection?.extractedDocType) {
    const labeled: Array<[RegExp,string]> = [
      [/\b(?:CER(?:TIFICATE)?[\s-]*ACK|CERTIFICATE[\s-]*ACKNOWLEDG[ E]?MENT)\b/i, 'CERTIFICATE ACKNOWLEDGMENT'],
      [/\b(?:REPLY[\s-]*EXAMIN(?:ATION|ATIONS)|EXAMIN(?:ATION|ATIONS)[\s-]*REPLY)\b/i, 'EXAMINATION'],
      [/\b(?:ACK|ACKNOWLEDG(?:E)?MENT)\b/i, 'ACKNOWLEDGMENT'],
      [/\b(?:CERTIFICATE|CERTIFICARE)\b/i, 'CERTIFICATE'],
      [/\bEXAMIN(?:ATION|ATIONS)\b/i, 'EXAMINATION'],
      [/\bDEMAND[\s-]*NOTE\b/i, 'DEMAND NOTE'],
      [/\bACCEPTANCE\b/i, 'ACCEPTANCE'],
      [/\b(?:PUBLICATION|PUB[\s-]*\d{2,4})\b/i, 'PUBLICATION'],
      [/\b(?:LOGO|ARTWORK)\b/i, 'LOGO'],
    ];
    for (const [pattern,label] of labeled) if (pattern.test(name))
      return { docType: label, docTypeSource: 'Filename label; content unverified', isOfficial: false, officialReasons };
    // The owner uses REPLY for examination replies in trademark case folders.
    // Do not assign an ambiguous opposition/rectification/company/copyright reply to examination.
    const nonExamContext = /\b(?:OPPO(?:SITION)?|RECTIF(?:ICATION)?|RENEWAL|COPYRIGHT|SECP|COMPANY|NTN|TM[ -]?(?:5|6|26|57))\b/i;
    if (parseBrandexFolder(item.caseFolder) && /\bREPL(?:Y|IES)\b/i.test(name) &&
        !nonExamContext.test(item.stagePath.replace(/_/g,' ')) && !nonExamContext.test(name) && !nonExamContext.test(item.caseFolder))
      return { docType: 'EXAMINATION', docTypeSource: 'Owner-defined reply/examination family; filename label, content unverified', isOfficial: false, officialReasons };
  }

  let docType: string | null = null;
  let docTypeSource = 'Missing';

  if (inspection?.officialHeaderDetected) {
    officialReasons.push('Official registry/legal header detected inside file content');
  }
  if (inspection?.extractedDocType) {
    docType = inspection.extractedDocType;
    docTypeSource = 'Inspected file content';
  }

  const combined = `${item.stagePath} ${item.fileName}`;
  if (OFFICIAL_AUTHORITY_REGEX.test(combined)) {
    const m = combined.match(OFFICIAL_AUTHORITY_REGEX);
    if (m) officialReasons.push(`Official marker "${m[1].toUpperCase()}" in path`);
  }

  for (const matcher of DOC_TYPE_MATCHERS) {
    if (matcher.pattern.test(item.fileName)) {
      if (!docType) {
        docType = matcher.label;
        docTypeSource = 'Filename';
      }
      if (matcher.official && matcher.reason) {
        officialReasons.push(matcher.reason);
      }
      break;
    }
  }

  if (!docType && item.stagePath) {
    for (const matcher of DOC_TYPE_MATCHERS) {
      if (matcher.pattern.test(item.stagePath)) {
        docType = matcher.label;
        docTypeSource = `Stage folder "${item.stagePath}"`;
        if (matcher.official && matcher.reason) {
          officialReasons.push(`${matcher.reason} (folder)`);
        }
        break;
      }
    }
  }

  return {
    docType,
    docTypeSource,
    isOfficial: officialReasons.length > 0,
    officialReasons,
  };
}

function buildPatternSignature(fileName: string): string {
  const { stem, ext } = splitFileExtension(fileName);
  const { cleaned } = stripCopySuffix(stem);

  // Convert concrete values into abstract structure tokens so recurring variations group cleanly.
  let sig = cleaned;

  if (GENERIC_STEM_PATTERNS.some((rx) => rx.test(cleaned.trim()))) {
    return `GENERIC.${ext || 'ext'}`;
  }

  sig = sig.replace(/\b20\d{2}[-_/.](?:0[1-9]|1[0-2])[-_/.](?:0[1-9]|[12]\d|3[01])\b/g, '{YYYY-MM-DD}');
  sig = sig.replace(/\b20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\b/g, '{YYYYMMDD}');
  sig = sig.replace(/\b(?:0?[1-9]|[12]\d|3[01])[-_/.](?:0?[1-9]|1[0-2])[-_/.]20\d{2}\b/g, '{DD-MM-YYYY}');
  sig = sig.replace(/\b(?:TM|REG|SER|SN|APP)[\s#:_-]*\d{5,10}\b/gi, '{TM_NO}');
  sig = sig.replace(/\b[A-Z]{2,5}[-_](?:20\d{2}[-_])?\d{2,6}\b/g, '{CASE_NO}');
  sig = sig.replace(/\b[vV]\d+(?:\.\d+)?\b/g, '{VER}');
  sig = sig.replace(/\b(?:final|draft|rev\d*|signed)\b/gi, '{STATUS}');
  sig = sig.replace(/\b(?:Filing_Receipt|Filing[\s_-]*Receipt|Registration_Cert|Reg[\s_-]*Cert|Office_Action|Office[\s_-]*Action|OA|POA|Power[\s_-]*of[\s_-]*Attorney|Invoice|Agreement|Report|Specimen|Application|Search[\s_-]*Report|Renewal|Assignment|Correspondence|Notice[\s_-]*of[\s_-]*Allowance)\b/gi, '{DOC_TYPE}');
  sig = sig.replace(/\b[A-Z]{2,5}\b/g, '{CODE}');
  sig = sig.replace(/\b\d{4,}\b/g, '{NUM}');
  sig = sig.replace(/[A-Za-z][A-Za-z0-9']*/g, (tok) =>
    tok.startsWith('{') ? tok : '{WORD}'
  );

  // Normalize separator styles
  sig = sig.replace(/\s+/g, ' ').trim();
  // Collapse adjacent identical {WORD} tokens
  sig = sig.replace(/(?:\{WORD\}[\s_-]*){2,}/g, '{WORDS} ');
  sig = sig.replace(/\s+/g, ' ').trim();

  // Detect dominant delimiter
  const extSuffix = ext ? `.${ext}` : '';
  return `${sig}${extSuffix}`;
}

export interface RunAuditOptions {
  sourceMode: SourceMode;
  sourceLabel: string;
  splitSeed?: number;
  inspections?: Record<string, ContentInspectionResult>;
}

export function runNamingAudit(
  rawItems: RawInventoryItem[],
  options: RunAuditOptions
): AuditReport {
  const seed = options.splitSeed ?? 42;
  const inspections = options.inspections ?? {};

  const scopedRootsPresentSet = new Set<ScopedRootName>();
  for (const item of rawItems) {
    if (item.rootClassification === 'ALL CLIENTS' || item.rootClassification === 'CONSULTANTS') {
      scopedRootsPresentSet.add(item.rootClassification);
    }
  }

  // Step 1: Extract initial fields and group into cases
  const tempRecords: Array<{
    item: RawInventoryItem;
    caseKey: string;
    parentFolderPath: string;
    extracted: ExtractedFields;
    patternSignature: string;
    inspection?: ContentInspectionResult;
    stemCleaned: string;
    copyNamed: boolean;
    copyNamedReason: string | null;
    isGeneric: boolean;
  }> = [];

  for (const item of rawItems) {
    const inspection = inspections[item.id];
    const { stem } = splitFileExtension(item.fileName);
    const copyInfo = stripCopySuffix(stem);
    const isGeneric = GENERIC_STEM_PATTERNS.some((rx) => rx.test(copyInfo.cleaned.trim()));

    const clientCode = extractClientCode(item, inspection);
    const caseNumber = extractCaseNumber(item, inspection);
    const tmNumber = extractTmNumber(item, inspection);
    const trademarkName = extractTrademarkName(item, inspection);
    const stage = extractStage(item);
    const docAndOfficial = extractDocTypeAndOfficial(item, inspection);
    const dateToken = normalizeDateToken(item.fileName) || (item.modifiedTime ? item.modifiedTime.slice(0, 10) : null);
    const versionMatch = item.fileName.match(/\b([vV]\d+(?:\.\d+)?|final|rev\d+)\b/i);

    const caseKey =
      item.rootClassification === 'OUT_OF_SCOPE'
        ? `OUT_OF_SCOPE::${item.rootFolderName}`
        : `${item.rootClassification}::${item.clientOrConsultantFolder}::${item.caseFolder}`;

    const parentSegments = item.segments.slice(0, -1);
    const parentFolderPath = parentSegments.join('/');

    tempRecords.push({
      item,
      caseKey,
      parentFolderPath,
      extracted: {
        clientCode: clientCode.value,
        clientCodeSource: clientCode.source,
        caseNumber: caseNumber.value,
        caseNumberSource: caseNumber.source,
        tmNumber: tmNumber.value,
        tmNumberSource: tmNumber.source,
        trademarkName: trademarkName.value,
        trademarkNameSource: trademarkName.source,
        stage: stage.value,
        stageSource: stage.source,
        documentType: docAndOfficial.docType,
        documentTypeSource: docAndOfficial.docTypeSource,
        dateToken,
        versionToken: versionMatch ? versionMatch[1].toUpperCase() : null,
        isOfficialEvidence: docAndOfficial.isOfficial,
        officialReasons: docAndOfficial.officialReasons,
      },
      patternSignature: buildPatternSignature(item.fileName),
      inspection,
      stemCleaned: copyInfo.cleaned,
      copyNamed: copyInfo.isCopyNamed || COPY_SUFFIX_REGEX.test(stem),
      copyNamedReason: copyInfo.copyReason,
      isGeneric,
    });
  }

  // Step 2: Detect case-level conflicts (different case numbers or TM numbers inside the same case folder!)
  const caseCaseNums = new Map<string, Set<string>>();
  const caseTmNums = new Map<string, Set<string>>();
  const caseOfficialRef = new Map<string, { caseNumber?: string; tmNumber?: string; clientCode?: string }>();

  for (const rec of tempRecords) {
    if (rec.item.rootClassification === 'OUT_OF_SCOPE') continue;
    if (rec.extracted.caseNumber) {
      if (!caseCaseNums.has(rec.caseKey)) caseCaseNums.set(rec.caseKey, new Set());
      caseCaseNums.get(rec.caseKey)!.add(rec.extracted.caseNumber);
    }
    if (rec.extracted.tmNumber) {
      if (!caseTmNums.has(rec.caseKey)) caseTmNums.set(rec.caseKey, new Set());
      caseTmNums.get(rec.caseKey)!.add(rec.extracted.tmNumber);
    }
    // Official document takes priority as verified case reference!
    if (rec.extracted.isOfficialEvidence) {
      const existing = caseOfficialRef.get(rec.caseKey) || {};
      if (rec.extracted.caseNumber && !existing.caseNumber) existing.caseNumber = rec.extracted.caseNumber;
      if (rec.extracted.tmNumber && !existing.tmNumber) existing.tmNumber = rec.extracted.tmNumber;
      if (rec.extracted.clientCode && !existing.clientCode) existing.clientCode = rec.extracted.clientCode;
      caseOfficialRef.set(rec.caseKey, existing);
    }
  }

  // Step 3: Deduplicate repeated copies (same MD5, or same cleaned name + size + case, or explicit Copy suffix)
  const seenCopyKeys = new Map<string, string>(); // key -> canonical record id
  const copyFlags = new Map<string, { isCopy: boolean; groupId: string | null; reason: string | null }>();

  for (const rec of tempRecords) {
    const ext = rec.item.extension || '';
    const cleanedLower = rec.stemCleaned.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const md5Key = rec.item.md5Checksum ? `md5:${rec.item.md5Checksum}` : null;
    const sizeNameKey = `ns:${rec.caseKey}:${cleanedLower}.${ext}:${rec.item.sizeBytes ?? 'na'}`;
    const nameKey = `nm:${rec.caseKey}:${cleanedLower}.${ext}`;

    let matchedCanonical: string | null = null;
    let copyReason: string | null = null;

    if (md5Key && seenCopyKeys.has(md5Key)) {
      matchedCanonical = seenCopyKeys.get(md5Key)!;
      copyReason = 'Identical MD5 checksum (exact duplicate copy)';
    } else if (rec.item.sizeBytes && seenCopyKeys.has(sizeNameKey)) {
      matchedCanonical = seenCopyKeys.get(sizeNameKey)!;
      copyReason = 'Same normalized name and byte size within same case';
    } else if (rec.copyNamed && seenCopyKeys.has(nameKey)) {
      matchedCanonical = seenCopyKeys.get(nameKey)!;
      copyReason = rec.copyNamedReason || 'Copy suffix matches an existing file in the same case';
    }

    if (matchedCanonical) {
      copyFlags.set(rec.item.id, {
        isCopy: true,
        groupId: matchedCanonical,
        reason: copyReason,
      });
    } else {
      if (md5Key) seenCopyKeys.set(md5Key, rec.item.id);
      if (rec.item.sizeBytes) seenCopyKeys.set(sizeNameKey, rec.item.id);
      seenCopyKeys.set(nameKey, rec.item.id);
      copyFlags.set(rec.item.id, {
        isCopy: false,
        groupId: rec.copyNamed ? rec.item.id : null,
        reason: rec.copyNamed ? `${rec.copyNamedReason} (standalone — verify original)` : null,
      });
    }
  }

  // Step 4: Deterministic 70/30 Discovery vs Holdout sample split by distinct caseKey
  const distinctInScopeCases = Array.from(
    new Set(
      tempRecords
        .filter((r) => r.item.rootClassification !== 'OUT_OF_SCOPE')
        .map((r) => r.caseKey)
    )
  ).sort();

  const caseSplitMap = new Map<string, SampleSplit>();
  const sortedByHash = [...distinctInScopeCases].sort(
    (a, b) => hashString(a, seed) - hashString(b, seed)
  );
  const holdoutTarget = distinctInScopeCases.length >= 4 ? Math.max(1, Math.round(distinctInScopeCases.length * 0.3)) : 0;

  sortedByHash.forEach((caseKey, idx) => {
    caseSplitMap.set(caseKey, idx < holdoutTarget ? 'HOLDOUT' : 'DISCOVERY');
  });

  // Step 5: Build preliminary pattern statistics on DISCOVERY sample (unique copies count ONCE!)
  const discoveryPatternSet = new Set<string>();
  const variationBuckets = new Map<
    string, // ruleId::signature
    {
      ruleId: string;
      signature: string;
      exampleName: string;
      uniqueKeys: Set<string>;
      rawCount: number;
      officialCount: number;
    }
  >();

  const getRuleIdForRoot = (root: ScopedRootName): { ruleId: string; ruleName: string; template: string } => {
    if (root === 'CONSULTANTS') {
      return {
        ruleId: 'R-CONS-01',
        ruleName: 'Consultant Deliverable Naming',
        template: '{CASE_REFERENCE} {MARK} C{CLASS} - {DOC_TYPE}.{ext} (forms) / {SHORT_DOC_TYPE} {TM_NUMBER} C{CLASS}.{ext} (official-style)',
      };
    }
    return {
      ruleId: 'R-CLNT-01',
      ruleName: 'Client Trademark Case Naming',
      template: '{CASE_REFERENCE} {MARK} C{CLASS} - {DOC_TYPE}.{ext} (forms) / {SHORT_DOC_TYPE} {TM_NUMBER} C{CLASS}.{ext} (official-style)',
    };
  };

  // Separate official doc rule for ALL CLIENTS official registry filings
  const assignRule = (rec: typeof tempRecords[number]) => {
    if (rec.item.rootClassification === 'OUT_OF_SCOPE') {
      return {
        ruleId: 'OUT',
        ruleName: 'Out of Scope',
        template: 'N/A (Outside ALL CLIENTS and CONSULTANTS)',
      };
    }
    if (rec.item.rootClassification === 'ALL CLIENTS' && rec.extracted.isOfficialEvidence) {
      return {
        ruleId: 'R-CLNT-OFF',
        ruleName: 'Official Trademark Record',
        template: '{CASE_REFERENCE} {MARK} C{CLASS} - {DOC_TYPE}.{ext} (forms) / {SHORT_DOC_TYPE} {TM_NUMBER} C{CLASS}.{ext} (official-style)',
      };
    }
    return getRuleIdForRoot(rec.item.rootClassification);
  };

  // Populate discovery pattern metrics
  for (const rec of tempRecords) {
    if (rec.item.rootClassification === 'OUT_OF_SCOPE') continue;
    const split = caseSplitMap.get(rec.caseKey) ?? 'DISCOVERY';
    const copy = copyFlags.get(rec.item.id)!;
    const rule = assignRule(rec);

    if (split === 'DISCOVERY') {
      discoveryPatternSet.add(rec.patternSignature);
    }

    const bucketKey = `${rule.ruleId}::${rec.patternSignature}`;
    if (!variationBuckets.has(bucketKey)) {
      variationBuckets.set(bucketKey, {
        ruleId: rule.ruleId,
        signature: rec.patternSignature,
        exampleName: rec.item.fileName,
        uniqueKeys: new Set(),
        rawCount: 0,
        officialCount: 0,
      });
    }
    const bucket = variationBuckets.get(bucketKey)!;
    bucket.rawCount += 1;
    if (!copy.isCopy) {
      bucket.uniqueKeys.add(rec.item.id);
    }
    if (rec.extracted.isOfficialEvidence) {
      bucket.officialCount += 1;
    }
  }

  // Step 6: Build AuditedFileRecord[] with proposed names, evidence, Review triggers
  const records: AuditedFileRecord[] = tempRecords.map((rec) => {
    const copy = copyFlags.get(rec.item.id)!;
    const rule = assignRule(rec);
    const split: SampleSplit = caseSplitMap.get(rec.caseKey) ?? 'DISCOVERY';
    const reviewReasons: string[] = [];
    const ambiguityTriggers: string[] = [];
    const evidenceParts: string[] = [];
    const conflictDetails: string[] = [];

    if (rec.item.rootClassification === 'OUT_OF_SCOPE') {
      return {
        item: rec.item,
        caseKey: rec.caseKey,
        parentFolderPath: rec.parentFolderPath,
        extracted: rec.extracted,
        patternSignature: rec.patternSignature,
        isRepeatedCopy: copy.isCopy,
        copyGroupId: copy.groupId,
        copyReason: copy.reason,
        sampleSplit: 'DISCOVERY',
        ruleId: rule.ruleId,
        ruleName: rule.ruleName,
        proposedFilename: rec.item.fileName,
        proposedFullPath: rec.item.fullPath,
        status: 'OUT_OF_SCOPE',
        evidenceSummary: `Path sits outside the 2 scoped folders (ALL CLIENTS, CONSULTANTS).`,
        reviewReasons: ['Outside scoped audit roots'],
        ambiguityTriggers: [],
        canInspectContent: false,
        inspection: rec.inspection,
        collisionWithIds: [],
      };
    }

    const officialCaseRef = caseOfficialRef.get(rec.caseKey);
    const distinctCaseNums = caseCaseNums.get(rec.caseKey);
    const distinctTmNums = caseTmNums.get(rec.caseKey);

    // Check conflicts — NEVER guess or merge different cases!
    if (distinctCaseNums && distinctCaseNums.size > 1) {
      const list = Array.from(distinctCaseNums).join(', ');
      conflictDetails.push(`Multiple case numbers found in same folder: ${list}`);
      reviewReasons.push(`Conflicting case numbers (${list})`);
      ambiguityTriggers.push('Conflicting case numbers');
    }
    if (distinctTmNums && distinctTmNums.size > 1) {
      const list = Array.from(distinctTmNums).join(', ');
      conflictDetails.push(`Multiple TM numbers found in same folder: ${list}`);
      reviewReasons.push(`Conflicting TM numbers (${list})`);
      ambiguityTriggers.push('Conflicting TM numbers');
    }

    // Effective tokens (prefer official case reference only when NO conflict exists)
    const hasCaseConflict = Boolean(distinctCaseNums && distinctCaseNums.size > 1);
    const hasTmConflict = Boolean(distinctTmNums && distinctTmNums.size > 1);

    const effClient = rec.extracted.clientCode || officialCaseRef?.clientCode || null;
    const effCase = hasCaseConflict
      ? null
      : rec.extracted.caseNumber || officialCaseRef?.caseNumber || null;
    const effTm = hasTmConflict
      ? null
      : rec.extracted.tmNumber || officialCaseRef?.tmNumber || null;
    const effMark = rec.extracted.trademarkName;
    const effDocType = rec.extracted.documentType;
    const brandexFolder = parseBrandexFolder(rec.item.caseFolder);
    const officeType = officeRecordType(rec.item);
    const addressTag = officeType === 'ADDRESS';
    const shortLabel = officialShortLabel(effDocType, rec.item.fileName);
    const isOtherService = /\b(?:SECP|SSCP|COMPANY|COPYRIGHT|COPY[ -]RIGHTS|CPR|PVT|PRIVATE[ -]+LIMITED|SMC|NTN)\b/i.test(rec.item.caseFolder);
    if (officeType === 'BILLING') {
      reviewReasons.push('Billing/invoice or estimate — separate from trademark rename scope; retain pending exact review');
      ambiguityTriggers.push('Billing document; no rename or delete authorization');
    } else if (officeType === 'NTN') {
      reviewReasons.push('NTN profile — retain as tax/client history; separate administrative naming');
      ambiguityTriggers.push('Retain NTN/tax profile');
    }
    if (!brandexFolder && !addressTag && !officeType) {
      reviewReasons.push(isOtherService ? 'Non-trademark service folder — separate naming rule needed' : 'Case folder does not match the confirmed Brandex naming pattern');
      ambiguityTriggers.push('Unconfirmed case folder format');
    }
    if (addressTag) {
      const embedded = rec.item.fileName.replace(/_/g,' ').match(/(?:^|[^A-Z0-9])([ANX])[- ]?(\d{1,3})(?=$|[^A-Z0-9])/i);
      if (embedded && effClient && embedded[1].toUpperCase()+embedded[2].padStart(3,'0') !== effClient) {
        reviewReasons.push('Address tag client code conflicts with parent folder');
        ambiguityTriggers.push('Conflicting client code');
      }
    }
    // Never silently rewrite a file whose own case number contradicts its folder.
    const fileReference = findBrandexReference(rec.item.fileName);
    if (brandexFolder && fileReference && fileReference !== brandexFolder.reference) {
      reviewReasons.push('Filename case reference conflicts with the case folder');
      ambiguityTriggers.push('Conflicting case numbers');
    }
    const clientPrefix = rec.item.clientOrConsultantFolder.match(/^([ANX])[- ]?(\d{1,3})(?=\s|$|[-_])/i);
    if (brandexFolder && clientPrefix) {
      const folderCode = clientPrefix[1].toUpperCase() + clientPrefix[2].padStart(3, '0');
      const caseCode = brandexFolder.client;
      if (caseCode !== folderCode && caseCode !== folderCode.slice(1)) {
        reviewReasons.push('Case reference conflicts with client folder code');
        ambiguityTriggers.push('Conflicting client code');
      }
    }
    // Where both folder and filename contain six/seven-digit TM values, reject conflicts.
    const normalizedFileName = rec.item.fileName.replace(/_/g, ' ');
    const fileTms = [...new Set([...normalizedFileName.matchAll(/(?:^|[^A-Z0-9])(\d{6,7})\s+C\s*-?\s*\d{1,2}(?=$|[^A-Z0-9])/gi), ...normalizedFileName.matchAll(/\b(?:TM|TRADEMARK)[\s#:_-]*(\d{6,7})\b/gi)].map(m=>m[1]))];
    if (brandexFolder?.tm && fileTms.some(tm => tm !== brandexFolder.tm)) {
      reviewReasons.push('Filename TM number conflicts with the case folder');
      ambiguityTriggers.push('Conflicting TM numbers');
    }
    if (brandexFolder && rec.inspection?.extractedCaseNumber && normalizeBrandexReference(rec.inspection.extractedCaseNumber) !== brandexFolder.reference) {
      reviewReasons.push('Inspected document case reference conflicts with folder');
      ambiguityTriggers.push('Conflicting case numbers');
    }
    if (brandexFolder?.tm && rec.inspection?.extractedTmNumber && rec.inspection.extractedTmNumber.replace(/^(?:TM|REG|SER|SN)[-_ ]?/i,'') !== brandexFolder.tm) {
      reviewReasons.push('Inspected document TM number conflicts with folder');
      ambiguityTriggers.push('Conflicting TM numbers');
    }
    const classesInName = [...new Set([...rec.item.fileName.matchAll(/(?:^|[^A-Z0-9])C\s*-?\s*(\d{1,2})(?=$|[^A-Z0-9])/gi)].map(m => 'C'+Number(m[1])))];
    if (brandexFolder && classesInName.some(c => c !== brandexFolder.cls)) {
      reviewReasons.push('Filename class conflicts with case folder');
      ambiguityTriggers.push('Conflicting class');
    }
    if (shortLabel && (!brandexFolder?.tm || !effTm || !brandexFolder?.cls)) {
      reviewReasons.push('Official-style filename requires confirmed TM number and class');
      ambiguityTriggers.push('Missing confirmed TM number or class');
    }
    const effDate = rec.extracted.dateToken;

    if (!effClient) {
      reviewReasons.push('Missing client/consultant code');
      ambiguityTriggers.push('Missing client/consultant code');
    } else {
      evidenceParts.push(`Code: ${effClient} (${rec.extracted.clientCode ? rec.extracted.clientCodeSource : 'Official case ref'})`);
    }

    if (!effCase && !hasCaseConflict && !addressTag && !officeType) {
      reviewReasons.push('Missing case number');
      ambiguityTriggers.push('Missing case number');
    } else if (effCase) {
      evidenceParts.push(`Case: ${effCase} (${rec.extracted.caseNumber ? rec.extracted.caseNumberSource : 'Official case ref'})`);
    }

    if (rec.item.rootClassification === 'ALL CLIENTS' && !addressTag && !officeType) {
      if (!effTm && !effMark && !hasTmConflict) {
        reviewReasons.push('Missing TM number and trademark name');
        ambiguityTriggers.push('Missing TM number');
      } else if (effTm) {
        evidenceParts.push(`TM: ${effTm} (${rec.extracted.tmNumber ? rec.extracted.tmNumberSource : 'Official case ref'})`);
      } else if (effMark) {
        evidenceParts.push(`Mark: ${effMark} (${rec.extracted.trademarkNameSource})`);
      }
    }

    if (!effDocType) {
      reviewReasons.push('Unclear document type');
      ambiguityTriggers.push('Unclear document type');
    } else {
      evidenceParts.push(`Doc: ${effDocType} (${rec.extracted.documentTypeSource})`);
    }

    if (rec.isGeneric) {
      reviewReasons.push('Generic filename lacks descriptive tokens');
      ambiguityTriggers.push('Generic filename');
    }

    if (rec.extracted.isOfficialEvidence) {
      evidenceParts.unshift(`Official priority: ${rec.extracted.officialReasons[0]}`);
    }

    const extSuffix = rec.item.extension ? (rec.item.fileName.match(/\.[^.]+$/)?.[0] || `.${rec.item.extension}`) : '';
    let proposedFilename = rec.item.fileName;

    if (reviewReasons.length === 0) {
      const parts: string[] = [];
      if (effClient) parts.push(sanitizeToken(effClient));
      if (effCase) parts.push(effCase.replace(/[^A-Za-z0-9-]+/g, '-'));
      if (rec.item.rootClassification === 'ALL CLIENTS') {
        parts.push(effTm ? sanitizeToken(effTm) : sanitizeToken(effMark || 'MARK'));
      }
      if (effDocType) parts.push(sanitizeToken(effDocType));
      if (rule.ruleId === 'R-CLNT-OFF') parts.push('OFFICIAL');
      if (effDate) parts.push(effDate);
      if (rec.extracted.versionToken) parts.push(rec.extracted.versionToken);
      const brandex = parseBrandexFolder(rec.item.caseFolder);
      proposedFilename = addressTag && effClient
        ? `${effClient} TAG ADDRESS${extSuffix}`
        : shortLabel && brandex?.tm
        ? `${shortLabel} ${brandex.tm} ${brandex.cls}${extSuffix}`
        : brandex && effDocType
        ? `${brandex.reference} ${brandex.mark} ${brandex.cls} - ${effDocType.replace(/_/g, ' ')}${extSuffix}`
        : `${parts.filter(Boolean).join('_')}${extSuffix}`;
    } else {
      // Partial transparent preview marked REVIEW — never guesses missing fields!
      const parts: string[] = ['REVIEW'];
      if (effClient) parts.push(sanitizeToken(effClient));
      if (effCase) parts.push(effCase.replace(/[^A-Za-z0-9-]+/g, '-'));
      if (rec.item.rootClassification === 'ALL CLIENTS' && (effTm || effMark)) {
        parts.push(sanitizeToken(effTm || effMark || ''));
      }
      parts.push(effDocType ? sanitizeToken(effDocType) : sanitizeToken(rec.stemCleaned) || 'UNIDENTIFIED');
      if (effDate) parts.push(effDate);
      proposedFilename = rec.item.fileName;
    }

    const proposedFullPath = rec.parentFolderPath
      ? `${rec.parentFolderPath}/${proposedFilename}`
      : proposedFilename;

    let status: AuditStatus =
      reviewReasons.length > 0
        ? 'REVIEW'
        : rec.extracted.isOfficialEvidence
        ? 'OFFICIAL_PRIORITY'
        : 'PROPOSED';

    if (copy.isCopy) {
      evidenceParts.push(`Repeated copy (counted once in pattern rules)`);
    }

    const canInspectContent =
      rec.item.source === 'drive' &&
      Boolean(rec.item.driveFileId) &&
      ambiguityTriggers.length > 0;

    return {
      item: rec.item,
      caseKey: rec.caseKey,
      parentFolderPath: rec.parentFolderPath,
      extracted: rec.extracted,
      patternSignature: rec.patternSignature,
      isRepeatedCopy: copy.isCopy,
      copyGroupId: copy.groupId,
      copyReason: copy.reason,
      sampleSplit: split,
      ruleId: rule.ruleId,
      ruleName: rule.ruleName,
      proposedFilename,
      proposedFullPath,
      status,
      evidenceSummary: evidenceParts.join(' · ') || 'No supporting identifiers found in path.',
      reviewReasons,
      ambiguityTriggers,
      canInspectContent,
      inspection: rec.inspection,
      conflictsWithCase: conflictDetails.length > 0 ? conflictDetails : undefined,
      collisionWithIds: [],
    };
  });

  // Step 7: Detect duplicate-name collisions within the same target parent folder
  const targetFolderMap = new Map<string, AuditedFileRecord[]>();
  for (const r of records) {
    if (r.status === 'OUT_OF_SCOPE') continue;
    const key = `${r.parentFolderPath.toLowerCase()}::${r.proposedFilename.toLowerCase()}`;
    if (!targetFolderMap.has(key)) targetFolderMap.set(key, []);
    targetFolderMap.get(key)!.push(r);
  }

  const exceptions: ExceptionItem[] = [];
  let collisionCount = 0;

  targetFolderMap.forEach((group) => {
    if (group.length > 1) {
      const ids = group.map((g) => g.item.id);
      for (const g of group) {
        g.collisionWithIds = ids.filter((id) => id !== g.item.id);
        g.status = 'COLLISION';
        collisionCount++;
      }
      exceptions.push({
        id: `col-${group[0].item.id}`,
        category: 'COLLISION',
        severity: 'HIGH',
        title: `Duplicate proposed name: ${group[0].proposedFilename}`,
        detail: `${group.length} files in "${group[0].parentFolderPath}" would collide under the exact same proposed filename. Add sequence, subtype, or version suffix before applying any rename.`,
        affectedPaths: group.map((g) => g.item.fullPath),
        proposedName: group[0].proposedFilename,
        root: group[0].item.rootClassification,
        caseKey: group[0].caseKey,
      });
    }
  });

  // Step 8: Build Case summaries & Conflict exceptions
  const caseMap = new Map<string, CaseSummary>();
  for (const r of records) {
    if (!caseMap.has(r.caseKey)) {
      caseMap.set(r.caseKey, {
        caseKey: r.caseKey,
        root: r.item.rootClassification,
        clientOrConsultantFolder: r.item.clientOrConsultantFolder,
        caseFolder: r.item.caseFolder,
        clientCode: r.extracted.clientCode,
        caseNumber: r.extracted.caseNumber,
        tmNumber: r.extracted.tmNumber,
        trademarkName: r.extracted.trademarkName,
        sampleSplit: r.sampleSplit,
        totalFiles: 0,
        uniqueFiles: 0,
        repeatedCopies: 0,
        officialDocs: 0,
        reviewCount: 0,
        collisionCount: 0,
        stages: [],
        hasConflict: false,
        conflictDetails: [],
      });
    }
    const c = caseMap.get(r.caseKey)!;
    c.totalFiles += 1;
    if (r.isRepeatedCopy) c.repeatedCopies += 1;
    else c.uniqueFiles += 1;
    if (r.extracted.isOfficialEvidence) c.officialDocs += 1;
    if (r.status === 'REVIEW') c.reviewCount += 1;
    if (r.status === 'COLLISION') c.collisionCount += 1;
    if (!c.clientCode && r.extracted.clientCode) c.clientCode = r.extracted.clientCode;
    if (!c.caseNumber && r.extracted.caseNumber) c.caseNumber = r.extracted.caseNumber;
    if (!c.tmNumber && r.extracted.tmNumber) c.tmNumber = r.extracted.tmNumber;
    if (!c.trademarkName && r.extracted.trademarkName) c.trademarkName = r.extracted.trademarkName;
    if (r.item.stagePath && !c.stages.includes(r.item.stagePath)) c.stages.push(r.item.stagePath);
    if (r.conflictsWithCase) {
      c.hasConflict = true;
      for (const d of r.conflictsWithCase) {
        if (!c.conflictDetails.includes(d)) c.conflictDetails.push(d);
      }
    }
  }

  const cases = Array.from(caseMap.values()).sort((a, b) => {
    if (a.root !== b.root) return a.root.localeCompare(b.root);
    return a.clientOrConsultantFolder.localeCompare(b.clientOrConsultantFolder);
  });

  for (const c of cases) {
    if (c.hasConflict) {
      const caseFiles = records.filter((r) => r.caseKey === c.caseKey);
      exceptions.push({
        id: `cnf-${c.caseKey}`,
        category: 'CONFLICT',
        severity: 'HIGH',
        title: `Conflicting identifiers in ${c.caseFolder}`,
        detail: c.conflictDetails.join(' · ') + ' — Never combined automatically; confirm case separation.',
        affectedPaths: caseFiles.map((f) => f.item.fullPath),
        root: c.root,
        caseKey: c.caseKey,
      });
    }
  }

  // Repeated copies, Missing values, Generic names, Out of scope exceptions
  for (const r of records) {
    if (r.status === 'OUT_OF_SCOPE') {
      exceptions.push({
        id: `oos-${r.item.id}`,
        category: 'OUT_OF_SCOPE',
        severity: 'INFO',
        title: `Outside scoped folders: ${r.item.fileName}`,
        detail: `Excluded from naming rule inference because root "${r.item.rootFolderName}" is neither ALL CLIENTS nor CONSULTANTS.`,
        affectedPaths: [r.item.fullPath],
        root: r.item.rootClassification,
        caseKey: r.caseKey,
      });
      continue;
    }

    if (r.isRepeatedCopy) {
      exceptions.push({
        id: `cpy-${r.item.id}`,
        category: 'REPEATED_COPY',
        severity: 'INFO',
        title: `Repeated copy excluded from pattern count: ${r.item.fileName}`,
        detail: `${r.copyReason || 'Duplicate copy'}. Counted once when computing pattern frequency.`,
        affectedPaths: [r.item.fullPath],
        root: r.item.rootClassification,
        caseKey: r.caseKey,
      });
    }

    if (r.ambiguityTriggers.includes('Generic filename')) {
      exceptions.push({
        id: `gen-${r.item.id}`,
        category: 'GENERIC_NAME',
        severity: 'MEDIUM',
        title: `Generic filename requires inspection: ${r.item.fileName}`,
        detail: `Filename provides no descriptive case or document tokens. Read file contents read-only or review manually.`,
        affectedPaths: [r.item.fullPath],
        root: r.item.rootClassification,
        caseKey: r.caseKey,
      });
    } else if (r.status === 'REVIEW' && !r.conflictsWithCase) {
      exceptions.push({
        id: `mis-${r.item.id}`,
        category: 'MISSING_FIELD',
        severity: 'MEDIUM',
        title: `Review needed: ${r.item.fileName}`,
        detail: r.reviewReasons.join(' · '),
        affectedPaths: [r.item.fullPath],
        proposedName: r.proposedFilename,
        root: r.item.rootClassification,
        caseKey: r.caseKey,
      });
    }
  }

  // Step 9: Assemble Deliverable (1) Naming Rules with pattern variations (unique vs raw) & examples
  const ruleDefs: Array<{
    ruleId: string;
    name: string;
    scope: ScopedRootName | 'BOTH';
    documentScope: string;
    template: string;
    rationale: string;
    priorityNote: string;
  }> = [
    {
      ruleId: 'R-CLNT-OFF',
      name: 'Official Trademark Record',
      scope: 'ALL CLIENTS',
      documentScope: 'Filing receipts, registration certificates, office actions, notices, executed PoAs, renewals, assignments',
      template: '{CASE_REFERENCE} {MARK} C{CLASS} - {DOC_TYPE}.{ext} (forms) / {SHORT_DOC_TYPE} {TM_NUMBER} C{CLASS}.{ext} (official-style)',
      rationale:
        'Separates verified registry and statutory filings from working drafts so authoritative references are immediately distinguishable and never overridden by bulk informal filenames.',
      priorityNote:
        'Takes strict precedence over majority folder naming habits. Case/TM numbers from official records anchor neighboring files only when no conflict exists.',
    },
    {
      ruleId: 'R-CLNT-01',
      name: 'Client Trademark Case Naming',
      scope: 'ALL CLIENTS',
      documentScope: 'Clearance reports, specimens, applications, OA responses, correspondence, and working drafts',
      template: '{CASE_REFERENCE} {MARK} C{CLASS} - {DOC_TYPE}.{ext} (forms) / {SHORT_DOC_TYPE} {TM_NUMBER} C{CLASS}.{ext} (official-style)',
      rationale:
        'Keeps client code, case number, trademark identifier, document type, and ISO date sortable across Case and Stage folders without relying on folder nesting alone.',
      priorityNote:
        'Repeated copies count once when measuring variation frequency. Majority patterns act only as clues — missing or conflicting IDs remain marked Review.',
    },
    {
      ruleId: 'R-CONS-01',
      name: 'Consultant Deliverable Naming',
      scope: 'CONSULTANTS',
      documentScope: 'Consultant reports, search analyses, invoices, engagement agreements, and correspondence',
      template: '{CASE_REFERENCE} {MARK} C{CLASS} - {DOC_TYPE}.{ext} (forms) / {SHORT_DOC_TYPE} {TM_NUMBER} C{CLASS}.{ext} (official-style)',
      rationale:
        'Gives external consultant folders consistent attribution by consultant/matter code, document type, and ISO filing date without forcing trademark-only fields where not applicable.',
      priorityNote:
        'When a consultant deliverable clearly cites a trademark case number or official receipt, confirm no collision with ALL CLIENTS before applying any rename.',
    },
  ];

  const rules: NamingRule[] = ruleDefs
    .map((def) => {
      const ruleRecords = records.filter((r) => r.ruleId === def.ruleId);
      if (ruleRecords.length === 0) return null;

      const discUnique = ruleRecords.filter((r) => r.sampleSplit === 'DISCOVERY' && !r.isRepeatedCopy).length;
      const holdUnique = ruleRecords.filter((r) => r.sampleSplit === 'HOLDOUT' && !r.isRepeatedCopy).length;
      const officialCount = ruleRecords.filter((r) => r.extracted.isOfficialEvidence).length;

      const rawVariations = Array.from(variationBuckets.values())
        .filter((b) => b.ruleId === def.ruleId)
        .sort((a, b) => b.uniqueKeys.size - a.uniqueKeys.size || b.rawCount - a.rawCount);

      const totalUniqueForRule = rawVariations.reduce((sum, v) => sum + v.uniqueKeys.size, 0) || 1;
      const variations: PatternVariation[] = rawVariations.slice(0, 8).map((v, idx) => ({
        signature: v.signature,
        exampleName: v.exampleName,
        uniqueCount: v.uniqueKeys.size,
        rawCount: v.rawCount,
        officialCount: v.officialCount,
        shareOfUniquePct: Math.round((v.uniqueKeys.size / totalUniqueForRule) * 100),
        isMajority: idx === 0,
        hasOfficialPriority: v.officialCount > 0,
      }));

      const majoritySig = variations[0]?.signature || '—';
      const officialOverrideVariation = variations.find((v) => !v.isMajority && v.hasOfficialPriority);
      if (officialOverrideVariation) {
        exceptions.push({
          id: `ovr-${def.ruleId}`,
          category: 'MAJORITY_OVERRIDE',
          severity: 'INFO',
          title: `Majority pattern differs from official records (${def.ruleId})`,
          detail: `Most common pattern "${majoritySig}" (${variations[0].uniqueCount} unique) is treated as a clue only; official filings follow "${officialOverrideVariation.signature}" (${officialOverrideVariation.officialCount} official).`,
          affectedPaths: [variations[0].exampleName, officialOverrideVariation.exampleName],
          root: def.scope === 'BOTH' ? 'ALL CLIENTS' : def.scope,
          caseKey: def.ruleId,
        });
      }

      const examples = ruleRecords
        .filter((r) => r.status === 'OFFICIAL_PRIORITY' || r.status === 'PROPOSED')
        .slice(0, 4)
        .map((r) => ({
          beforePath: r.item.fullPath,
          afterFilename: r.proposedFilename,
          evidence: r.evidenceSummary,
          isOfficial: r.extracted.isOfficialEvidence,
        }));

      const holdoutUnseen = ruleRecords
        .filter((r) => r.sampleSplit === 'HOLDOUT' && !discoveryPatternSet.has(r.patternSignature))
        .map((r) => r.patternSignature);
      const gapsOnHoldout = Array.from(new Set(holdoutUnseen)).slice(0, 5);

      return {
        ...def,
        discoveryUniqueCount: discUnique,
        holdoutUniqueCount: holdUnique,
        totalRawCount: ruleRecords.length,
        officialEvidenceCount: officialCount,
        majorityClueSignature: majoritySig,
        variations,
        examples,
        gapsOnHoldout,
      } satisfies NamingRule;
    })
    .filter((r): r is NamingRule => r !== null);

  // Step 10: Holdout Validation Summary
  const inScopeRecords = records.filter((r) => r.status !== 'OUT_OF_SCOPE');
  const discRecords = inScopeRecords.filter((r) => r.sampleSplit === 'DISCOVERY');
  const holdRecords = inScopeRecords.filter((r) => r.sampleSplit === 'HOLDOUT');

  const pct = (part: number, total: number) => (total === 0 ? 0 : Math.round((part / total) * 100));

  const discProposed = discRecords.filter((r) => r.status === 'PROPOSED' || r.status === 'OFFICIAL_PRIORITY').length;
  const holdProposed = holdRecords.filter((r) => r.status === 'PROPOSED' || r.status === 'OFFICIAL_PRIORITY').length;
  const discReview = discRecords.filter((r) => r.status === 'REVIEW' || r.status === 'COLLISION').length;
  const holdReview = holdRecords.filter((r) => r.status === 'REVIEW' || r.status === 'COLLISION').length;

  const unseenMap = new Map<string, { count: number; examplePath: string }>();
  for (const r of holdRecords) {
    if (!discoveryPatternSet.has(r.patternSignature)) {
      const entry = unseenMap.get(r.patternSignature) || { count: 0, examplePath: r.item.fullPath };
      entry.count += 1;
      unseenMap.set(r.patternSignature, entry);
    }
  }
  const unseenPatternsInHoldout = Array.from(unseenMap.entries())
    .map(([signature, v]) => ({ signature, ...v }))
    .sort((a, b) => b.count - a.count);

  const discoveryCaseCount = Array.from(caseSplitMap.values()).filter((v) => v === 'DISCOVERY').length;
  const holdoutCaseCount = Array.from(caseSplitMap.values()).filter((v) => v === 'HOLDOUT').length;

  const holdout: HoldoutValidationSummary = {
    seed,
    discoveryCaseCount,
    holdoutCaseCount,
    discoveryFileCount: discRecords.length,
    holdoutFileCount: holdRecords.length,
    discoveryProposedPct: pct(discProposed, discRecords.length),
    holdoutProposedPct: pct(holdProposed, holdRecords.length),
    discoveryReviewPct: pct(discReview, discRecords.length),
    holdoutReviewPct: pct(holdReview, holdRecords.length),
    unseenPatternsInHoldout,
    recommendationNote:
      holdoutCaseCount === 0
        ? 'Fewer than 4 distinct cases detected — add more cases across ALL CLIENTS and CONSULTANTS to run an independent holdout check.'
        : unseenPatternsInHoldout.length === 0
        ? `Rules generalized across ${holdoutCaseCount} unseen holdout case(s) with no unmapped filename structures (${pct(holdProposed, holdRecords.length)}% cleanly resolved).`
        : `${unseenPatternsInHoldout.length} filename pattern(s) appeared only in the holdout sample. Inspect those exceptions before finalizing rules.`,
  };

  return {
    generatedAt: new Date().toISOString(),
    sourceMode: options.sourceMode,
    sourceLabel: options.sourceLabel,
    scopedRootsPresent: Array.from(scopedRootsPresentSet),
    outOfScopeCount: records.length - inScopeRecords.length,
    records,
    cases,
    rules,
    exceptions: exceptions.sort((a, b) => {
      const rank = { HIGH: 0, MEDIUM: 1, INFO: 2 };
      return rank[a.severity] - rank[b.severity];
    }),
    holdout,
    totals: {
      totalFiles: records.length,
      inScopeFiles: inScopeRecords.length,
      uniqueFiles: inScopeRecords.filter((r) => !r.isRepeatedCopy).length,
      repeatedCopies: inScopeRecords.filter((r) => r.isRepeatedCopy).length,
      totalCases: distinctInScopeCases.length,
      proposedCount: inScopeRecords.filter((r) => r.status === 'PROPOSED').length,
      officialPriorityCount: inScopeRecords.filter((r) => r.status === 'OFFICIAL_PRIORITY').length,
      reviewCount: inScopeRecords.filter((r) => r.status === 'REVIEW').length,
      collisionCount,
    },
  };
}

// RFC-4180 CSV escaping
function csvCell(val: string | number | boolean | null | undefined): string {
  const s = val == null ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportPreviewAsCsv(report: AuditReport): string {
  const header = [
    'Root',
    'Current Path',
    'Proposed Filename',
    'Rule Used',
    'Status',
    'Evidence',
    'Sample Split',
    'Repeated Copy',
    'Client Code',
    'Case Number',
    'TM Number',
    'Trademark Name',
    'Stage',
    'Document Type',
    'Review Reasons',
  ];
  const rows = report.records.map((r) => [
    r.item.rootClassification,
    r.item.fullPath,
    r.proposedFilename,
    r.ruleId,
    r.status,
    r.evidenceSummary,
    r.sampleSplit,
    r.isRepeatedCopy ? 'Yes' : 'No',
    r.extracted.clientCode || '',
    r.extracted.caseNumber || '',
    r.extracted.tmNumber || '',
    r.extracted.trademarkName || '',
    r.extracted.stage || '',
    r.extracted.documentType || '',
    r.reviewReasons.join('; '),
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

export function exportPreviewAsTsv(report: AuditReport): string {
  const header = [
    'Root',
    'Current Path',
    'Proposed Filename',
    'Rule Used',
    'Status',
    'Evidence',
    'Sample Split',
    'Repeated Copy',
    'Review Reasons',
  ];
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  const rows = report.records.map((r) => [
    r.item.rootClassification,
    r.item.fullPath,
    r.proposedFilename,
    r.ruleId,
    r.status,
    r.evidenceSummary,
    r.sampleSplit,
    r.isRepeatedCopy ? 'Yes' : 'No',
    r.reviewReasons.join('; '),
  ]);
  return [header, ...rows].map((row) => row.map(clean).join('\t')).join('\n');
}

export function exportAuditAsMarkdown(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(`# Read-Only Drive Naming Audit Report`);
  lines.push(``);
  lines.push(`- **Generated:** ${report.generatedAt}`);
  lines.push(`- **Source:** ${report.sourceLabel}`);
  lines.push(`- **Scoped Folders:** ${report.scopedRootsPresent.join(', ') || 'None detected'}`);
  lines.push(`- **Files Scanned:** ${report.totals.inScopeFiles} in-scope (${report.totals.uniqueFiles} unique, ${report.totals.repeatedCopies} repeated copies counted once), ${report.outOfScopeCount} out-of-scope`);
  lines.push(`- **Holdout Check (seed ${report.holdout.seed}):** Discovery ${report.holdout.discoveryCaseCount} cases (${report.holdout.discoveryProposedPct}% resolved) · Holdout ${report.holdout.holdoutCaseCount} cases (${report.holdout.holdoutProposedPct}% resolved)`);
  lines.push(`- **Mode:** Strictly Read-Only (no files renamed, moved, or deleted)`);
  lines.push(``);
  lines.push(`## 1. Naming Rules & Pattern Frequency`);
  lines.push(``);
  for (const rule of report.rules) {
    lines.push(`### ${rule.ruleId} — ${rule.name} (${rule.scope})`);
    lines.push(`- **Template:** \`${rule.template}\``);
    lines.push(`- **Document Scope:** ${rule.documentScope}`);
    lines.push(`- **Counts:** ${rule.discoveryUniqueCount} discovery unique · ${rule.holdoutUniqueCount} holdout unique · ${rule.totalRawCount} raw files · ${rule.officialEvidenceCount} official records`);
    lines.push(`- **Priority Note:** ${rule.priorityNote}`);
    lines.push(`- **Observed Pattern Variations (repeated copies count once):**`);
    for (const v of rule.variations) {
      lines.push(`  - \`${v.signature}\` — ${v.uniqueCount} unique / ${v.rawCount} raw (${v.shareOfUniquePct}%)${v.isMajority ? ' [Majority clue]' : ''}${v.hasOfficialPriority ? ' [Official evidence]' : ''}`);
    }
    if (rule.examples.length > 0) {
      lines.push(`- **Examples:**`);
      for (const ex of rule.examples) {
        lines.push(`  - \`${ex.beforePath}\` → \`${ex.afterFilename}\``);
      }
    }
    lines.push(``);
  }

  lines.push(`## 2. Preview Table`);
  lines.push(``);
  lines.push(`| Current Path | Proposed Filename | Rule Used | Status | Evidence |`);
  lines.push(`| --- | --- | --- | --- | --- |`);
  for (const r of report.records.slice(0, 200)) {
    lines.push(`| \`${r.item.fullPath}\` | \`${r.proposedFilename}\` | ${r.ruleId} | ${r.status} | ${r.evidenceSummary.replace(/\|/g, '/')} |`);
  }
  if (report.records.length > 200) {
    lines.push(`| … (${report.records.length - 200} more rows omitted; use CSV/JSON export for full table) | | | | |`);
  }
  lines.push(``);

  lines.push(`## 3. Exceptions & Duplicate-Name Collisions`);
  lines.push(``);
  if (report.exceptions.length === 0) {
    lines.push(`No exceptions or duplicate-name collisions detected.`);
  } else {
    for (const ex of report.exceptions.slice(0, 150)) {
      lines.push(`- **[${ex.severity} · ${ex.category}] ${ex.title}** — ${ex.detail}`);
    }
  }
  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
