import 'package:pocketbase/pocketbase.dart';

import 'calendar_day.dart';
import 'record_reader.dart';

enum TaskStatus implements WireEnum {
  open('open'),
  done('done'),
  cancelled('cancelled'),
  unknown('');

  const TaskStatus(this.wire);

  @override
  final String wire;

  static TaskStatus fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

enum TaskPriority implements WireEnum {
  high('high'),
  normal('normal'),
  low('low'),
  unknown('');

  const TaskPriority(this.wire);

  @override
  final String wire;

  /// An empty value is normal.
  static TaskPriority fromWire(Object? raw) =>
      (raw == null || raw == '') ? normal : wireEnum(values, raw, unknown);
}

enum TaskOrigin implements WireEnum {
  manual('manual'),
  hearingNote('hearing_note'),
  email('email'),
  closure('closure'),
  voice('voice'),
  calendar('calendar'),
  unknown('');

  const TaskOrigin(this.wire);

  @override
  final String wire;

  static TaskOrigin fromWire(Object? raw) =>
      (raw == null || raw == '') ? manual : wireEnum(values, raw, unknown);
}

/// A to-do (collection `tasks`). Tasks are due on a day, not at a time.
class Task extends OsRecord {
  const Task({
    super.id,
    super.created,
    super.updated,
    this.firm = '',
    this.matter = '',
    this.title = '',
    this.detail = '',
    this.assignee = '',
    this.createdBy = '',
    this.due,
    this.status = TaskStatus.unknown,
    this.priority = TaskPriority.normal,
    this.origin = TaskOrigin.manual,
    this.originId = '',
    this.approvedBy = '',
    this.doneAt,
  });

  factory Task.fromRecord(RecordModel r) {
    final f = Fields.of(r);
    return Task(
      id: r.id,
      created: f.date('created'),
      updated: f.date('updated'),
      firm: f.str('firm'),
      matter: f.str('matter'),
      title: f.str('title'),
      detail: f.str('detail'),
      assignee: f.str('assignee'),
      createdBy: f.str('created_by'),
      due: f.date('due'),
      status: TaskStatus.fromWire(f.data['status']),
      priority: TaskPriority.fromWire(f.data['priority']),
      origin: TaskOrigin.fromWire(f.data['origin']),
      originId: f.str('origin_id'),
      approvedBy: f.str('approved_by'),
      doneAt: f.date('done_at'),
    );
  }

  final String firm;

  /// Empty for a task that belongs to no matter.
  final String matter;
  final String title;
  final String detail;
  final String assignee;
  final String createdBy;
  final DateTime? due;
  final TaskStatus status;
  final TaskPriority priority;
  final TaskOrigin origin;
  final String originId;
  final String approvedBy;
  final DateTime? doneAt;

  /// The day it is due, as the UTC date (like the web calendar).
  CalendarDay? get dueDay => dayOf(due, allDay: true);
}
