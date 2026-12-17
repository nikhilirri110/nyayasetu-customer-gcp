import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../app/theme/theme.dart';
import '../../app/theme/tokens.dart';
import '../../app/theme/typography.dart';
import '../../ui/motion.dart';

/// Height of the full-width buttons on the sign-in screens.
const double kAuthButtonHeight = 50;

/// Widest the sign-in column gets (tablets, landscape).
const double kAuthMaxWidth = 440;

/// The page every sign-in screen sits in: brand (or a back arrow) on top, the
/// content a little above centre, a quiet footer at the bottom. Scrolls when
/// the keyboard is up, and drags down to put the keyboard away.
class AuthFrame extends StatelessWidget {
  const AuthFrame({super.key, required this.children, this.onBack, this.footer});

  final List<Widget> children;

  /// Shows a back arrow in place of the brand mark.
  final VoidCallback? onBack;
  final Widget? footer;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        // No Spacer or intrinsic sizes: the column is at least as tall as the
        // window (so the footer sits at the bottom) and simply grows and
        // scrolls when the keyboard or a large text size leaves less room.
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            child: Align(
              alignment: Alignment.topCenter,
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: box.maxHeight, maxWidth: kAuthMaxWidth),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SizedBox(
                        height: 64,
                        child: onBack == null
                            ? const Align(alignment: Alignment.centerLeft, child: BrandRow())
                            : Align(
                                alignment: Alignment.centerLeft,
                                child: Transform.translate(
                                  offset: const Offset(-12, 0),
                                  child: IconButton(
                                    tooltip: 'Back',
                                    onPressed: onBack,
                                    icon: const Icon(Icons.arrow_back_rounded),
                                  ),
                                ),
                              ),
                      ),
                      // Sits a little above the middle of the space that is left.
                      Padding(
                        padding: const EdgeInsets.only(top: 24, bottom: 64),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
                      ),
                      Padding(
                        padding: const EdgeInsets.only(bottom: 20),
                        child: footer ?? const SizedBox.shrink(),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The CouncilGPT monogram and name.
class BrandRow extends StatelessWidget {
  const BrandRow({super.key});

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final text = AppText.of(context);
    return Semantics(
      label: 'CouncilGPT',
      header: true,
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          SvgPicture.asset(
            dark ? 'assets/brand/councilgpt-white.svg' : 'assets/brand/councilgpt-black.svg',
            width: 30,
            height: 30,
          ),
          const SizedBox(width: 8),
          Text('CouncilGPT', style: text.body.copyWith(fontSize: 18, letterSpacing: -0.2).weight(600)),
        ],
      ),
    );
  }
}

/// The big serif line at the top of a screen: [lead], then optionally [tail]
/// in italic green, as on the web's sign-in page.
class AuthHeadline extends StatelessWidget {
  const AuthHeadline(this.lead, {super.key, this.tail, this.large = false});

  final String lead;
  final String? tail;

  /// The welcome statement. Smaller headlines are for the later steps.
  final bool large;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final base = text.display.copyWith(
      fontSize: large ? 34 : 28,
      height: large ? 1.12 : 1.18,
      letterSpacing: large ? -0.6 : -0.3,
    );
    return Semantics(
      header: true,
      child: Text.rich(
        TextSpan(
          children: [
            TextSpan(text: lead),
            if (tail != null) ...[
              const TextSpan(text: '\n'),
              TextSpan(
                text: tail,
                style: TextStyle(fontStyle: FontStyle.italic, color: Theme.of(context).colorScheme.primary),
              ),
            ],
          ],
        ),
        style: base,
      ),
    );
  }
}

/// A line of explanation under a headline.
class AuthLead extends StatelessWidget {
  const AuthLead(this.child, {super.key});

  /// A [Text] or [Text.rich] set in the screen's body style.
  final Widget child;

  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.only(top: 12), child: child);
}

