import 'package:councilgpt_os/core/files/file_rules.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('file_rule_matches_web_extensions_and_limit', () {
    // SOURCE_EXTENSIONS in lib/os/file-types.ts, in the same order.
    const web = [
      'pdf', 'docx', 'doc', 'rtf', 'odt', 'txt', 'md', 'json', 'xml', 'htm', 'html',
      'eml', 'msg',
      'xlsx', 'xlsm', 'xlsb', 'xls', 'ods', 'csv', 'tsv',
      'pptx', 'odp',
      'png', 'jpg', 'jpeg', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'heif',
    ];
    expect(sourceExtensions, web.toSet());
    for (final e in web) {
      expect(FileRule.check('file.$e', 1), isNull, reason: e);
      expect(FileRule.check('FILE.${e.toUpperCase()}', 1), isNull, reason: e);
    }

    expect(maxSourceBytes, 50 * 1024 * 1024);
    expect(FileRule.check('big.pdf', maxSourceBytes), isNull);
    expect(FileRule.check('big.pdf', maxSourceBytes + 1), 'big.pdf is larger than 50 MB');
    expect(FileRule.check('notes.pdf', 0), 'notes.pdf is empty');
    expect(FileRule.check('setup.exe', 10), 'setup.exe is not a file type CouncilGPT can read');
    expect(FileRule.check('README', 10), 'README is not a file type CouncilGPT can read');
    expect(FileRule.check('archive.zip', 0), 'archive.zip is not a file type CouncilGPT can read');
    expect(maxAttachmentsPerMessage, 10);
  });
}
