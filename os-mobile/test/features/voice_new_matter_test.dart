import 'package:councilgpt_os/core/me.dart';
import 'package:councilgpt_os/core/pb/live.dart';
import 'package:councilgpt_os/data/models.dart';
import 'package:councilgpt_os/features/new_matter/draft.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_controller.dart';
import 'package:councilgpt_os/features/new_matter/new_matter_lists.dart';
import 'package:councilgpt_os/features/voice/voice_new_matter.dart';
import 'package:councilgpt_os/features/voice/voice_tools.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pocketbase/pocketbase.dart';

import 'voice_fakes.dart' show until;

Map<String, dynamic> _user(String id, String name, String role) => {'id': id, 'collectionName': 'users', 'name': name, 'role': role, 'title': role};

/// The voice form as the voice controller makes it, on a container's ref.
final _voiceForm = Provider<NewMatterVoiceForm>((ref) => NewMatterVoiceForm(ref, onOpened: (_, _) {}, notify: (_) {}));

void main() {
  ProviderContainer rig() {
    final c = ProviderContainer(
      overrides: [
        meProvider.overrideWithValue(const OsUser(id: 'u1', name: 'Jordan Smith', role: Role.partner, firm: 'f1')),
        newMatterListsProvider.overrideWithValue(CountryLists.us),
        liveListProvider.overrideWith(
          (ref, q) => Stream.value([
            if (q.collection == 'users') ...[
              for (final u in [_user('u1', 'Jordan Smith', 'partner'), _user('u2', 'Priya Rao', 'associate')]) RecordModel.fromJson(u),
            ],
          ]),
        ),
      ],
    );
    addTearDown(c.dispose);
    // The new-matter screen keeps the form alive while it is open.
    c.listen(newMatterProvider, (_, _) {});
    c.listen(newMatterDirectoryProvider, (_, _) {});
    return c;
  }

  test('voice fills the real new-matter form and hears what it did, as the web wizard replies', () async {
    final c = rig();
    await until(() => c.read(newMatterDirectoryProvider).dir.users.isNotEmpty);
    final form = c.read(_voiceForm);

    final said = form.fill([(field: 'matter_name', value: 'Project Aurora'), (field: 'matter_number', value: '26-0420'), (field: 'region', value: 'IN')]);
    expect(said, startsWith('Filled Matter name = Project Aurora; Matter number = 26-0420.'));
    expect(said, contains('Could not use: Data region "IN"'));
    expect(said, contains('required item(s) remain'));
    expect(c.read(newMatterProvider).draft.name, 'Project Aurora');

    // Moving on with a gap says what is missing and stays put.
    expect(form.step('next'), startsWith('Cannot continue yet:'));
    expect(c.read(newMatterProvider).step, NewMatterStep.identity);
    expect(form.step('status'), startsWith('On step 1 of 6 (Matter identity). Still required:'));
    expect(form.snapshot(), startsWith('New matter form, Matter identity (step 1 of 6). '));
    expect(form.snapshot(), contains('matter name Project Aurora; number 26-0420'));

    // Opening with gaps never reaches the server.
    await expectLater(form.submit(), throwsA(isA<VoiceToolFailure>()));
  });

  test('the form is "open" only while the new-matter screen keeps it', () {
    final c = ProviderContainer(overrides: [meProvider.overrideWithValue(null)]);
    addTearDown(c.dispose);
    final open = Provider<bool>((ref) => NewMatterVoiceForm.isOpen(ref));
    expect(c.read(open), isFalse);
  });
}
