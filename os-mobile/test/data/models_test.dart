import 'package:councilgpt_os/data/models.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

RecordModel rec(Map<String, dynamic> data) => RecordModel.fromJson({'id': 'r1', ...data});

void main() {
  group('matter', () {
    test('matter_from_record_tolerates_missing_health', () {
      final m = Matter.fromRecord(rec({'name': 'Acme / Beta SPA', 'status': 'active'}));

      expect(m.name, 'Acme / Beta SPA');
      expect(m.health.openIssues, 0);
      expect(m.health.approvalsPending, 0);
      expect(m.health.nextDeadline, isNull);
      expect(m.health.costUsd, 0);
      expect(m.team, isEmpty);
      expect(m.deal.buyer, '');
      expect(m.closure, isNull);
      expect(m.executionPolicy.ruleFor(RiskClass.externalCommunication), ExecutionRule.unknown);
    });

    test('matter_health_reads_typed_numbers_and_next_deadline', () {
      final m = Matter.fromRecord(
        rec({
          'health': {
            'high_issues': 2,
            'open_issues': 7,
            'judgments': 1,
            'approvals_pending': 3,
            'sources_total': 40,
            'sources_reviewed': 31,
            'scope_processed_pct': 77.5,
            'next_deadline': {'title': 'Signing', 'due': '2026-10-30 12:00:00.000Z'},
            'cost_usd': 12.5,
            'lisa_minutes': 95,
          },
        }),
      );

      expect(m.health.highIssues, 2);
      expect(m.health.approvalsPending, 3);
      expect(m.health.sourcesReviewed, 31);
      expect(m.health.scopeProcessedPct, 77.5);
      expect(m.health.nextDeadline?.title, 'Signing');
      expect(m.health.nextDeadline?.due, DateTime.utc(2026, 10, 30, 12));
      expect(m.health.costUsd, 12.5);
    });

    test('matter_reads_the_rest_of_the_record', () {
      final m = Matter.fromRecord(
        rec({
          'firm': 'f1',
          'client': 'c1',
          'number': 'M-0042',
          'region': 'IN',
          'classification': 'privileged_confidential',
          'status': 'on_hold',
          'lisa_state': 'waiting',
          'team': ['u1', 'u2'],
          'walled_users': 'u9', // a single relation arrives as a bare string
          'jurisdictions': ['Delaware'],
          'legal_hold': true,
          'last_activity': '2026-10-18 09:15:00.000Z',
          'execution_policy': {'class_0': 'automatic', 'class_3': 'approval', 'class_4': 'blocked'},
          'client_ai_policy': {'ai_permitted': 'conditional', 'permitted_uses': ['review']},
          'deal': {'buyer': 'Acme', 'counterparty_counsel': {'name': 'Pat', 'firm': 'X LLP', 'email': 'p@x.com'}},
          'closure': {'status': 'checklist', 'checks': {'a': true, 'b': false}},
        }),
      );

      expect(m.region, Region.india);
      expect(m.classification, Classification.privilegedConfidential);
      expect(m.status, MatterStatus.onHold);
      expect(m.isOpen, isTrue);
      expect(m.lisaState, LisaState.waiting);
      expect(m.team, ['u1', 'u2']);
      expect(m.walledUsers, ['u9']);
      expect(m.legalHold, isTrue);
      expect(m.lastActivity, DateTime.utc(2026, 10, 18, 9, 15));
      expect(m.executionPolicy.ruleFor(RiskClass.readOnly), ExecutionRule.automatic);
      expect(m.executionPolicy.ruleFor(RiskClass.externalCommunication), ExecutionRule.approval);
      expect(m.executionPolicy.ruleFor(RiskClass.legallyConsequential), ExecutionRule.blocked);
      expect(m.clientAiPolicy.aiPermitted, AiPermission.conditional);
      expect(m.clientAiPolicy.permittedUses, ['review']);
      expect(m.deal.counterpartyCounsel?.firm, 'X LLP');
      expect(m.closure?.status, ClosureStatus.checklist);
      expect(m.closure?.checks, {'a': true, 'b': false});
    });
  });

  group('unknown values', () {
    test('unknown_status_maps_to_unknown', () {
      expect(Matter.fromRecord(rec({'status': 'frozen'})).status, MatterStatus.unknown);
      expect(Matter.fromRecord(rec({})).status, MatterStatus.unknown);
      expect(Matter.fromRecord(rec({'status': 7})).status, MatterStatus.unknown);
      expect(Plan.fromRecord(rec({'status': 'teleporting'})).status, PlanStatus.unknown);
      expect(Approval.fromRecord(rec({'status': 'maybe'})).status, ApprovalStatus.unknown);
      expect(Source.fromRecord(rec({'status': 'lost'})).status, SourceStatus.unknown);
      expect(Issue.fromRecord(rec({'status': 'weird'})).status, IssueStatus.unknown);
      expect(Proposal.fromRecord(rec({'change': 'teleport'})).change, ProposalChange.unknown);
      expect(Deadline.fromRecord(rec({'kind': 'party'})).kind, DeadlineKind.unknown);
      expect(Connector.fromRecord(rec({'status': 'zzz'})).status, ConnectorStatus.unknown);
    });

    test('known_values_still_map', () {
      expect(Matter.fromRecord(rec({'status': 'active'})).status, MatterStatus.active);
      expect(Approval.fromRecord(rec({'status': 'pending'})).status.isPending, isTrue);
      expect(Plan.fromRecord(rec({'status': 'completed'})).status, PlanStatus.completed);
    });

    test('design_system_enums_keep_the_web_fallbacks', () {
      // The web shows an unknown step as queued and an unknown severity as low.
      expect(PlanStep.fromRecord(rec({'status': 'brand_new'})).status, StepStatus.queued);
      expect(PlanStep.fromRecord(rec({'status': 'waiting_approval'})).status, StepStatus.waitingApproval);
      expect(PlanStep.fromRecord(rec({})).status, StepStatus.queued);
      expect(Issue.fromRecord(rec({'severity': 'catastrophic'})).severity, Severity.low);
      expect(Issue.fromRecord(rec({'severity': 'high'})).severity, Severity.high);
      expect(Issue.fromRecord(rec({'severity': 'medium'})).severity, Severity.medium);
    });

    test('empty_values_read_as_the_web_reads_them', () {
      expect(Task.fromRecord(rec({'priority': ''})).priority, TaskPriority.normal);
      expect(Task.fromRecord(rec({'origin': ''})).origin, TaskOrigin.manual);
      expect(InboxItem.fromRecord(rec({'category': ''})).category, InboxCategory.unclassified);
      expect(InboxItem.fromRecord(rec({'queue': ''})).queue, InboxQueue.none);
      expect(Memory.fromRecord(rec({'status': ''})).isActive, isTrue);
      expect(Memory.fromRecord(rec({'status': 'suggested'})).isActive, isFalse);
      expect(Approval.fromRecord(rec({'required_role': ''})).requiredRole, RequiredRole.any);
      expect(RiskClass.fromLevel(3), RiskClass.externalCommunication);
      expect(RiskClass.fromLevel(9), RiskClass.unknown);
      expect(RiskClass.fromLevel('2'), RiskClass.internalChange);
    });
  });

  group('tolerance', () {
    // Every model must survive an empty record and a record of the wrong types.
    final builders = <String, Object Function(RecordModel)>{
      'OsUser': OsUser.fromRecord,
      'Firm': Firm.fromRecord,
      'FirmClient': FirmClient.fromRecord,
      'Matter': Matter.fromRecord,
      'Source': Source.fromRecord,
      'SourceText': SourceText.fromRecord,
      'Plan': Plan.fromRecord,
      'PlanStep': PlanStep.fromRecord,
      'Issue': Issue.fromRecord,
      'Evidence': Evidence.fromRecord,
      'WorkProduct': WorkProduct.fromRecord,
      'Approval': Approval.fromRecord,
      'Proposal': Proposal.fromRecord,
      'Deadline': Deadline.fromRecord,
      'Task': Task.fromRecord,
      'Message': Message.fromRecord,
      'AuditEvent': AuditEvent.fromRecord,
      'CalendarEvent': CalendarEvent.fromRecord,
      'InboxItem': InboxItem.fromRecord,
      'Lead': Lead.fromRecord,
      'Brief': Brief.fromRecord,
      'BrowserTask': BrowserTask.fromRecord,
      'Connector': Connector.fromRecord,
      'Playbook': Playbook.fromRecord,
      'Clause': Clause.fromRecord,
      'LibraryDocument': LibraryDocument.fromRecord,
      'Memory': Memory.fromRecord,
      'HearingNote': HearingNote.fromRecord,
      'MatterGraph': MatterGraph.fromRecord,
      'DataExport': DataExport.fromRecord,
      'ComplianceControl': ComplianceControl.fromRecord,
      'EvaluationRun': EvaluationRun.fromRecord,
      'FirmIntake': FirmIntake.fromRecord,
      'Schedule': Schedule.fromRecord,
      'Device': Device.fromRecord,
    };

    const keys = [
      'name', 'title', 'status', 'kind', 'team', 'health', 'deal', 'steps', 'ask', 'items', 'segments', 'readings',
      'council', 'policy_decision', 'payload', 'citations', 'actions', 'attachments', 'data', 'graph', 'stats',
      'prefs', 'settings', 'closure', 'card', 'extracted', 'read', 'check', 'weekdays', 'channels', 'features',
      'positions', 'metrics', 'counts', 'evidence', 'candidates', 'execution_policy', 'client_ai_policy', 'due',
      'created', 'severity', 'risk_class', 'size', 'progress', 'cost_usd', 'start', 'end', 'for_date', 'held_on',
      'target_date', 'effective_date', 'p', 'screen', 'all_day', 'rows', 'columns', 'cells',
    ];

    test('every_model_reads_an_empty_record', () {
      builders.forEach((name, build) {
        expect(() => build(RecordModel()), returnsNormally, reason: name);
        expect(() => build(RecordModel.fromJson({'id': 'x'})), returnsNormally, reason: name);
      });
    });

    test('every_model_survives_wrongly_typed_fields', () {
      for (final junk in <Object?>[null, 'text', 12, 3.5, true, <Object?>[], {'a': 1}, [1, 'a', null, {}], '2026-13-45', 'Infinity', '-Infinity', 'NaN', '1e400', double.infinity, double.nan]) {
        final data = {for (final k in keys) k: junk};
        builders.forEach((name, build) {
          expect(() => build(RecordModel.fromJson({'id': 'x', ...data})), returnsNormally, reason: '$name with $junk');
        });
      }
    });

    test('an_empty_record_reads_as_empty_values', () {
      final empty = RecordModel.fromJson({'id': 'x'});

      final m = Matter.fromRecord(empty);
      expect([m.id, m.name, m.number, m.objective, m.summary, m.cnr, m.client], ['x', '', '', '', '', '', '']);
      expect([m.team, m.walledUsers, m.jurisdictions], [isEmpty, isEmpty, isEmpty].map((_) => const <String>[]));
      expect([m.status, m.region, m.lisaState, m.classification], [MatterStatus.unknown, Region.unknown, LisaState.unknown, Classification.unknown]);
      expect([m.targetDate, m.targetDay, m.lastActivity, m.created, m.closure], everyElement(isNull));
      expect([m.legalHold, m.health.openIssues, m.health.costUsd], [false, 0, 0]);

      final s = Source.fromRecord(empty);
      expect([s.title, s.filename, s.mime, s.error], ['', '', '', '']);
      expect([s.size, s.pages, s.injectionFlagCount], [0, 0, 0]);
      expect([s.status, s.origin, s.trust], [SourceStatus.unknown, SourceOrigin.unknown, SourceTrust.unknown]);
      expect(s.displayName, '');

      final p = PlanStep.fromRecord(empty);
      expect([p.title, p.error, p.approval], ['', '', '']);
      expect([p.status, p.riskClass, p.policyDecision], [StepStatus.queued, RiskClass.unknown, null]);
      expect([p.progress, p.attempts, p.requiresApproval], [0, 0, false]);

      final i = Issue.fromRecord(empty);
      expect([i.title, i.recommendation], ['', '']);
      expect([i.severity, i.status, i.change, i.council], [Severity.low, IssueStatus.unknown, IssueChange.none, null]);
      expect([i.readings, i.verified], [isEmpty, false]);

      final a = Approval.fromRecord(empty);
      expect([a.status, a.requiredRole, a.riskClass], [ApprovalStatus.unknown, RequiredRole.unknown, RiskClass.unknown]);
      expect([a.payload.to, a.payload.subject, a.basisCount], [isEmpty, '', 0]);

      final d = Deadline.fromRecord(empty);
      expect([d.due, d.dueDay, d.allDay, d.unconfirmed], [null, null, false, false]);
      expect([d.kind, d.status, d.origin], [DeadlineKind.unknown, DeadlineStatus.unknown, DeadlineOrigin.manual]);

      final t = Task.fromRecord(empty);
      expect([t.status, t.priority, t.origin, t.due], [TaskStatus.unknown, TaskPriority.normal, TaskOrigin.manual, null]);

      final msg = Message.fromRecord(empty);
      expect([msg.content, msg.citations, msg.actions, msg.attachments], ['', isEmpty, isEmpty, isEmpty]);
      expect([msg.role, msg.status, msg.costUsd], [MessageRole.unknown, MessageStatus.unknown, 0]);

      final w = WorkProduct.fromRecord(empty);
      expect([w.content, w.tabular, w.citationsTotal, w.fullyVerified], ['', null, 0, false]);

      final e = Evidence.fromRecord(empty);
      expect([e.quote, e.start, e.end, e.verified], ['', 0, 0, false]);
      expect([e.match, e.authorityType], [EvidenceMatch.unknown, AuthorityType.unknown]);

      final pr = Proposal.fromRecord(empty);
      expect([pr.payload, pr.evidence, pr.confidence], [isEmpty, isEmpty, 0]);

      final f = Firm.fromRecord(empty);
      expect([f.name, f.pushShowMatter, f.features.knowledgeGraph, f.features.voiceAgent], ['', false, true, false]);

      final u = OsUser.fromRecord(empty);
      expect([u.name, u.email, u.role, u.avatarInitials], ['', '', Role.unknown, '']);

      final b = Brief.fromRecord(empty);
      expect([b.forDay, b.items, b.text], [null, isEmpty, '']);
    });

    test('non_finite_numbers_in_text_read_as_zero', () {
      for (final junk in ['Infinity', '-Infinity', 'NaN', '1e400', double.infinity, double.nan]) {
        final f = Fields({'n': junk});
        expect(f.integer('n'), 0, reason: '$junk');
        expect(f.number('n'), 0, reason: '$junk');
        final s = Source.fromRecord(rec({'size': junk, 'pages': junk}));
        expect([s.size, s.pages], [0, 0], reason: '$junk');
        final step = PlanStep.fromRecord(rec({'progress': junk, 'seq': junk}));
        expect([step.progress, step.seq], [0, 0], reason: '$junk');
        expect(Matter.fromRecord(rec({'health': {'cost_usd': junk, 'open_issues': junk}})).health.costUsd, 0, reason: '$junk');
      }
      expect(const Fields({'n': '12'}).integer('n'), 12);
      expect(const Fields({'n': '1e3'}).integer('n'), 1000);
      expect(const Fields({'n': '2.5'}).number('n'), 2.5);
    });

    test('wrong_types_give_defaults_not_garbage', () {
      for (final junk in <Object?>['text', 12, true, <Object?>[], 'Infinity']) {
        final m = Matter.fromRecord(rec({'health': junk, 'deal': junk, 'team': junk, 'closure': junk, 'execution_policy': junk}));
        expect(m.health.openIssues, 0, reason: '$junk');
        expect(m.health.nextDeadline, isNull);
        expect(m.deal.buyer, '');
        expect(m.closure, isNull);
        expect(m.executionPolicy.rules, isEmpty);
        expect(m.status, MatterStatus.unknown);
        expect(Message.fromRecord(rec({'citations': junk, 'attachments': junk})).citations, isEmpty);
        expect(WorkProduct.fromRecord(rec({'data': junk})).tabular, isNull);
        expect(Source.fromRecord(rec({'status': junk})).status, SourceStatus.unknown);
      }
    });

    test('a_bare_string_relation_reads_as_a_list_and_numbers_read_from_strings', () {
      final s = Source.fromRecord(rec({'parties': 'Acme', 'size': '2048', 'pages': 3.0, 'file': 12}));
      expect(s.parties, ['Acme']);
      expect(s.size, 2048);
      expect(s.pages, 3);
      expect(s.file, '12');
    });

    test('record_reader_returns_empty_values', () {
      final f = const Fields({'n': null, 'o': {'a': 1}, 'l': [1, 2]});
      expect(f.str('n'), '');
      expect(f.integer('n'), 0);
      expect(f.number('n'), 0);
      expect(f.boolean('n'), isFalse);
      expect(f.strings('n'), isEmpty);
      expect(f.map('l'), isEmpty);
      expect(f.list('o'), isEmpty);
      expect(f.date('n'), isNull);
      expect(f.sub('l'), isNull);
      expect(f.sub('o')?.integer('a'), 1);
    });
  });

  group('dates', () {
    test('parses_the_pocketbase_space_form_and_the_iso_form', () {
      expect(parseStamp('2026-10-18 12:00:00.000Z'), DateTime.utc(2026, 10, 18, 12));
      expect(parseStamp('2026-10-18T12:00:00.000Z'), DateTime.utc(2026, 10, 18, 12));
      expect(parseStamp('2026-10-18T12:00:00Z'), DateTime.utc(2026, 10, 18, 12));
      expect(parseStamp('2026-10-18T17:30:00+05:30'), DateTime.utc(2026, 10, 18, 12));
      expect(parseStamp('2026-10-18')?.isUtc, isTrue);
      expect(parseStamp('2026-10-18 12:00:00')?.isUtc, isTrue, reason: 'a zone-less stamp is read as UTC');
      expect(parseStamp(''), isNull);
      expect(parseStamp(null), isNull);
      expect(parseStamp('soon'), isNull);
      expect(parseStamp(12), isNull);
    });

    test('all_day_deadline_keeps_its_date_whatever_the_zone', () {
      for (final due in ['2026-10-18 12:00:00.000Z', '2026-10-18 00:00:00.000Z', '2026-10-18 23:30:00.000Z']) {
        final d = Deadline.fromRecord(rec({'due': due, 'all_day': true}));
        expect(d.allDay, isTrue);
        expect(d.dueDay, const CalendarDay(2026, 10, 18), reason: due);
        expect(d.dueDay?.iso, '2026-10-18');
      }
    });

    test('timed_deadline_uses_the_phones_own_date', () {
      final d = Deadline.fromRecord(rec({'due': '2026-10-18 23:30:00.000Z', 'all_day': false}));
      final local = d.due!.toLocal();
      expect(d.dueDay, CalendarDay(local.year, local.month, local.day));
    });

    test('other_date_only_fields_are_calendar_days', () {
      // Stored at 12:00 UTC and shown as the UTC date; a late-evening UTC value stays on its date too.
      for (final v in ['2026-10-18 12:00:00.000Z', '2026-10-18 23:59:00.000Z', '2026-10-18 00:00:00.000Z']) {
        expect(Matter.fromRecord(rec({'target_date': v})).targetDay?.iso, '2026-10-18', reason: v);
        expect(HearingNote.fromRecord(rec({'held_on': v})).heldDay?.iso, '2026-10-18', reason: v);
        expect(Playbook.fromRecord(rec({'effective_date': v})).effectiveDay?.iso, '2026-10-18', reason: v);
        expect(FirmClient.fromRecord(rec({'ai_policy': {'effective_date': v}})).aiPolicy.effectiveDay?.iso, '2026-10-18', reason: v);
      }
      expect(Matter.fromRecord(rec({})).targetDay, isNull);
      expect(HearingNote.fromRecord(rec({})).heldDay, isNull);
      expect(Playbook.fromRecord(rec({})).effectiveDay, isNull);
      expect(FirmClient.fromRecord(rec({})).aiPolicy.effectiveDay, isNull);
    });

    test('client_policy_date_is_read_as_written', () {
      // The onboarding form writes a bare YYYY-MM-DD.
      final p = ClientAiPolicy.fromJson({'effective_date': '2026-10-18'});
      expect(p.effectiveDay, const CalendarDay(2026, 10, 18));
      expect(ClientAiPolicy.fromJson({'effective_date': '2026-10-18T22:00:00-08:00'}).effectiveDay?.iso, '2026-10-18');
      expect(ClientAiPolicy.fromJson({'effective_date': 'soon'}).effectiveDay, isNull);
      expect(ClientAiPolicy.fromJson({'effective_date': ''}).effectiveDay, isNull);
    });

    test('brief_for_date_is_a_calendar_day_not_an_instant', () {
      // The server writes the user's local date as text, e.g. "2026-10-18".
      expect(Brief.fromRecord(rec({'for_date': '2026-10-18'})).forDay, const CalendarDay(2026, 10, 18));
      expect(Brief.fromRecord(rec({'for_date': '2026-02-30'})).forDay, isNull);
      expect(Brief.fromRecord(rec({'for_date': '2026-13-01'})).forDay, isNull);
      expect(Brief.fromRecord(rec({'for_date': ''})).forDay, isNull);
      expect(Brief.fromRecord(rec({'for_date': 20261018})).forDay, isNull);
      expect(CalendarDay.tryParse('2026-10-181'), isNull);
    });

    test('next_deadline_is_all_day_when_flagged_or_stored_at_noon_utc', () {
      NextDeadline next(Map<String, dynamic> d) => MatterHealth.fromJson({'next_deadline': d}).nextDeadline!;

      // How the server writes it today: no flag, an all-day deadline sits at 12:00Z.
      final noon = next({'title': 'Signing', 'due': '2026-10-18 12:00:00.000Z'});
      expect(noon.allDay, isTrue);
      expect(noon.dueDay?.iso, '2026-10-18');
      expect(next({'title': 'X', 'due': '2026-10-18 12:00:00.000Z', 'all_day': false}).allDay, isFalse);
      expect(next({'title': 'X', 'due': '2026-10-18 23:30:00.000Z', 'all_day': true}).dueDay?.iso, '2026-10-18');
      // A timed deadline shows the phone's own date.
      final timed = next({'title': 'X', 'due': '2026-10-18 23:30:00.000Z'});
      expect(timed.allDay, isFalse);
      final local = timed.due!.toLocal();
      expect(timed.dueDay, CalendarDay(local.year, local.month, local.day));
    });

    test('task_is_due_on_a_day', () {
      final t = Task.fromRecord(rec({'due': '2026-10-18 12:00:00.000Z'}));
      expect(t.dueDay?.iso, '2026-10-18');
      expect(Task.fromRecord(rec({})).dueDay, isNull);
    });

    test('all_day_calendar_event_keeps_its_date', () {
      final e = CalendarEvent.fromRecord(rec({'start': '2026-10-18 12:00:00.000Z', 'all_day': true}));
      expect(e.startDay?.iso, '2026-10-18');
    });

    test('calendar_day_orders_and_builds_a_local_date', () {
      expect(const CalendarDay(2026, 10, 9).compareTo(const CalendarDay(2026, 10, 18)), lessThan(0));
      expect(const CalendarDay(2026, 10, 18).toLocal(), DateTime(2026, 10, 18));
      expect(const CalendarDay(2026, 1, 2).iso, '2026-01-02');
    });

    test('deadline_is_unconfirmed_until_a_lawyer_verifies_a_found_date', () {
      expect(Deadline.fromRecord(rec({})).unconfirmed, isFalse);
      expect(Deadline.fromRecord(rec({'origin': 'manual'})).unconfirmed, isFalse);
      expect(Deadline.fromRecord(rec({'origin': 'email'})).unconfirmed, isTrue);
      expect(Deadline.fromRecord(rec({'origin': 'email', 'verified_by': 'u1'})).unconfirmed, isFalse);
    });
  });

  group('records', () {
    test('firm_features_default_like_the_web', () {
      final none = Firm.fromRecord(rec({'name': 'Firm'})).features;
      expect(none.knowledgeGraph, isTrue, reason: 'on unless an admin turned it off');
      expect(none.voiceAgent, isFalse);
      expect(none.emailTriage, isFalse);
      expect(none.dailyBrief, isFalse);

      final set = Firm.fromRecord(
        rec({
          'region': 'US',
          'push_show_matter': true,
          'settings': {
            'model_policy': {'voice_agent': true, 'knowledge_graph': false, 'calendar': true, 'zero_data_retention': true},
          },
        }),
      );
      expect(set.region, Region.us);
      expect(set.pushShowMatter, isTrue);
      expect(set.features.voiceAgent, isTrue);
      expect(set.features.knowledgeGraph, isFalse);
      expect(set.features.calendar, isTrue);
      expect(set.features.zeroDataRetention, isTrue);
    });

    test('user_has_initials_even_when_none_are_stored', () {
      expect(OsUser.fromRecord(rec({'name': 'Priya Nair', 'role': 'partner'})).avatarInitials, 'PN');
      expect(OsUser.fromRecord(rec({'name': 'Priya', 'initials': 'PRN'})).avatarInitials, 'PRN');
      expect(OsUser.fromRecord(rec({'name': 'Madonna'})).avatarInitials, 'M');
      expect(OsUser.fromRecord(rec({})).avatarInitials, '');
      expect(OsUser.fromRecord(rec({'role': 'knowledge'})).role, Role.knowledge);
    });

    test('plan_step_reads_policy_and_progress', () {
      final s = PlanStep.fromRecord(
        rec({
          'key': 'review',
          'seq': 2,
          'risk_class': 3,
          'depends_on': ['intake'],
          'requires_approval': true,
          'status': 'waiting_approval',
          'progress': 40,
          'policy_decision': {'risk_class': 3, 'rule': 'approval', 'reason': 'Sends email', 'policy_ref': 'class_3'},
        }),
      );
      expect(s.riskClass, RiskClass.externalCommunication);
      expect(s.riskClass.label, 'External communication / delivery');
      expect(s.dependsOn, ['intake']);
      expect(s.status, StepStatus.waitingApproval);
      expect(s.progress, 40);
      expect(s.policyDecision?.rule, ExecutionRule.approval);
      expect(s.policyDecision?.reason, 'Sends email');
    });

    test('issue_reads_readings_and_council', () {
      final i = Issue.fromRecord(
        rec({
          'title': 'Uncapped indemnity',
          'severity': 'high',
          'status': 'needs_judgment',
          'consent_required': 'n_a',
          'change': 'new',
          'readings': [
            {'label': 'A', 'reading': 'Narrow', 'consequence': 'Low risk'},
            'junk',
          ],
          'council': {'verdict': 'disputed', 'note': 'Two models disagree'},
        }),
      );
      expect(i.status, IssueStatus.needsJudgment);
      expect(i.status.isActive, isTrue);
      expect(i.consentRequired, ConsentRequired.notApplicable);
      expect(i.change, IssueChange.added);
      expect(i.readings, hasLength(1));
      expect(i.readings.single.consequence, 'Low risk');
      expect(i.council?.verdict, CouncilVerdict.disputed);
      expect(Issue.fromRecord(rec({})).change, IssueChange.none);
      expect(Issue.fromRecord(rec({})).council, isNull);
    });

    test('evidence_reads_authority_and_match', () {
      final e = Evidence.fromRecord(
        rec({'match': 'fuzzy', 'authority_type': 'primary_authority', 'quote': 'shall not exceed', 'start': 10, 'end': 26}),
      );
      expect(e.match, EvidenceMatch.fuzzy);
      expect(e.authorityType, AuthorityType.primaryAuthority);
      expect(e.authorityType.label, 'Primary authority');
      expect(Evidence.fromRecord(rec({'authority_type': 'client_document'})).authorityType.label, 'Matter evidence');
    });

    test('approval_reads_the_email_it_would_send', () {
      final a = Approval.fromRecord(
        rec({
          'status': 'pending',
          'risk_class': 3,
          'required_role': 'partner',
          'payload': {'to': ['a@x.com'], 'subject': 'Draft', 'body': 'Hello', 'extra': 1},
          'basis_count': 4,
          'unresolved_count': 1,
        }),
      );
      expect(a.status.isPending, isTrue);
      expect(a.requiredRole, RequiredRole.partner);
      expect(a.payload.to, ['a@x.com']);
      expect(a.payload.cc, isEmpty);
      expect(a.payload.subject, 'Draft');
      expect(a.payload.raw['extra'], 1);
      expect(a.unresolvedCount, 1);
    });

    test('work_product_reads_a_tabular_grid', () {
      final w = WorkProduct.fromRecord(
        rec({
          'kind': 'tabular_review',
          'status': 'approved',
          'citations_total': 4,
          'citations_verified': 4,
          'data': {
            'fast_screen': true,
            'columns': [
              {'key': 'term', 'question': 'What is the term?', 'type': 'text'},
              {'key': 'assign', 'question': 'Assignable?', 'type': 'yes_no'},
            ],
            'rows': [
              {
                'source': 's1',
                'document': 'Lease A',
                'cells': {
                  'term': {'answer': '5 years', 'evidence': 'e1', 'verified': true, 'locator': 's.2'},
                  'assign': {'answer': 'No', 'p': 0.12, 'screen': true},
                },
              },
              {'source': 's2', 'document': 'Lease B', 'error': 'unreadable', 'cells': {}},
            ],
          },
        }),
      );
      expect(w.kind, WorkProductKind.tabularReview);
      expect(w.kind.label, 'Tabular review');
      expect(w.fullyVerified, isTrue);
      final t = w.tabular!;
      expect(t.fastScreen, isTrue);
      expect(t.columns.map((c) => c.type), [ColumnType.text, ColumnType.yesNo]);
      expect(t.rows, hasLength(2));
      expect(t.rows[0].cells['term']?.evidence, 'e1');
      expect(t.rows[0].cells['term']?.verified, isTrue);
      expect(t.rows[0].cells['assign']?.answer, 'No');
      expect(t.rows[0].cells['assign']?.probabilityYes, 0.12);
      expect(t.rows[0].cells['assign']?.screen, isTrue);
      expect(t.rows[0].cells['term']?.probabilityYes, isNull);
      expect(t.rows[0].cells['term']?.screen, isFalse);
      expect(t.rows[1].error, 'unreadable');
    });

    test('work_product_without_rows_has_no_grid', () {
      expect(WorkProduct.fromRecord(rec({'data': {'rows': []}})).tabular, isNull);
      expect(WorkProduct.fromRecord(rec({'data': null})).tabular, isNull);
      expect(WorkProduct.fromRecord(rec({'citations_total': 0})).fullyVerified, isFalse);
    });

    test('work_product_knows_the_matter_brief', () {
      final brief = WorkProduct.fromRecord(rec({'kind': 'other', 'data': {'brief': true, 'documents': 12}}));
      expect(brief.isBrief, isTrue);
      expect(brief.briefDocuments, 12);
      for (final data in <Object?>[null, <String, dynamic>{}, {'brief': 'yes'}, 'junk']) {
        expect(WorkProduct.fromRecord(rec({'data': data})).isBrief, isFalse, reason: '$data');
      }
    });

    test('issue_reads_the_council_split_panel_and_support_check', () {
      final split = Issue.fromRecord(
        rec({
          'council': {
            'verdict': 'confirmed',
            'agree': false,
            'model': 'm',
            'panel': [
              {'model': 'a', 'verdict': 'confirmed', 'consent_required': 'yes', 'note': 'x'},
              'junk',
              {'model': 'b', 'verdict': 'disputed', 'consent_required': 'no'},
            ],
          },
          'checks': {
            'jev': {
              'model': 'jev',
              'supports': {
                'choice': 'no',
                'probabilities': {'yes': 0.25},
              },
              'consent': {'choice': 'yes'},
              'escalate': true,
              'reason': 'r',
            },
          },
        }),
      );
      expect(split.council!.split, isTrue);
      expect(split.council!.panel.map((p) => p.model), ['a', 'b']);
      expect(split.council!.panel.last.consentRequired, 'no');
      expect(split.supportCheck!.supports, 'no');
      expect(split.supportCheck!.supportsYes, 0.25);
      expect(split.supportCheck!.consent, 'yes');
      expect(split.supportCheck!.escalate, isTrue);

      // Older records carry neither: not a split, no check.
      final old = Issue.fromRecord(rec({'council': {'verdict': 'confirmed'}, 'checks': null}));
      expect(old.council!.agree, isNull);
      expect(old.council!.split, isFalse);
      expect(old.supportCheck, isNull);
      expect(Issue.fromRecord(rec({'checks': {'jev': 'junk'}})).supportCheck, isNull);
      expect(Issue.fromRecord(rec({'checks': {'jev': {'escalate': false}}})).supportCheck!.supportsYes, isNull);
    });

    test('message_reads_attachments_and_in_flight_state', () {
      final m = Message.fromRecord(
        rec({
          'role': 'user',
          'status': 'running',
          'attachments': [
            {'source': 's1', 'name': 'lease.pdf', 'size': 1024, 'mime': 'application/pdf'},
          ],
          'actions': [
            {'label': 'Open', 'href': '/matters/m1'},
          ],
        }),
      );
      expect(m.role, MessageRole.user);
      expect(m.status.isInFlight, isTrue);
      expect(m.attachments.single.name, 'lease.pdf');
      expect(m.actions.single.href, '/matters/m1');
    });

    test('proposal_reads_evidence_and_payload', () {
      final p = Proposal.fromRecord(
        rec({
          'source_kind': 'hearing_note',
          'change': 'add_deadline',
          'status': 'pending',
          'confidence': 0.82,
          'payload': {'title': 'Reply due', 'all_day': true},
          'evidence': [
            {'quote': 'reply within 14 days', 'locator': 'p. 2'},
          ],
        }),
      );
      expect(p.sourceKind, ProposalSource.hearingNote);
      expect(p.change, ProposalChange.addDeadline);
      expect(p.confidence, 0.82);
      expect(p.payload['all_day'], true);
      expect(p.evidence.single.quote, 'reply within 14 days');
    });

    test('inbox_item_reads_the_triage', () {
      final i = InboxItem.fromRecord(
        rec({
          'from_name': '',
          'from_email': 'a@x.com',
          'category': 'court_or_registry',
          'queue': 'matters',
          'status': 'new',
          'urgency': 3,
          'to': ['me@firm.com'],
          'attachments': [
            {'id': 'a1', 'name': 'order.pdf', 'size': 10, 'mime': 'application/pdf', 'risky': 'macro'},
          ],
          'candidates': [
            {'matter': 'm1', 'score': 0.9, 'reasons': ['case number']},
          ],
          'read': {'summary': ['Hearing moved'], 'deadlines': [{'title': 'File reply', 'due_text': 'in 2 weeks'}]},
        }),
      );
      expect(i.sender, 'a@x.com');
      expect(i.category, InboxCategory.courtOrRegistry);
      expect(i.queue, InboxQueue.matters);
      expect(i.status, InboxStatus.fresh);
      expect(i.attachments.single.risky, 'macro');
      expect(i.candidates.single.reasons, ['case number']);
      expect(i.read?.summary, ['Hearing moved']);
      expect(i.read?.deadlines.single.dueText, 'in 2 weeks');
    });

    test('browser_task_reads_steps_and_what_it_waits_for', () {
      final b = BrowserTask.fromRecord(
        rec({
          'status': 'waiting',
          'steps': [
            {'at': '2026-10-18T10:00:00.000Z', 'kind': 'action', 'text': 'Opened the registry'},
          ],
          'ask': {'kind': 'captcha', 'message': 'Please solve the check', 'at': '2026-10-18T10:01:00.000Z'},
        }),
      );
      expect(b.status, BrowserTaskStatus.waiting);
      expect(b.status.label, 'Needs you');
      expect(b.status.isLive, isTrue);
      expect(b.steps.single.kind, BrowserStepKind.action);
      expect(b.ask?.kind, BrowserAskKind.captcha);
      expect(BrowserTask.fromRecord(rec({})).ask, isNull);
    });

    test('matter_graph_reads_nodes_edges_and_stats', () {
      final g = MatterGraph.fromRecord(
        rec({
          'status': 'ready',
          'progress': 100,
          'stats': {'documents': 3, 'entities': 9, 'verified_pct': 88.5, 'by_type': {'person': 4, 'law': 1}},
          'graph': {
            'headline': 'Two parties, one dispute',
            'nodes': [
              {'id': 'n1', 'type': 'person', 'label': 'Acme', 'degree': 3},
              {'id': 'n2', 'type': 'spaceship', 'label': 'Odd'},
            ],
            'edges': [
              {'id': 'e1', 'source': 'n1', 'target': 'n2', 'kind': 'owes', 'weight': 2},
            ],
            'insights': [
              {'id': 'i1', 'kind': 'gap', 'title': 'Missing schedule', 'nodes': ['n1']},
            ],
          },
        }),
      );
      expect(g.status, GraphBuildStatus.ready);
      expect(g.stats.byType[GraphNodeType.person], 4);
      expect(g.stats.verifiedPct, 88.5);
      expect(g.graph?.headline, 'Two parties, one dispute');
      expect(g.graph?.nodes.map((n) => n.type), [GraphNodeType.person, GraphNodeType.unknown]);
      expect(g.graph?.edges.single.target, 'n2');
      expect(g.graph?.insights.single.kind, InsightKind.gap);
      expect(MatterGraph.fromRecord(rec({'status': 'idle'})).graph, isNull);
    });

    test('device_prefs_are_on_unless_switched_off', () {
      final d = Device.fromRecord(
        rec({
          'platform': 'ios',
          'prefs': {'deadline': false, 'muted_matters': ['m1']},
        }),
      );
      expect(d.platform, DevicePlatform.ios);
      expect(d.pushEnabled, isTrue);
      expect(d.prefs.deadline, isFalse);
      expect(d.prefs.approval, isTrue);
      expect(d.prefs.mutedMatters, ['m1']);
      expect(Device.fromRecord(rec({'push_enabled': false})).pushEnabled, isFalse);
      expect(Device.fromRecord(rec({'prefs': null})).prefs.lisaReply, isTrue);
    });

    test('schedule_reads_days_and_channels', () {
      final s = Schedule.fromRecord(
        rec({'kind': 'brief_morning', 'enabled': true, 'at': '08:30', 'weekdays': [1, 2, 3], 'channels': ['app', 'carrier_pigeon']}),
      );
      expect(s.kind, ScheduleKind.briefMorning);
      expect(s.channels, [ScheduleChannel.app]);
      expect(s.runsOn(2), isTrue);
      expect(s.runsOn(0), isFalse);
      expect(Schedule.fromRecord(rec({})).runsOn(0), isTrue, reason: 'no days means every day');
    });

    test('remaining_records_read_their_fields', () {
      expect(Playbook.fromRecord(rec({'positions': [{'topic': 'Cap', 'severity': 'high'}]})).positions.single.severity, Severity.high);
      expect(Clause.fromRecord(rec({'position': 'balanced', 'tags': ['a'], 'approved': true})).position, ClausePosition.balanced);
      expect(LibraryDocument.fromRecord(rec({'kind': 'precedent'})).kind, LibraryDocumentKind.precedent);
      expect(Memory.fromRecord(rec({'kind': 'knowledge_card', 'card': {'court': 'High Court', 'redactions': ['names']}})).card?.court, 'High Court');
      expect(HearingNote.fromRecord(rec({'status': 'extracted', 'extracted': {'outcome': 'Adjourned', 'proposals': 2}})).extracted?.proposals, 2);
      expect(DataExport.fromRecord(rec({'status': 'ready', 'counts': {'sources': 5, 'x': 'bad'}})).counts, {'sources': 5});
      expect(ComplianceControl.fromRecord(rec({'priority': 'Critical', 'status': 'Not Started', 'check': {'automated': true, 'passed': false}})).check?.passed, isFalse);
      expect(EvaluationRun.fromRecord(rec({'metrics': {'f1': 0.9}})).metrics['f1'], 0.9);
      expect(FirmIntake.fromRecord(rec({'field_id': 'f1', 'seq': 3})).seq, 3);
      expect(Lead.fromRecord(rec({'status': 'info_requested'})).status, LeadStatus.infoRequested);
      expect(Brief.fromRecord(rec({'kind': 'morning', 'items': [{'kind': 'deadline', 'title': 'X', 'when': '2026-10-18 12:00:00.000Z', 'allDay': true}]})).items.single.day?.iso, '2026-10-18');
      expect(Connector.fromRecord(rec({'vendor': 'google', 'features': ['mail', 'calendar', 'nope']})).features, [ConnectorFeature.mail, ConnectorFeature.calendar]);
      expect(FirmClient.fromRecord(rec({'name': 'Acme'})).aiPolicy.aiPermitted, AiPermission.unknown);
      expect(AuditEvent.fromRecord(rec({'actor_type': 'lisa', 'type': 'tabular.started'})).actorType, ActorType.lisa);
      expect(SourceText.fromRecord(rec({'text': 'Hello world', 'segments': [{'id': 's1', 'start': 6, 'end': 99}]})).textOf(const Segment(start: 6, end: 99)), 'world');
    });
  });
}
