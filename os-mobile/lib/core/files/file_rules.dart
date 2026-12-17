/// File types the matter record accepts (`SOURCE_EXTENSIONS` in lib/os/file-types.ts).
const sourceExtensions = <String>{
  'pdf', 'docx', 'doc', 'rtf', 'odt', 'txt', 'md', 'json', 'xml', 'htm', 'html',
  'eml', 'msg',
  'xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv', 'tsv',
  'pptx', 'odp',
  'png', 'jpg', 'jpeg', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'heif',
};

/// 50 MB per file (`MAX_SOURCE_BYTES`).
const maxSourceBytes = 50 * 1024 * 1024;

/// Most files in one message to Lisa.
const maxAttachmentsPerMessage = 10;

/// What the file picker should offer, in plain words (`SOURCE_TYPES_LABEL`).
const sourceTypesLabel = 'PDF (including scans), Word, RTF, text, email (EML, MSG), Excel, CSV, PowerPoint and images';

abstract final class FileRule {
  /// Null when [name] with [bytes] bytes can be uploaded, otherwise the reason
  /// in words a lawyer can read. Checked before anything goes over the network.
  static String? check(String name, int bytes) {
    if (!isSourceFile(name)) return '$name is not a file type CouncilGPT can read';
    if (bytes <= 0) return '$name is empty';
    if (bytes > maxSourceBytes) return '$name is larger than 50 MB';
    return null;
  }
}

/// Same test as `isSourceFile`: the text after the last dot, any case.
bool isSourceFile(String name) {
  final ext = name.toLowerCase().split('.').last;
  return sourceExtensions.contains(ext);
}