/// A label above a field, as on the web.
class AuthField extends StatelessWidget {
  const AuthField({
    super.key,
    required this.label,
    required this.controller,
    this.hint,
    this.focusNode,
    this.keyboardType,
    this.textInputAction,
    this.autofillHints,
    this.obscureText = false,
    this.autofocus = false,
    this.enabled = true,
    this.readOnly = false,
    this.onSubmitted,
    this.onChanged,
    this.textCapitalization = TextCapitalization.none,
    this.suffix,
    this.helper,
    this.mono = false,
    this.inputFormatters,
  });

  final String label;
  final TextEditingController controller;
  final String? hint;
  final FocusNode? focusNode;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final Iterable<String>? autofillHints;
  final bool obscureText;
  final bool autofocus;
  final bool enabled;
  final bool readOnly;
  final ValueChanged<String>? onSubmitted;
  final ValueChanged<String>? onChanged;
  final TextCapitalization textCapitalization;
  final Widget? suffix;
  final String? helper;
  final bool mono;
  final List<TextInputFormatter>? inputFormatters;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ExcludeSemantics(child: Text(label, style: text.meta.copyWith(color: scheme.onSurface).weight(500))),
        const SizedBox(height: 6),
        Semantics(
          label: label,
          child: TextField(
            controller: controller,
            focusNode: focusNode,
            keyboardType: keyboardType,
            textInputAction: textInputAction,
            autofillHints: autofillHints,
            obscureText: obscureText,
            autofocus: autofocus,
            enabled: enabled,
            readOnly: readOnly,
            onSubmitted: onSubmitted,
            onChanged: onChanged,
            textCapitalization: textCapitalization,
            inputFormatters: inputFormatters,
            autocorrect: false,
            enableSuggestions: false,
            style: (mono ? text.mono.copyWith(fontSize: 15) : text.body).copyWith(
              color: readOnly ? status.mutedFg : scheme.onSurface,
            ),
            decoration: InputDecoration(
              hintText: hint,
              suffixIcon: suffix,
              filled: true,
              fillColor: readOnly ? scheme.surfaceContainerHighest : null,
            ),
          ),
        ),
        if (helper != null) ...[
          const SizedBox(height: 6),
          Text(helper!, style: text.meta),
        ],
      ],
    );
  }
}

/// What went wrong, in plain words, in the blocked colours. Read out when it appears.
class AuthError extends StatelessWidget {
  const AuthError(this.message, {super.key});

  final String? message;

  @override
  Widget build(BuildContext context) {
    final status = StatusColors.of(context);
    final text = AppText.of(context);
    final m = message;
    return AnimatedSize(
      duration: reduceMotion(context) ? Duration.zero : const Duration(milliseconds: 160),
      alignment: Alignment.topCenter,
      child: m == null
          ? const SizedBox(width: double.infinity)
          : Padding(
              padding: const EdgeInsets.only(top: 16),
              child: Semantics(
                liveRegion: true,
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  decoration: BoxDecoration(color: status.blockedSoft, borderRadius: BorderRadius.circular(8)),
                  child: Text(m, style: text.body.copyWith(fontSize: 14, color: status.blocked)),
                ),
              ),
            ),
    );
  }
}

/// The one big button of a screen. Shows a spinner and ignores taps while [busy].
class AuthButton extends StatelessWidget {
  const AuthButton({super.key, required this.label, required this.onPressed, this.busy = false});

  final String label;
  final VoidCallback? onPressed;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      height: kAuthButtonHeight,
      child: FilledButton(
        onPressed: busy ? null : onPressed,
        style: FilledButton.styleFrom(
          // Busy keeps the button looking alive; only a missing action greys it out.
          disabledBackgroundColor: busy ? scheme.primary.withValues(alpha: 0.7) : null,
          disabledForegroundColor: busy ? scheme.onPrimary : null,
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (busy) ...[
              SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onPrimary),
              ),
              const SizedBox(width: 10),
            ],
            Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
          ],
        ),
      ),
    );
  }
}

