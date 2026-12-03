export const importExtensions = [
  '.pdf', '.docx', '.doc', '.txt', '.md', '.xlsx', '.xls', '.csv',
  '.pptx', '.ppt', '.odt', '.ods', '.rtf', '.html', '.htm', '.xml',
] as const;
export const importAccept = importExtensions.join(',');
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_IMPORT_CHARACTERS = 40_000;
export interface ImportedDocument {
  title: string;
  content: string;
  format: string;
  warnings: string[];
}
