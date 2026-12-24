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
