import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../core/terms.dart';
import '../../data/models.dart';
import '../../ui/toast.dart';
import 'draft.dart';
import 'form_bits.dart';
import 'intake_fields.dart';
import 'new_matter_controller.dart';
import 'new_matter_lists.dart';

/// Page 1: who the work is for, and how everything on it is classified.
class IdentityStep extends ConsumerWidget {
  const IdentityStep({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(newMatterProvider);
    final dv = ref.watch(newMatterDirectoryProvider);
    final lists = ref.watch(newMatterListsProvider);
    final c = ref.read(newMatterProvider.notifier);
    final marks = liveMarks(s, dv.dir);
    final d = s.draft;
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final playbookIds = ['', for (final p in dv.dir.playbooks) p.id];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        StepHeading(title: '${terms.Matter} identity', lede: 'Who the work is for, and how everything on it is classified.'),
        if (d.caseNumbers.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 18),
            child: FormNote(
              key: const Key('new-matter-case'),
              icon: Icons.gavel_rounded,
              text: 'From the cause list: ${d.caseNumbers.join(', ')}'
                  '${switch (d.courtCode) { 'TSHC' => ', Telangana High Court', 'APHC' => ', AP High Court', _ => '' }}. '
                  'It is added to the ${terms.matter} when it opens, with today\'s listings.',
            ),
          ),
        if (dv.error != null)
          const Padding(
            padding: EdgeInsets.only(bottom: 18),
            child: FormNote(
              icon: Icons.cloud_off_outlined,
              text: 'The firm’s clients and people could not load. They fill in here once the connection is back.',
            ),
          ),
        FieldBlock(
          label: 'Client',
          required: true,
          error: s.errors['client'],
          mark: marks[IntakeField.clientName],
          hint: d.clientMode == ClientMode.newClient ? 'A new client record is created when the ${terms.matter} opens.' : null,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ChoiceSegments<ClientMode>(
                options: ClientMode.values,
                value: d.clientMode,
                labelOf: (m) => m == ClientMode.existing ? 'Existing client' : 'New client',
                onChanged: (m) => c.edit((x) => x.copyWith(clientMode: m)),
              ),
              const SizedBox(height: 8),
              if (d.clientMode == ClientMode.existing)
                ChoiceField<FirmClient>(
                  key: const Key('new-matter-client'),
                  title: 'Choose a client',
                  options: dv.dir.clients,
                  labelOf: (x) => x.name,
                  subtitleOf: (x) => x.industry,
                  value: dv.dir.client(d.clientId),
                  loading: dv.clientsLoading,
                  invalid: s.errors.containsKey('client'),
                  placeholder: dv.dir.clients.isEmpty && !dv.clientsLoading ? 'No clients yet. Add a new one.' : 'Choose a client',
                  enabled: dv.dir.clients.isNotEmpty,
                  onChanged: (client) {
                    c.edit((x) => x.withClient(client));
                    if (clientPolicyPatch(client.aiPolicy) != null) AppToast.show(context, 'Loaded ${client.name}’s data handling on file');
                  },
                )
              else
                SyncedTextField(
                  key: const Key('new-matter-client-name'),
                  value: d.clientName,
                  hint: 'Client legal name',
                  invalid: s.errors.containsKey('client'),
                  capitalization: TextCapitalization.words,
                  onChanged: (v) => c.edit((x) => x.copyWith(clientName: v)),
                ),
            ],
          ),
        ),
        FieldBlock(
          label: '${terms.Matter} name',
          required: true,
          error: s.errors['name'],
          mark: marks[IntakeField.matterName],
          child: SyncedTextField(
            key: const Key('new-matter-name'),
            value: d.name,
            large: true,
            hint: 'Project Aurora: acquisition of Halden Systems',
            invalid: s.errors.containsKey('name'),
            onChanged: (v) => c.edit((x) => x.copyWith(name: v)),
          ),
        ),
        FieldBlock(
          label: terms.firmNumber,
          required: true,
          error: s.errors['number'],
          mark: marks[IntakeField.matterNumber],
          child: SyncedTextField(
            key: const Key('new-matter-number'),
            value: d.number,
            mono: true,
            hint: '26-0419',
            capitalization: TextCapitalization.none,
            invalid: s.errors.containsKey('number'),
            onChanged: (v) => c.edit((x) => x.copyWith(number: v)),
          ),
        ),
        FieldBlock(
          label: 'Practice',
          mark: marks[IntakeField.practice],
          child: ChoiceField<String>(
            title: 'Practice',
            options: lists.practices,
            labelOf: (p) => p,
            value: d.practice,
            onChanged: (p) => c.edit((x) => x.copyWith(practice: p)),
          ),
        ),
        FieldBlock(
          label: '${terms.Matter} type',
          mark: marks[IntakeField.matterType],
          child: ChoiceField<String>(
            title: '${terms.Matter} type',
            options: lists.matterTypes,
            labelOf: (p) => p,
            value: d.matterType,
            onChanged: (p) => c.edit((x) => x.copyWith(matterType: p)),
          ),
        ),
        FieldBlock(
          label: 'Jurisdictions',
          required: true,
          error: s.errors['jurisdictions'],
          hint: 'Governing law first.',
          mark: marks[IntakeField.jurisdictions],
          child: JurisdictionsField(
            value: d.jurisdictions,
            suggestions: lists.jurisdictions,
            invalid: s.errors.containsKey('jurisdictions'),
            onChanged: (v) => c.edit((x) => x.copyWith(jurisdictions: v)),
          ),
        ),
        FieldBlock(
          label: 'Data region',
          hint: lists.regionHint,
          child: Semantics(
            label: 'Data region: ${lists.name}',
            excludeSemantics: true,
            child: Container(
              constraints: const BoxConstraints(minHeight: kMinTouchTarget),
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: status.muted.withValues(alpha: 0.5),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: status.border),
              ),
              child: Row(
                children: [
                  Icon(Icons.public_rounded, size: 18, color: status.mutedFg),
                  const SizedBox(width: 8),
                  Text(lists.name, style: text.body),
                ],
              ),
            ),
          ),
        ),
        FieldBlock(
          label: 'Classification',
          hint: 'Applied to every work product and export.',
          mark: marks[IntakeField.classification],
          child: ChoiceSegments<Classification>(
            options: classificationChoices,
            value: d.classification,
            labelOf: classificationShort,
            onChanged: (v) => c.edit((x) => x.copyWith(classification: v)),
          ),
        ),
        if (dv.dir.playbooks.isNotEmpty)
          FieldBlock(
            label: 'Playbook',
            hint: 'Lisa reviews against these positions and flags deviations.',
            mark: marks[IntakeField.playbook],
            child: ChoiceField<String>(
              title: 'Playbook',
              options: playbookIds,
              labelOf: (id) => id.isEmpty ? 'No playbook (review against market norms)' : (dv.dir.playbookById(id)?.name ?? ''),
              value: d.playbook,
              onChanged: (id) => c.edit((x) => x.copyWith(playbook: id)),
            ),
          ),
      ],
    );
  }
}

