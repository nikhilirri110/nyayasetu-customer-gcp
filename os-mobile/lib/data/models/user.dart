import 'package:pocketbase/pocketbase.dart';

import 'advocate.dart';
import 'common.dart';
import 'record_reader.dart';

/// A lawyer or staff member (collection `users`).
class OsUser extends OsRecord {
  const OsUser({
    super.id,
    super.created,
    super.updated,
    this.email = '',
    this.name = '',
    this.avatar = '',
    this.firm = '',
    this.role = Role.unknown,
    this.title = '',
    this.initials = '',
    this.office = '',
    this.timezone = '',
    this.causelistNames = const [],
    this.enrolmentNo = '',
    this.advocateIds = const [],
    this.courts = const [],
    this.portalMobile = '',
    this.causelistConfirmed = const [],
    this.causelistRejected = const [],
    this.identityPromptedAt,
    this.hasIdentityFields = false,
  });

  factory OsUser.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return OsUser(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      email: f.str('email'),
      name: f.str('name'),
      avatar: f.str('avatar'),
      firm: f.str('firm'),
      role: Role.fromWire(f.data['role']),
      title: f.str('title'),
      initials: f.str('initials'),
      office: f.str('office'),
      timezone: f.str('timezone'),
      causelistNames: f.strings('causelist_names'),
      enrolmentNo: f.str('enrolment_no'),
      advocateIds: f.objects('advocate_ids', AdvocateId.fromJson),
      courts: f.objects('courts', PracticeCourt.fromJson),
      portalMobile: f.str('portal_mobile'),
      causelistConfirmed: f.strings('causelist_confirmed'),
      causelistRejected: f.strings('causelist_rejected'),
      identityPromptedAt: f.date('identity_prompted_at'),
      hasIdentityFields: r.data.containsKey('advocate_ids'),
    );
  }

  final String email;
  final String name;

  /// The stored file name, not a URL.
  final String avatar;
  final String firm;
  final Role role;
  final String title;
  final String initials;
  final String office;

  /// IANA zone for briefs, reminders and "today"; empty when the person has not set one.
  final String timezone;

  /// The person's name as cause lists print it, in every spelling they gave.
  final List<String> causelistNames;

  /// Bar enrolment number (the older single field; [advocateIds] carries it now).
  final String enrolmentNo;

  /// Identity numbers in any format, each with its kind.
  final List<AdvocateId> advocateIds;

  /// Courts the advocate practises in, primary first.
  final List<PracticeCourt> courts;

  /// The mobile number court portals send OTPs to (shown only).
  final String portalMobile;

  /// Exact printed names the advocate confirmed are them.
  final List<String> causelistConfirmed;

  /// Exact printed names the advocate said are not them.
  final List<String> causelistRejected;

  /// When the identity step was last offered and put off.
  final DateTime? identityPromptedAt;

  /// The server has the identity fields (round 2): before that, the
  /// identity step is not offered.
  final bool hasIdentityFields;

  /// The identity step has something in it: a name, a number or a court.
  bool get identityDone => causelistNames.isNotEmpty || advocateIds.isNotEmpty || courts.isNotEmpty || enrolmentNo.isNotEmpty;

  /// The identity numbers, with the older enrolment number as one when it is
  /// not among them yet.
  List<AdvocateId> get allAdvocateIds {
    final old = enrolmentNo.trim();
    if (old.isEmpty || advocateIds.any((a) => a.norm == normalizeAdvocateId(old))) return advocateIds;
    return [AdvocateId(kind: AdvocateIdKind.enrolment, value: old), ...advocateIds];
  }

  /// Initials for an avatar: the stored ones, else the first letters of the name.
  String get avatarInitials {
    if (initials.isNotEmpty) return initials;
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '';
    final first = parts.first[0];
    return (parts.length == 1 ? first : first + parts.last[0]).toUpperCase();
  }
}
