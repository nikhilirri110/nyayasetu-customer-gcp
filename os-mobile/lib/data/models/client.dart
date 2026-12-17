import 'package:flutter/foundation.dart';
import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

/// Whether the client allows AI on its work.
enum AiPermission implements WireEnum {
  yes('yes'),
  no('no'),
  conditional('conditional'),
  unknown('');

  const AiPermission(this.wire);

  @override
  final String wire;

  static AiPermission fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A client's rules for how Lisa may work on its matters.
@immutable
class ClientAiPolicy {
  const ClientAiPolicy({
    this.aiPermitted = AiPermission.unknown,
    this.permittedUses = const [],
    this.prohibitedUses = const [],
    this.vendorRestrictions = '',
    this.residency = '',
    this.consentReference = '',
    this.responsibleAttorney = '',
    this.effectiveDate,
    this.effectiveDay,
  });

  factory ClientAiPolicy.fromJson(Object? json) {
    final f = Fields.fromJson(json);
    return ClientAiPolicy(
      aiPermitted: AiPermission.fromWire(f.data['ai_permitted']),
      permittedUses: f.strings('permitted_uses'),
      prohibitedUses: f.strings('prohibited_uses'),
      vendorRestrictions: f.str('vendor_restrictions'),
      residency: f.str('residency'),
      consentReference: f.str('consent_reference'),
      responsibleAttorney: f.str('responsible_attorney'),
      effectiveDate: f.date('effective_date'),
      effectiveDay: CalendarDay.tryParse(f.data['effective_date']),
    );
  }

  final AiPermission aiPermitted;
  final List<String> permittedUses;
  final List<String> prohibitedUses;
  final String vendorRestrictions;
  final String residency;
  final String consentReference;
  final String responsibleAttorney;
  final DateTime? effectiveDate;

  /// The date as written (`2026-10-18`), the one to show. The instant above is
  /// only for ordering.
  final CalendarDay? effectiveDay;
}

/// A client of the firm (collection `clients`). Named FirmClient so it never clashes with an HTTP client.
class FirmClient extends OsRecord {
  const FirmClient({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.name = '',
    this.industry = '',
    this.aiPolicy = const ClientAiPolicy(),
    this.notes = '',
    this.phone = '',
    this.language = '',
    this.email = '',
  });

  factory FirmClient.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return FirmClient(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      name: f.str('name'),
      industry: f.str('industry'),
      aiPolicy: ClientAiPolicy.fromJson(f.data['ai_policy']),
      notes: f.str('notes'),
      phone: f.str('phone'),
      language: f.str('language'),
      email: f.str('email'),
    );
  }

  final String firm;
  final String name;
  final String industry;
  final ClientAiPolicy aiPolicy;
  final String notes;

  /// The client's phone, for Lisa to call (India pilot).
  final String phone;

  /// `te`, `hi`, `en` or empty: the language Lisa speaks to the client.
  final String language;
  final String email;
}

/// A person at a client (collection `contacts`).
class Contact extends OsRecord {
  const Contact({super.id, super.created, super.updated, this.client = '', this.name = '', this.email = '', this.phone = '', this.role = ''});

  factory Contact.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Contact(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      client: f.str('client'),
      name: f.str('name'),
      email: f.str('email'),
      phone: f.str('phone'),
      role: f.str('role'),
    );
  }

  final String client;
  final String name;
  final String email;
  final String phone;
  final String role;
}
