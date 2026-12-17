import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'common.dart';
import 'record_reader.dart';

/// The switches an admin controls (`FirmSettings.model_policy` on the web).
/// Everything is off unless an admin turned it on, except [knowledgeGraph],
/// which is on unless an admin turned it off.
@immutable
class FirmFeatures {
  const FirmFeatures({
    this.voiceAgent = false,
    this.knowledgeGraph = true,
    this.emailTriage = false,
    this.calendar = false,
    this.dailyBrief = false,
    this.hearingCapture = false,
    this.closureWorkflow = false,
    this.knowledgeCards = false,
    this.zeroDataRetention = false,
    this.webBrowser = false,
  });

  factory FirmFeatures.fromFields(Fields f) => FirmFeatures(
    voiceAgent: f.data['voice_agent'] == true,
    knowledgeGraph: f.data['knowledge_graph'] != false,
    emailTriage: f.data['email_triage'] == true,
    calendar: f.data['calendar'] == true,
    dailyBrief: f.data['daily_brief'] == true,
    hearingCapture: f.data['hearing_capture'] == true,
    closureWorkflow: f.data['closure_workflow'] == true,
    knowledgeCards: f.data['knowledge_cards'] == true,
    zeroDataRetention: f.data['zero_data_retention'] == true,
    webBrowser: f.data['web_browser'] == true,
  );

  final bool voiceAgent;
  final bool knowledgeGraph;
  final bool emailTriage;
  final bool calendar;
  final bool dailyBrief;
  final bool hearingCapture;
  final bool closureWorkflow;
  final bool knowledgeCards;
  final bool zeroDataRetention;

  /// Lisa's browser (Admin, Model governance). Off unless an admin turned it on.
  /// The site must also run it; the web checks that on the server.
  final bool webBrowser;
}

/// A firm (collection `firms`).
class Firm extends OsRecord {
  const Firm({
    super.id,
    super.created,
    super.updated,
    this.name = '',
    this.slug = '',
    this.region = Region.unknown,
    this.features = const FirmFeatures(),
    this.pushShowMatter = false,
  });

  factory Firm.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Firm(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      name: f.str('name'),
      slug: f.str('slug'),
      region: Region.fromWire(f.data['region']),
      features: FirmFeatures.fromFields(Fields.fromJson(f.sub('settings')?.data['model_policy'])),
      pushShowMatter: f.boolean('push_show_matter'),
    );
  }

  final String name;
  final String slug;
  final Region region;
  final FirmFeatures features;

  /// Phone notices may carry the matter's short reference (an admin switch; off by default).
  final bool pushShowMatter;
}
