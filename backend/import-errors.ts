export const importErrors = {
  UNSUPPORTED_FORMAT: 'Extension non prise en charge / Unsupported file extension.',
  INVALID_FILE: 'Fichier invalide, corrompu ou ne correspondant pas à son extension / Invalid file or format mismatch.',
  ENCRYPTED_FILE: 'Fichier chiffré ou protégé. Importez une copie déverrouillée / Encrypted file. Import an unlocked copy.',
  FILE_TOO_LARGE: 'Fichier de 8 Mo maximum / Maximum file size: 8 MB.',
  ARCHIVE_LIMIT: 'Archive trop volumineuse ou trop complexe après décompression / Archive exceeds extraction limits.',
  TEXT_LIMIT: 'Le contenu extrait dépasse 40 000 caractères. Découpez le document / Extracted text exceeds 40,000 characters. Split the document.',
  EMPTY_FILE: 'Aucun texte exploitable. Les scans et images nécessitent un OCR / No readable text. Scans and images require OCR.',
  UNSAFE_XML: 'Les déclarations DTD et entités XML personnalisées ne sont pas autorisées / XML DTDs and custom entities are not allowed.',
  IMPORT_TIMEOUT: 'Extraction trop longue ou trop complexe. Simplifiez le fichier / Extraction timed out. Simplify the file.',
  IMPORT_BUSY: 'Deux imports sont déjà en cours. Réessayez dans un instant / Two imports are running. Try again shortly.',
} as const;
export type ImportErrorCode = keyof typeof importErrors;
export class ImportError extends Error {
  constructor(public code: ImportErrorCode) { super(importErrors[code]); }
}
