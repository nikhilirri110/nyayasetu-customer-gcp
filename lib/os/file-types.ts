// Files the matter record accepts. The engine reads each of them:
// documents, email (with attachments), spreadsheets, slides, and images
// (scans and photos are read natively by the model; Nyaya Setu also looks at attached photos directly).
export const SOURCE_EXTENSIONS = [
  'pdf', 'docx', 'doc', 'rtf', 'odt', 'txt', 'md', 'json', 'xml', 'htm', 'html',
  'eml', 'msg',
  'xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv', 'tsv',
  'pptx', 'odp',
  'png', 'jpg', 'jpeg', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'heif',
] as const;

export const SOURCE_ACCEPT = SOURCE_EXTENSIONS.map((e) => `.${e}`).join(',');
export const SOURCE_TYPES_LABEL = 'PDF (including scans), Word, RTF, text, email (EML, MSG), Excel, CSV, PowerPoint and images';
export const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

export function isSourceFile(name: string): boolean {
  const ext = name.toLowerCase().split('.').pop() || '';
  return (SOURCE_EXTENSIONS as readonly string[]).includes(ext);
}
