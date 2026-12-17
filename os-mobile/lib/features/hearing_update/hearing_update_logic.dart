// The evening hearing update (spec section 6): one hearing's form, what it
// must have before it can be saved, and the multipart request it becomes
// (`POST /api/os/matters/:id/hearing-update`).

import '../../core/api/api_client.dart' show UploadFile;
import '../../data/models.dart';
import '../journey/journey_logic.dart';

/// What the screen sends: plain fields, repeated fields and files.
typedef HearingUpdatePayload = ({Map<String, String> fields, Map<String, List<String>> lists, List<UploadFile> files});

/// One hearing's update while the advocate fills it in.
class HearingUpdateDraft {
  HearingUpdateDraft({required this.matterId, this.hearingId = '', required this.heldOn, this.courtHall = '', this.itemNo = ''});

  final String matterId;

  /// The hearing deadline this is about; empty for a hearing not on the dates.
  final String hearingId;
  CalendarDay heldOn;
  final Set<HearingOutcome> outcomes = {};
  CalendarDay? nextDate;

  /// The court gave no next date (or the advocate does not know it yet).
  bool nextNotGiven = false;
  String courtHall;
  String itemNo;

  /// What happened, as Markdown, and its attachments.
  String note = '';
  final List<UploadFile> noteFiles = [];

  /// Ideas for the case, as Markdown, and its attachments.
  String idea = '';
  final List<UploadFile> ideaFiles = [];

  /// Dictation recordings, kept with the note.
  final List<UploadFile> audio = [];

  /// Disposed of: the closing flow follows, and there is no next date.
  bool get disposed => outcomes.contains(HearingOutcome.disposed);

  /// Something has been entered.
  bool get touched => outcomes.isNotEmpty || nextDate != null || nextNotGiven || note.trim().isNotEmpty || idea.trim().isNotEmpty || noteFiles.isNotEmpty || ideaFiles.isNotEmpty;

  /// Why it cannot be saved yet, or null when it can.
  String? get problem {
    if (outcomes.isEmpty) return 'Pick what happened.';
    if (!disposed && !nextNotGiven && nextDate == null) return 'Add the next date, or tick "Not given yet".';
    final n = nextDate;
    if (!disposed && !nextNotGiven && n != null && n.compareTo(heldOn) <= 0) return 'The next date must be after the hearing.';
    if (note.length > 200000 || idea.length > 200000) return 'The note is too long.';
    return null;
  }

  bool get valid => problem == null;

  /// The request. Outcomes go as repeated `outcomes` fields, in the order offered.
  HearingUpdatePayload payload() {
    final ordered = [for (final o in HearingOutcome.values) if (outcomes.contains(o)) o.wire];
    final next = disposed || nextNotGiven ? null : nextDate;
    return (
      fields: {
        if (hearingId.isNotEmpty) 'hearing': hearingId,
        'held_on': heldOn.iso,
        'next_date': ?next?.iso,
        if (next != null && courtHall.trim().isNotEmpty) 'court_hall': courtHall.trim(),
        if (next != null && itemNo.trim().isNotEmpty) 'item_no': itemNo.trim(),
        'note': note.trim(),
        if (idea.trim().isNotEmpty) 'idea': idea.trim(),
      },
      lists: {'outcomes': ordered},
      files: [
        for (final f in noteFiles) UploadFile(name: f.name, path: f.path, bytes: f.bytes, field: 'note_files'),
        for (final f in ideaFiles) UploadFile(name: f.name, path: f.path, bytes: f.bytes, field: 'idea_files'),
        for (final f in audio) UploadFile(name: f.name, path: f.path, bytes: f.bytes, field: 'audio'),
      ],
    );
  }
}

/// The hearings to update, in court order: [hearings] of the day with no
/// outcome recorded yet, the one the link named first.
List<Deadline> hearingsToUpdate(List<Deadline> hearings, {String? first}) {
  final open = [
    for (final h in hearings)
      if (h.kind == DeadlineKind.hearing && (h.outcome.isEmpty || h.id == first)) h,
  ]..sort((a, b) {
      final hall = (int.tryParse(a.courtHall) ?? 1 << 20).compareTo(int.tryParse(b.courtHall) ?? 1 << 20);
      if (hall != 0) return hall;
      return (int.tryParse(a.itemNo) ?? 1 << 20).compareTo(int.tryParse(b.itemNo) ?? 1 << 20);
    });
  if (first == null || first.isEmpty) return open;
  final i = open.indexWhere((h) => h.id == first);
  if (i <= 0) return open;
  return [open[i], ...open.sublist(0, i), ...open.sublist(i + 1)];
}
