import type {
  ContentInspectionResult,
  DriveFolderMatch,
  RawInventoryItem,
  ScopedRootName,
} from '../types/audit';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

export const SCOPED_ROOT_TARGETS: ScopedRootName[] = ['ALL CLIENTS', 'CONSULTANTS'];

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

interface DriveApiFile {
  id: string;
  name: string;
  mimeType: string;
  parents?: string[];
  driveId?: string;
  size?: string;
  md5Checksum?: string;
  modifiedTime?: string;
  webViewLink?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

interface DriveListResponse {
  files?: DriveApiFile[];
  nextPageToken?: string;
}

interface SharedDrive {
  id: string;
  name: string;
}

// Strictly read-only GET helper. No PATCH/POST/PUT/DELETE methods exist in this client.
async function driveGet(
  url: string,
  accessToken: string,
  signal?: AbortSignal
): Promise<Response> {
  const requestSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000);
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    signal: requestSignal,
  });

  if (response.status === 401) {
    throw new DriveAuthError();
  }

  return response;
}

export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const folderUrlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderUrlMatch) return folderUrlMatch[1];

  const idQueryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idQueryMatch) return idQueryMatch[1];

  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) return trimmed;
  return null;
}

export function normalizeScopedRootName(name: string): ScopedRootName | null {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/^[\d.\-_)\s]+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

  if (cleaned === 'ALL CLIENTS' || cleaned === 'ALL CLIENT') return 'ALL CLIENTS';
  if (cleaned === 'CONSULTANTS' || cleaned === 'CONSULTANT') return 'CONSULTANTS';
  return null;
}

async function listSharedDrives(
  accessToken: string,
  signal?: AbortSignal
): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  let pageToken = '';

  try {
    do {
      const params = new URLSearchParams({
        pageSize: '100',
        fields: 'nextPageToken,drives(id,name)',
      });
      if (pageToken) params.set('pageToken', pageToken);
      const res = await driveGet(`${DRIVE_API}/drives?${params.toString()}`, accessToken, signal);
      if (!res.ok) break;
      const data = (await res.json()) as { drives?: SharedDrive[]; nextPageToken?: string };
      for (const drive of data.drives ?? []) {
        map[drive.id] = drive.name;
      }
      pageToken = data.nextPageToken ?? '';
    } while (pageToken);
  } catch (err) {
    if (err instanceof DriveAuthError || signal?.aborted || (err instanceof DOMException && err.name === 'TimeoutError')) throw err;
  }

  return map;
}

export async function findScopedFolders(
  accessToken: string,
  signal?: AbortSignal
): Promise<DriveFolderMatch[]> {
  const sharedDriveNames = await listSharedDrives(accessToken, signal);
  const matches: DriveFolderMatch[] = [];
  const seen = new Set<string>();

  for (const target of SCOPED_ROOT_TARGETS) {
    const query = `mimeType='${FOLDER_MIME}' and trashed=false and name contains '${target.replace(/'/g, "\\'")}'`;
    let pageToken = '';

    do {
      const params = new URLSearchParams({
        q: query,
        pageSize: '50',
        includeItemsFromAllDrives: 'true',
        supportsAllDrives: 'true',
        fields: 'nextPageToken,files(id,name,mimeType,driveId,modifiedTime,parents)',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const res = await driveGet(`${DRIVE_API}/files?${params.toString()}`, accessToken, signal);
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new Error(`Unable to search Google Drive folders (${res.status}): ${errBody.slice(0, 180)}`);
      }

      const data = (await res.json()) as DriveListResponse;
      for (const file of data.files ?? []) {
        if (seen.has(file.id)) continue;
        const normalized = normalizeScopedRootName(file.name);
        if (normalized !== target && !file.name.toUpperCase().includes(target)) continue;
        seen.add(file.id);
        matches.push({
          id: file.id,
          name: file.name,
          targetRoot: target,
          driveId: file.driveId,
          sharedDriveName: file.driveId ? sharedDriveNames[file.driveId] || 'Shared Drive' : 'My Drive',
          modifiedTime: file.modifiedTime,
        });
      }

      pageToken = data.nextPageToken ?? '';
    } while (pageToken);
  }

  // Sort exact matches first
  return matches.sort((a, b) => {
    const aExact = a.name.trim().toUpperCase() === a.targetRoot ? 0 : 1;
    const bExact = b.name.trim().toUpperCase() === b.targetRoot ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return a.name.localeCompare(b.name);
  });
}

export async function getFolderMetadata(
  folderId: string,
  targetRoot: ScopedRootName,
  accessToken: string,
  signal?: AbortSignal
): Promise<DriveFolderMatch> {
  const params = new URLSearchParams({
    supportsAllDrives: 'true',
    fields: 'id,name,mimeType,driveId,modifiedTime',
  });
  const res = await driveGet(
    `${DRIVE_API}/files/${encodeURIComponent(folderId)}?${params.toString()}`,
    accessToken,
    signal
  );
  if (!res.ok) {
    throw new Error(`Folder ID "${folderId}" could not be read (${res.status}). Check folder access permissions.`);
  }
  const file = (await res.json()) as DriveApiFile;
  if (file.mimeType !== FOLDER_MIME) {
    throw new Error(`"${file.name}" is a file, not a Google Drive folder.`);
  }
  return {
    id: file.id,
    name: file.name,
    targetRoot,
    driveId: file.driveId,
    sharedDriveName: file.driveId ? 'Shared Drive' : 'My Drive',
    modifiedTime: file.modifiedTime,
  };
}

export function splitFileExtension(fileName: string): { stem: string; ext: string } {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return { stem: fileName, ext: '' };
  }
  const candidateExt = fileName.slice(lastDot + 1);
  if (candidateExt.length > 8 || /\s/.test(candidateExt)) {
    return { stem: fileName, ext: '' };
  }
  return {
    stem: fileName.slice(0, lastDot),
    ext: candidateExt.toLowerCase(),
  };
}

