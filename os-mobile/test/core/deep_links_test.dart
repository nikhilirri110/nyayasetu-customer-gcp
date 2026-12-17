import 'package:councilgpt_os/core/links/deep_links.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('link_resolver_maps_m_paths', () {
    String? at(String raw) => DeepLinks.resolve(raw)?.toString();

    // What the server puts in a notice's `link` (engine/src/workflow/push.ts).
    expect(at('/m/approvals/a1'), '/approvals/a1');
    expect(at('/m/matters/m1?tab=lisa'), '/matters/m1?tab=lisa');
    expect(at('/m/matters/m1?tab=plan'), '/matters/m1?tab=plan');
    expect(at('/m/matters/m1?tab=court'), '/matters/m1?tab=court');
    expect(at('/m/inbox'), '/inbox');
    expect(at('/m/browser/t1'), '/browser/t1');
    expect(at('/m/today'), '/today');
    expect(at('/m'), '/today');
    expect(at('/m/'), '/today');

    // Universal and app links on both regional sites, and the app's own scheme.
    expect(at('https://app.us.councilgpt.com/m/approvals/a1'), '/approvals/a1');
    expect(at('https://app.in.councilgpt.com/m/matters/m1?tab=lisa'), '/matters/m1?tab=lisa');
    expect(at('councilgptos://approvals/a1'), '/approvals/a1');
    expect(at('councilgptos:///matters/m1?tab=court'), '/matters/m1?tab=court');
    expect(at('councilgptos://drive-done'), '/drive-done');
    // An invitation keeps the site it came from, for the sign-in controller.
    expect(at('https://app.in.councilgpt.com/m/invite/abcdefghijklmnopqrstuvwx'), '/invite/abcdefghijklmnopqrstuvwx?at=app.in.councilgpt.com');

    // Not a place in the app.
    expect(at(''), isNull);
    expect(at('/approvals/a1'), isNull, reason: 'a notice link is always behind /m');
    expect(at('https://app.us.councilgpt.com/matters/m1'), isNull, reason: 'the web page, not the app');
    expect(at('/m/nowhere'), isNull);
    expect(at('/m/matters/m1/secret'), isNull);
    expect(at('/m/drive-picker'), isNull, reason: 'a web page the app shows itself');
    expect(at('javascript:alert(1)'), isNull);
    expect(at('mailto:someone@example.com'), isNull);
    expect(at('http://[::1'), isNull);
  });

  test('a notice opens its link, else the record it names, else Today', () {
    expect(DeepLinks.forNotice({'kind': 'approval', 'record': 'a1', 'link': '/m/approvals/a1'}), '/approvals/a1');
    expect(DeepLinks.forNotice({'kind': 'lisa_reply', 'record': 'msg1', 'matter': 'm1', 'link': '/m/matters/m1?tab=lisa'}), '/matters/m1?tab=lisa');
    // No link, or one the app does not know: built from the kind and ids.
    expect(DeepLinks.forNotice({'kind': 'approval', 'record': 'a2'}), '/approvals/a2');
    expect(DeepLinks.forNotice({'kind': 'lisa_reply', 'record': 'x', 'matter': 'm2', 'link': '/m/nowhere'}), '/matters/m2?tab=lisa');
    expect(DeepLinks.forNotice({'kind': 'plan_step', 'record': 's1', 'matter': 'm3'}), '/matters/m3?tab=plan');
    expect(DeepLinks.forNotice({'kind': 'deadline', 'record': 'd1', 'matter': 'm4'}), '/matters/m4?tab=court');
    expect(DeepLinks.forNotice({'kind': 'lead', 'record': 'l1'}), '/inbox');
    expect(DeepLinks.forNotice({'kind': 'browser', 'record': 't1'}), '/browser/t1');
    // Nothing usable.
    expect(DeepLinks.forNotice({}), '/today');
    expect(DeepLinks.forNotice({'kind': 'approval', 'record': '../../x'}), '/today');
    expect(DeepLinks.forNotice({'kind': 'lisa_reply', 'link': 'https://evil.example.com/m/approvals/a1'}), '/approvals/a1',
        reason: 'only the path of an /m link is used; it never leaves the app');
  });

  test('every app path a link may name is recognised', () {
    for (final p in ['/today', '/matters', '/matters/new', '/matters/x', '/approvals/x', '/inbox/x', '/calendar', '/work/x', '/library', '/browser/x', '/admin', '/settings', '/voice', '/drive-done', '/invite/x']) {
      expect(isAppPath(p), isTrue, reason: p);
    }
    for (final p in ['/', '/sign-in', '/platform', '/matters/x/y', '/calendar/x', '/m/today']) {
      expect(isAppPath(p), isFalse, reason: p);
    }
  });
}
