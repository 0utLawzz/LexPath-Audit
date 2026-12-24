import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePathsInput } from '../src/lib/pathParser';
import { runNamingAudit } from '../src/lib/auditEngine';
import { scanScopedDriveFolders } from '../src/lib/driveClient';

test('Brandex case reference and TM are read from the folder, not inserted into filenames', () => {
  const input = 'path\n"ALL CLIENTS/X-787 QA/787-001 Name 656656 C4/787-001 Name 656656 C4 - TM-1.pdf"\n"CONSULTANTS/A-006 QA/A006-031 GLOW STUDIO C3/A006-031 GLOW STUDIO C3 - TM-48.pdf"';
  const report = runNamingAudit(parsePathsInput(input).items, { sourceMode: 'csv', sourceLabel: 'synthetic QA' });
  assert.equal(report.records.length, 2);
  assert.equal(report.records[0].extracted.caseNumber, '787-001');
  assert.equal(report.records[0].extracted.tmNumber, 'TM656656');
  assert.equal(report.records[0].proposedFilename, '787-001 Name C4 - TM-1.pdf');
  assert.equal(report.records[1].proposedFilename, 'A006-031 GLOW STUDIO C3 - TM-48.pdf');
});
test('conflicting TM and uncertain folders are review-only', () => {
  const input = 'path\n"ALL CLIENTS/X-787 QA/787-001 Name 656656 C4/787-001 Name 123456 C4 - TM-1.pdf"\n"ALL CLIENTS/X-787 QA/unknown/scan.pdf"';
  const report = runNamingAudit(parsePathsInput(input).items, { sourceMode: 'csv', sourceLabel: 'synthetic QA' });
  assert.equal(report.records[0].status, 'REVIEW');
  assert.equal(report.records[1].status, 'REVIEW');
});
test('read-only scan follows pagination and honors a folder cap', async () => {
 const original = globalThis.fetch;
 const ids: string[] = [];
 globalThis.fetch = async (url, options) => {
   assert.equal(options?.method, 'GET');
   ids.push(String(url));
   const token = new URL(String(url)).searchParams.get('pageToken');
   return Response.json(token ? {files:[{id:'2',name:'TM-48.pdf',mimeType:'application/pdf'}]} : {nextPageToken:'next',files:[{id:'1',name:'TM-1.pdf',mimeType:'application/pdf'}]});
 };
 try {
   const result=await scanScopedDriveFolders([{targetRoot:'ALL CLIENTS',folder:{id:'qa-root',name:'ALL CLIENTS',targetRoot:'ALL CLIENTS',sharedDriveName:'QA'}}],'synthetic',{maxFiles:2});
   assert.equal(result.items.length,2);
   assert.equal(ids.length,2);
 } finally { globalThis.fetch=original; }
});
test('5000 path audit processes the complete synthetic batch', () => {
  const paths = Array.from({length:5000},(_,i)=>'ALL CLIENTS/X-787 QA/787-'+String(i%999+1).padStart(3,'0')+' Mark 656656 C4/787-'+String(i%999+1).padStart(3,'0')+' Mark C4 - TM-'+String(i%5+1)+'.pdf').join('\n');
  const started=performance.now();
  const result=runNamingAudit(parsePathsInput(paths).items,{sourceMode:'csv',sourceLabel:'synthetic load test'});
  assert.equal(result.records.length,5000);
  console.log('5000 path audit duration ms',Math.round(performance.now()-started));
});

test('legacy A45 references normalize, six and seven digit TM numbers work, calendar dates never become case references', () => {
 const input = [
  'CONSULTANTS/A-045 QA/A45-021 SAMPLE ONE 911090 C3/ACK - A045-021 SAMPLE ONE 911090 C3 - 22-Dec-2022.docx',
  'CONSULTANTS/A-045 QA/A45-022 SAMPLE TWO 1000001 C3/Certificate_1000001.pdf',
  'CONSULTANTS/A-004 QA/A004-008 SAMPLE THREE C25 566753 COM/TM-16 A004-008 SAMPLE THREE C25 - 10-Feb-2022-1.pdf',
  'CONSULTANTS/A-045 QA/unknown/ACK - 22-Dec-2022.pdf',
  'CONSULTANTS/A-045 QA/A45-023 SAMPLE FOUR 1000002 C3/TM-1 SAMPLE FOUR 1000003 C3.pdf',
  'CONSULTANTS/A-045 QA/A45-024 SAMPLE FIVE 1000004 C3/A045-025 SAMPLE FIVE C3 - TM-48.pdf',
  'CONSULTANTS/A-045 QA/A45-025 SAMPLE SIX 1000005 C3/EXAMINATIONS_1000005.jpg',
  'CONSULTANTS/A-045 QA/A45-026 SAMPLE SEVEN (PVT) LTD [COMPANY]/NTN.pdf'
 ].join('\n');
 const r=runNamingAudit(parsePathsInput(input).items,{sourceMode:'csv',sourceLabel:'regression'});
 assert.equal(r.records[0].extracted.caseNumber,'A045-021');
 assert.equal(r.records[0].proposedFilename,'A045-021 SAMPLE ONE C3 - ACKNOWLEDGMENT.docx');
 assert.equal(r.records[1].extracted.tmNumber,'TM1000001');
 assert.equal(r.records[1].proposedFilename,'A045-022 SAMPLE TWO C3 - CERTIFICATE.pdf');
 assert.equal(r.records[2].extracted.tmNumber,'TM566753');
 assert.equal(r.records[2].extracted.caseNumber,'A004-008');
 assert.equal(r.records[3].extracted.caseNumber,null);
 assert.equal(r.records[3].status,'REVIEW');
 assert.equal(r.records[4].status,'REVIEW');
 assert.equal(r.records[5].status,'REVIEW');
 assert.equal(r.records[6].extracted.documentType,'EXAMINATION');
 assert.equal(r.records[7].status,'REVIEW');
});
