import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import '../../core/api/api_client.dart' show UploadFile;
import '../../core/format.dart' show clockTime, shortDateAt;
import '../../data/models.dart';

/// A new matter opened from an email lead (`/matters/new?lead=<id>`): the
/// lead's email becomes a text document for Lisa's intake, so she fills the
/// form the usual way and the lawyer still opens the matter (the web's
/// `useLeadPrefill`). Null when the lead cannot be read (removed, or not
/// visible to this person); the form then simply starts blank.
///
/// The email itself is readable only by the mailbox owner; a partner opening
/// someone else's lead gets the lead's summary.
Future<UploadFile?> leadEmailFile(PocketBase pb, String leadId) async {
  final Lead lead;
  try {
    lead = Lead.fromRecord(await pb.collection('leads').getOne(leadId));
  } on ClientException {
    return null;
  }
  InboxItem? item;
  if (lead.inboxItem.isNotEmpty) {
    try {
      item = InboxItem.fromRecord(await pb.collection('inbox_items').getOne(lead.inboxItem));
    } on ClientException {
      item = null;
    }
  }
  final body = leadEmailText(lead, item);
  final who = (lead.name.isNotEmpty ? lead.name : lead.email).replaceAll(RegExp(r'[^\w .@-]+'), ' ').trim();
  final name = 'Email from ${who.length > 60 ? who.substring(0, 60) : (who.isEmpty ? 'a new client' : who)}.txt';
  return UploadFile(name: name, bytes: Uint8List.fromList(utf8.encode(body)), field: 'file');
}

/// The text of the lead's email, as the web writes it for intake.
String leadEmailText(Lead lead, InboxItem? item) {
  final received = item?.receivedAt?.toLocal();
  final lines = <String>[
    'Email from ${lead.name.isNotEmpty ? '${lead.name} <${lead.email}>' : lead.email}',
    if (received != null) 'Received: ${shortDateAt(DateTime.utc(received.year, received.month, received.day))} ${clockTime(received)}',
    'Subject: ${item != null && item.subject.isNotEmpty ? item.subject : lead.summary}',
    item != null && item.snippet.isNotEmpty ? item.snippet : lead.summary,
    if (item?.read != null && item!.read!.summary.isNotEmpty) "\nLisa's summary:\n${item.read!.summary.map((s) => '- $s').join('\n')}",
    if (lead.note.isNotEmpty) "\nLawyer's note: ${lead.note}",
  ];
  return lines.join('\n');
}