/// Jurisdictions as removable chips, a field to add one, and the usual ones to tap.
class JurisdictionsField extends StatefulWidget {
  const JurisdictionsField({super.key, required this.value, required this.onChanged, required this.suggestions, this.invalid = false});

  final List<String> value;
  final ValueChanged<List<String>> onChanged;
  final List<String> suggestions;
  final bool invalid;

  @override
  State<JurisdictionsField> createState() => _JurisdictionsFieldState();
}

class _JurisdictionsFieldState extends State<JurisdictionsField> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  bool _has(String j) => widget.value.any((v) => v.toLowerCase() == j.toLowerCase());

  void _add(String raw) {
    final j = raw.trim().replaceAll(RegExp(r',$'), '');
    _controller.clear();
    if (j.isEmpty || _has(j)) return;
    widget.onChanged([...widget.value, j]);
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final left = [
      for (final s in widget.suggestions)
        if (!_has(s)) s,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.value.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final j in widget.value)
                  InputChip(
                    label: Text(j, style: text.meta.copyWith(fontSize: 13.5, color: Theme.of(context).colorScheme.onSurface)),
                    deleteButtonTooltipMessage: 'Remove $j',
                    onDeleted: () => widget.onChanged([
                      for (final v in widget.value)
                        if (v != j) v,
                    ]),
                  ),
              ],
            ),
          ),
        TextField(
          key: const Key('new-matter-jurisdiction'),
          controller: _controller,
          textCapitalization: TextCapitalization.words,
          textInputAction: TextInputAction.done,
          onSubmitted: _add,
          onChanged: (v) {
            if (v.endsWith(',')) _add(v);
          },
          style: text.body,
          decoration: fieldDecoration(
            context,
            hint: widget.value.isEmpty ? '${widget.suggestions.take(2).join(', ')}…' : 'Add another',
            invalid: widget.invalid,
            suffix: IconButton(tooltip: 'Add jurisdiction', icon: const Icon(Icons.add_rounded), onPressed: () => _add(_controller.text)),
          ),
        ),
        if (left.isNotEmpty) ...[
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final s in left.take(8))
                ActionChip(
                  label: Text(s, style: text.meta.copyWith(fontSize: 13)),
                  avatar: const Icon(Icons.add_rounded, size: 14),
                  onPressed: () => _add(s),
                ),
            ],
          ),
        ],
      ],
    );
  }
}
