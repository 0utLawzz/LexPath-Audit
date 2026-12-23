import type { RawInventoryItem, RootScopeClassification } from '../types/audit';
import { normalizeScopedRootName, splitFileExtension } from './driveClient';

function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.length > 0));
}

function detectDelimiter(text: string): string {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);

  let tabCount = 0;
  let commaCount = 0;
  for (const line of sampleLines) {
    tabCount += (line.match(/\t/g) || []).length;
    commaCount += (line.match(/,/g) || []).length;
  }

  if (tabCount > 0 && tabCount >= commaCount) return '\t';
  if (commaCount > 0) return ',';
  return '\t';
}

export function normalizePathSegments(rawPath: string): string[] {
  const normalized = rawPath
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/');

  return normalized
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function classifyPathScope(segments: string[]): {
  classification: RootScopeClassification;
  effectiveSegments: string[];
} {
  // Look for ALL CLIENTS or CONSULTANTS anywhere near the top (e.g., My Drive/ALL CLIENTS/...)
  for (let i = 0; i < Math.min(segments.length, 4); i++) {
    const match = normalizeScopedRootName(segments[i]);
    if (match) {
      return {
        classification: match,
        effectiveSegments: segments.slice(i),
      };
    }
  }
  return {
    classification: 'OUT_OF_SCOPE',
    effectiveSegments: segments,
  };
}

export function parsePathsInput(rawText: string): {
  items: RawInventoryItem[];
  skippedRows: number;
  detectedFormat: string;
} {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { items: [], skippedRows: 0, detectedFormat: 'Empty' };
  }

  const delimiter = detectDelimiter(trimmed);
  const rows = parseDelimitedRows(trimmed, delimiter);
  if (rows.length === 0) {
    return { items: [], skippedRows: 0, detectedFormat: 'Empty' };
  }

  const headerCandidates = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  const hasHeader = headerCandidates.some((h) =>
    [
      'path',
      'full_path',
      'filepath',
      'file_path',
      'drive_path',
      'location',
      'relative_path',
      'name',
      'filename',
      'file_name',
    ].includes(h)
  );

  const findCol = (names: string[]) => headerCandidates.findIndex((h) => names.includes(h));

  const pathCol = hasHeader
    ? findCol(['full_path', 'path', 'filepath', 'file_path', 'drive_path', 'relative_path', 'location'])
    : 0;
  const nameCol = hasHeader ? findCol(['filename', 'file_name', 'name', 'file']) : -1;
  const md5Col = hasHeader ? findCol(['md5', 'md5checksum', 'hash', 'sha256', 'checksum']) : -1;
  const sizeCol = hasHeader ? findCol(['size', 'size_bytes', 'bytes', 'file_size']) : -1;
  const idCol = hasHeader ? findCol(['id', 'file_id', 'drive_id', 'drive_file_id']) : -1;
  const modCol = hasHeader ? findCol(['modified', 'modified_time', 'modifiedtime', 'updated', 'date']) : -1;
  const mimeCol = hasHeader ? findCol(['mime', 'mimetype', 'mime_type', 'type']) : -1;

  const startIndex = hasHeader ? 1 : 0;
  const items: RawInventoryItem[] = [];
  let skippedRows = 0;

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i];
    let rawPath = '';
    if (pathCol >= 0 && row[pathCol]) {
      rawPath = row[pathCol];
      if (nameCol >= 0 && row[nameCol] && !rawPath.endsWith(row[nameCol])) {
        rawPath = `${rawPath.replace(/\/$/, '')}/${row[nameCol]}`;
      }
    } else if (nameCol >= 0 && row[nameCol]) {
      rawPath = row[nameCol];
    } else {
      rawPath = row[0] || '';
    }

    const segmentsRaw = normalizePathSegments(rawPath);
    if (segmentsRaw.length === 0) {
      skippedRows++;
      continue;
    }

    // Skip trailing directory entries explicitly ending with '/'
    if (rawPath.trim().endsWith('/') && nameCol < 0) {
      skippedRows++;
      continue;
    }

    const { classification, effectiveSegments } = classifyPathScope(segmentsRaw);
    const segments = effectiveSegments;
    const fileName = segments[segments.length - 1];
    const rootFolderName = segments[0] || '(Unknown)';
    const clientOrConsultantFolder = segments.length >= 3 ? segments[1] : '(Root-level)';
    const caseFolder =
      segments.length >= 4 ? segments[2] : segments.length === 3 ? segments[1] : '(Unassigned)';
    const stageParts = segments.length > 4 ? segments.slice(3, -1) : [];
    const stagePath = stageParts.join(' / ');
    const { ext } = splitFileExtension(fileName);

    const parsedSize = sizeCol >= 0 && row[sizeCol] ? Number(row[sizeCol].replace(/[^0-9]/g, '')) : undefined;
    const md5Val = md5Col >= 0 && row[md5Col] ? row[md5Col].trim() : undefined;
    const idVal = idCol >= 0 && row[idCol] ? row[idCol].trim() : undefined;
    const modVal = modCol >= 0 && row[modCol] ? row[modCol].trim() : undefined;
    const mimeVal = mimeCol >= 0 && row[mimeCol] ? row[mimeCol].trim() : undefined;

    items.push({
      id: `csv:${i}:${idVal || items.length}`,
      source: 'csv',
      driveFileId: idVal || undefined,
      mimeType: mimeVal || undefined,
      fullPath: segmentsRaw.join('/'),
      segments,
      rootClassification: classification,
      rootFolderName,
      clientOrConsultantFolder,
      caseFolder,
      stagePath,
      fileName,
      extension: ext,
      sizeBytes: Number.isFinite(parsedSize) && parsedSize! > 0 ? parsedSize : undefined,
      md5Checksum: md5Val || undefined,
      modifiedTime: modVal || undefined,
    });
  }

  const formatName =
    delimiter === '\t'
      ? hasHeader
        ? 'TSV with header'
        : 'TSV / plain path lines'
      : hasHeader
      ? 'CSV with header'
      : 'CSV path list';

  return { items, skippedRows, detectedFormat: formatName };
}