export interface ScanProgress {
  rootName: ScopedRootName;
  foldersScanned: number;
  filesFound: number;
  currentPath: string;
}

export async function scanScopedDriveFolders(
  targets: Array<{ folder: DriveFolderMatch; targetRoot: ScopedRootName }>,
  accessToken: string,
  options: {
    maxFiles?: number;
    signal?: AbortSignal;
    onProgress?: (progress: ScanProgress) => void;
  } = {}
): Promise<{ items: RawInventoryItem[]; truncated: boolean; scannedFolderCount: number }> {
  const maxFiles = options.maxFiles ?? 5000;
  const items: RawInventoryItem[] = [];
  const visitedFolders = new Set<string>();
  let totalFoldersScanned = 0;
  let truncated = false;

  for (const entry of targets) {
    const { folder, targetRoot } = entry;
    const queue: Array<{ id: string; pathSegments: string[] }> = [
      { id: folder.id, pathSegments: [targetRoot] },
    ];

    while (queue.length > 0) {
      if (options.signal?.aborted) {
        throw new DOMException('Scan cancelled by user.', 'AbortError');
      }
      if (items.length >= maxFiles) {
        truncated = true;
        break;
      }

      const current = queue.shift()!;
      if (visitedFolders.has(current.id)) continue;
      visitedFolders.add(current.id);
      totalFoldersScanned += 1;

      const currentPath = current.pathSegments.join('/');
      options.onProgress?.({
        rootName: targetRoot,
        foldersScanned: totalFoldersScanned,
        filesFound: items.length,
        currentPath,
      });

      let pageToken = '';
      do {
        const params = new URLSearchParams({
          q: `'${current.id.replace(/'/g, "\\'")}' in parents and trashed=false`,
          pageSize: '200',
          includeItemsFromAllDrives: 'true',
          supportsAllDrives: 'true',
          fields:
            'nextPageToken,files(id,name,mimeType,size,md5Checksum,modifiedTime,webViewLink,shortcutDetails)',
        });
        if (pageToken) params.set('pageToken', pageToken);

        const res = await driveGet(`${DRIVE_API}/files?${params.toString()}`, accessToken, options.signal);
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          throw new Error(`Read-only listing failed in "${currentPath}" (${res.status}): ${text.slice(0, 140)}`);
        }

        const data = (await res.json()) as DriveListResponse;
        for (const f of data.files ?? []) {
          if (f.mimeType === FOLDER_MIME) {
            queue.push({ id: f.id, pathSegments: [...current.pathSegments, f.name] });
            continue;
          }

          if (items.length >= maxFiles) {
            truncated = true;
            break;
          }

          const segments = [...current.pathSegments, f.name];
          const rootFolderName = segments[0] || targetRoot;
          const clientOrConsultantFolder = segments.length >= 3 ? segments[1] : '(Root-level)';
          const caseFolder = segments.length >= 4 ? segments[2] : segments.length === 3 ? segments[1] : '(Unassigned)';
          const stageParts = segments.length > 4 ? segments.slice(3, -1) : [];
          const stagePath = stageParts.join(' / ');
          const { ext } = splitFileExtension(f.name);
          const isGoogleWorkspaceFile = f.mimeType.startsWith('application/vnd.google-apps.');

          items.push({
            id: `drv:${f.id}:${items.length}`,
            source: 'drive',
            driveFileId: f.id,
            mimeType: f.mimeType,
            fullPath: segments.join('/'),
            segments,
            rootClassification: targetRoot,
            rootFolderName,
            clientOrConsultantFolder,
            caseFolder,
            stagePath,
            fileName: f.name,
            extension: ext,
            sizeBytes: f.size ? Number(f.size) : undefined,
            md5Checksum: f.md5Checksum,
            modifiedTime: f.modifiedTime,
            webViewLink: f.webViewLink,
            isGoogleWorkspaceFile,
            isShortcut: f.mimeType === SHORTCUT_MIME,
          });
        }

        options.onProgress?.({
          rootName: targetRoot,
          foldersScanned: totalFoldersScanned,
          filesFound: items.length,
          currentPath,
        });

        if (truncated) break;
        pageToken = data.nextPageToken ?? '';
      } while (pageToken);
    }
  }

  return { items, truncated, scannedFolderCount: totalFoldersScanned };
}