/// A quiet text button, centred, at least 44pt tall.
class AuthLink extends StatelessWidget {
  const AuthLink(this.label, {super.key, required this.onPressed, this.alignment = Alignment.center});

  final String label;
  final VoidCallback? onPressed;
  final AlignmentGeometry alignment;

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final status = StatusColors.of(context);
    return Align(
      alignment: alignment,
      child: TextButton(
        onPressed: onPressed,
        style: TextButton.styleFrom(
          foregroundColor: status.mutedFg,
          minimumSize: const Size(kMinTouchTarget, kMinTouchTarget),
          padding: const EdgeInsets.symmetric(horizontal: 12),
          tapTargetSize: MaterialTapTargetSize.padded,
        ),
        child: Text(
          label,
          textAlign: TextAlign.center,
          style: text.meta.copyWith(color: status.mutedFg, decoration: TextDecoration.underline, decorationColor: status.border),
        ),
      ),
    );
  }
}

/// Six digits, typed or filled in from the keyboard's suggestion, with a big
/// number display. Sends itself the moment the sixth digit is in; the field
/// empties and takes focus again whenever [resetSignal] changes (a wrong code).
class CodeEntry extends StatefulWidget {
  const CodeEntry({
    super.key,
    required this.label,
    required this.buttonLabel,
    required this.onSubmit,
    required this.busy,
    this.resetSignal = 0,
    this.error,
    this.autofocus = true,
  });

  final String label;
  final String buttonLabel;
  final ValueChanged<String> onSubmit;
  final bool busy;
  final int resetSignal;
  final String? error;
  final bool autofocus;

  @override
  State<CodeEntry> createState() => _CodeEntryState();
}

class _CodeEntryState extends State<CodeEntry> {
  final _controller = TextEditingController();
  final _focus = FocusNode();
  var _sentFor = '';

  @override
  void didUpdateWidget(CodeEntry old) {
    super.didUpdateWidget(old);
    if (old.resetSignal != widget.resetSignal) {
      _controller.clear();
      _sentFor = '';
      _focus.requestFocus();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    _focus.dispose();
    super.dispose();
  }

  void _changed(String value) {
    setState(() {});
    if (value.length == 6 && value != _sentFor && !widget.busy) {
      _sentFor = value;
      widget.onSubmit(value);
    }
    if (value.length < 6) _sentFor = '';
  }

  @override
  Widget build(BuildContext context) {
    final text = AppText.of(context);
    final scheme = Theme.of(context).colorScheme;
    final status = StatusColors.of(context);
    final ready = _controller.text.length == 6;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ExcludeSemantics(child: Text(widget.label, style: text.meta.copyWith(color: scheme.onSurface).weight(500))),
        const SizedBox(height: 6),
        Semantics(
          label: widget.label,
          child: TextField(
            controller: _controller,
            focusNode: _focus,
            autofocus: widget.autofocus,
            readOnly: widget.busy,
            keyboardType: TextInputType.number,
            textAlign: TextAlign.center,
            autofillHints: const [AutofillHints.oneTimeCode],
            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
            autocorrect: false,
            enableSuggestions: false,
            maxLength: 6,
            onChanged: _changed,
            style: text.mono.copyWith(fontSize: 30, letterSpacing: 14, height: 1.2),
            decoration: InputDecoration(
              counterText: '',
              hintText: '000000',
              hintStyle: text.mono.copyWith(fontSize: 30, letterSpacing: 14, height: 1.2, color: status.border),
              contentPadding: const EdgeInsets.symmetric(vertical: 16, horizontal: 14),
            ),
          ),
        ),
        AuthError(widget.error),
        const SizedBox(height: 20),
        AuthButton(
          label: widget.buttonLabel,
          busy: widget.busy,
          onPressed: ready ? () => widget.onSubmit(_controller.text) : null,
        ),
      ],
    );
  }
}
