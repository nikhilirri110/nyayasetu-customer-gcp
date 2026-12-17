import 'package:flutter/material.dart';

import '../../core/api/api_client.dart' show UploadFile;
import '../new_matter/new_matter_view.dart';

/// `/matters/new`, `/matters/new?lead=<id>` from an Inbox lead, and the same
/// path with files shared into the app ("New matter from these files").
class NewMatterScreen extends StatelessWidget {
  const NewMatterScreen({super.key, this.lead, this.files = const [], this.caseNumber, this.court, this.name});

  /// The email lead to start from, if any.
  final String? lead;

  /// Files to start from (already checked against the file rules).
  final List<UploadFile> files;

  /// "This is my case" from a cause-list entry: its case number, court and printed parties.
  final String? caseNumber;
  final String? court;
  final String? name;

  @override
  Widget build(BuildContext context) => NewMatterView(lead: lead, files: files, caseNumber: caseNumber, court: court, name: name);
}