function parseCluesFromText(rawText: string): {
  extractedClientCode?: string;
  extractedCaseNumber?: string;
  extractedTmNumber?: string;
  extractedTrademarkName?: string;
  extractedDocType?: string;
  officialHeaderDetected: boolean;
} {
  const sample = rawText.slice(0, 24000);
  const upper = sample.toUpperCase();

  const caseMatch =
    sample.match(/\b(?:case|matter|ref(?:erence)?|docket|file)\s*(?:no\.?|number|#|:)\s*([A-Z]{2,6}[-_/]?\d{2,6}(?:[-_/][A-Z0-9]{1,4})?)/i) ||
    sample.match(/\b([A-Z]{2,5}[-_](?:20\d{2}[-_])?\d{3,6})\b/);

  const tmMatch =
    sample.match(/\b(?:tm|trademark|serial|reg(?:istration)?|app(?:lication)?)\s*(?:no\.?|number|#|:)\s*(\d{5,10}|[A-Z]{2,4}\d{5,10})\b/i) ||
    sample.match(/\b(?:TM|REG|SER|SN)[-_ ]?(\d{6,9})\b/i);

  const clientMatch = sample.match(/\b(?:client\s*code|client\s*id|client\s*ref)\s*(?:#|:)?\s*([A-Z0-9]{2,8})\b/i);

  const markMatch = sample.match(
    /\b(?:mark|trademark|word\s*mark|brand)\s*(?:name)?\s*:\s*["']?([A-Za-z0-9][A-Za-z0-9 &'.-]{1,40})["']?/i
  );

  const officialMarkers = [
    'USPTO',
    'EUIPO',
    'UKIPO',
    'WIPO',
    'IP AUSTRALIA',
    'CIPO',
    'FILING RECEIPT',
    'CERTIFICATE OF REGISTRATION',
    'OFFICE ACTION',
    'NOTICE OF ALLOWANCE',
    'POWER OF ATTORNEY',
    'OFFICIAL RECEIPT',
    'EXAMINER REPORT',
    'PUBLICATION NOTICE',
    'STATEMENT OF USE',
    'ACKNOWLEDGEMENT RECEIPT',
  ];

  const foundMarkers = officialMarkers.filter((m) => upper.includes(m));
  let extractedDocType: string | undefined;
  if (upper.includes('CERTIFICATE OF REGISTRATION')) extractedDocType = 'Registration_Cert';
  else if (upper.includes('FILING RECEIPT') || upper.includes('ACKNOWLEDGEMENT RECEIPT')) extractedDocType = 'Filing_Receipt';
  else if (upper.includes('OFFICE ACTION') || upper.includes('EXAMINER REPORT')) extractedDocType = 'Office_Action';
  else if (upper.includes('NOTICE OF ALLOWANCE')) extractedDocType = 'Notice_of_Allowance';
  else if (upper.includes('POWER OF ATTORNEY')) extractedDocType = 'POA';
  else if (upper.includes('STATEMENT OF USE')) extractedDocType = 'Statement_of_Use';
  else if (upper.includes('PUBLICATION NOTICE')) extractedDocType = 'Publication_Notice';

  return {
    extractedClientCode: clientMatch?.[1]?.toUpperCase(),
    extractedCaseNumber: caseMatch?.[1]?.toUpperCase(),
    extractedTmNumber: tmMatch?.[1]?.toUpperCase(),
    extractedTrademarkName: markMatch?.[1]?.trim(),
    extractedDocType,
    officialHeaderDetected: foundMarkers.length > 0,
  };
}

function extractReadableStringsFromPdfBytes(bytes: Uint8Array): string {
  // Lightweight Latin-1 text-run extractor for uncompressed PDF objects (no external binary worker needed).
  const limit = Math.min(bytes.length, 180_000);
  let out = '';
  let current = '';
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      current += String.fromCharCode(b);
    } else {
      if (current.length >= 6) {
        out += current + ' ';
      }
      current = '';
    }
  }
  if (current.length >= 6) out += current;
  return out
    .replace(/\s+/g, ' ')
    .replace(/(?:obj|endobj|stream|endstream|xref|trailer|startxref|BT|ET|Tf|Td|TJ|Tm)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Read-only targeted content inspection — invoked ONLY when user asks to resolve a specific ambiguity.
export async function inspectDriveFileContent(
  item: RawInventoryItem,
  accessToken: string,
  signal?: AbortSignal
): Promise<ContentInspectionResult> {
  const checkedAt = new Date().toISOString();
  if (!item.driveFileId) {
    return {
      checkedAt,
      method: 'unsupported',
      snippet: '',
      officialHeaderDetected: false,
      note: 'No Drive file ID available (CSV/TSV path row). Verify manually or scan the live Google Drive folder.',
    };
  }

  const mime = item.mimeType || '';
  const encodedId = encodeURIComponent(item.driveFileId);

  try {
    // 1. Google Docs / Sheets / Slides — read-only export
    if (
      mime === 'application/vnd.google-apps.document' ||
      mime === 'application/vnd.google-apps.presentation'
    ) {
      const res = await driveGet(
        `${DRIVE_API}/files/${encodedId}/export?mimeType=text/plain`,
        accessToken,
        signal
      );
      if (!res.ok) {
        throw new Error(`Export failed (${res.status})`);
      }
      const text = await res.text();
      const clues = parseCluesFromText(text);
      return {
        checkedAt,
        method: 'google-export',
        snippet: text.replace(/\s+/g, ' ').trim().slice(0, 420),
        ...clues,
        note: clues.officialHeaderDetected
          ? 'Official registry/legal header detected inside exported Google document.'
          : 'Scanned exported text read-only to check for missing identifiers.',
      };
    }

    if (mime === 'application/vnd.google-apps.spreadsheet') {
      const res = await driveGet(
        `${DRIVE_API}/files/${encodedId}/export?mimeType=text/csv`,
        accessToken,
        signal
      );
      if (!res.ok) {
        throw new Error(`Spreadsheet export failed (${res.status})`);
      }
      const text = await res.text();
      const clues = parseCluesFromText(text);
      return {
        checkedAt,
        method: 'google-export',
        snippet: text.slice(0, 420),
        ...clues,
        note: 'Scanned first sheet CSV read-only for case and trademark references.',
      };
    }

    // 2. Plain text / CSV / TSV / Markdown / JSON
    if (
      mime.startsWith('text/') ||
      ['txt', 'csv', 'tsv', 'md', 'json', 'eml'].includes(item.extension)
    ) {
      const res = await driveGet(`${DRIVE_API}/files/${encodedId}?alt=media`, accessToken, signal);
      if (!res.ok) {
        throw new Error(`File read failed (${res.status})`);
      }
      const text = await res.text();
      const clues = parseCluesFromText(text);
      return {
        checkedAt,
        method: 'text',
        snippet: text.replace(/\s+/g, ' ').trim().slice(0, 420),
        ...clues,
        note: 'Read plain-text content read-only to resolve ambiguity.',
      };
    }

    // 3. PDF lightweight text scan (first 180 KB, read-only)
    if (mime === 'application/pdf' || item.extension === 'pdf') {
      const res = await fetch(`${DRIVE_API}/files/${encodedId}?alt=media`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Range: 'bytes=0-184320',
        },
        signal,
      });
      if (res.status === 401) throw new DriveAuthError();
      if (!res.ok && res.status !== 206) {
        throw new Error(`PDF read failed (${res.status})`);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      const extractedText = extractReadableStringsFromPdfBytes(buf);
      const clues = parseCluesFromText(extractedText);
      const hasUsefulSignal = Boolean(
        clues.extractedCaseNumber ||
          clues.extractedTmNumber ||
          clues.extractedClientCode ||
          clues.officialHeaderDetected
      );
      return {
        checkedAt,
        method: 'pdf-text-scan',
        snippet: extractedText.slice(0, 380),
        ...clues,
        note: hasUsefulSignal
          ? 'Found text clues in PDF header/objects (read-only byte range).'
          : 'PDF appears compressed or scanned image — open in Drive to confirm visually before renaming.',
      };
    }

    return {
      checkedAt,
      method: 'unsupported',
      snippet: '',
      officialHeaderDetected: false,
      note: `Binary format (${mime || item.extension || 'unknown'}) is not text-scannable in-browser. Keep marked Review until verified.`,
    };
  } catch (err) {
    if (err instanceof DriveAuthError) throw err;
    return {
      checkedAt,
      method: 'unsupported',
      snippet: '',
      officialHeaderDetected: false,
      note: 'Read-only inspection could not extract content.',
      error: err instanceof Error ? err.message : 'Unknown read error',
    };
  }
}
