import 'package:councilgpt_os/features/approvals/approvals_data.dart';
import 'package:councilgpt_os/features/approvals/pending_approvals.dart';
import 'package:councilgpt_os/features/matter_tabs/matter_tab_data.dart';
import 'package:councilgpt_os/features/matters/matter_controller.dart';
import 'package:councilgpt_os/features/today/today_data.dart';
import 'package:flutter_test/flutter_test.dart';

/// Lists whose length is shown, counted or looked up in read every page: a big
/// matter or a big firm is never cut short at the first page.
void main() {
  test('a matter: issues, documents, titles and evidence read every page', () {
    for (final q in [matterIssuesQuery('m1'), matterSourcesQuery('m1'), matterSourceTitlesQuery('m1'), matterIssueEvidenceQuery('m1')]) {
      expect(q.all, isTrue, reason: q.collection);
    }
  });

  test('the matters list, the approvals queue and its badge read every page', () {
    expect(mattersListQuery.all, isTrue);
    expect(queuePendingQuery.all, isTrue);
    expect(pendingApprovalsQuery.all, isTrue);
    expect(approvalsPeopleQuery.all, isTrue);
  });

  test("Today's counted lists read every page", () {
    final w = TodayWindow.at(DateTime.utc(2026, 10, 18, 12));
    for (final q in [
      todayJudgmentsQuery,
      todayApprovalsQuery,
      todayPlansQuery,
      todayStepsQuery,
      todayDeadlinesQuery(w),
      todayTasksQuery('u1'),
      todayCalendarQuery(w),
      todayPeopleQuery,
    ]) {
      expect(q.all, isTrue, reason: q.collection);
    }
  });
}
