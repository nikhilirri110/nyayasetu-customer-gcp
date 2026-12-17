import 'record_reader.dart';

/// Which data region a firm or matter lives in.
enum Region implements WireEnum {
  us('US'),
  india('IN'),
  unknown('');

  const Region(this.wire);

  @override
  final String wire;

  static Region fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// A person's role at the firm.
enum Role implements WireEnum {
  partner('partner'),
  associate('associate'),
  paralegal('paralegal'),
  knowledge('knowledge'),
  admin('admin'),
  unknown('');

  const Role(this.wire);

  @override
  final String wire;

  static Role fromWire(Object? raw) => wireEnum(values, raw, unknown);
}

/// Who may decide an approval or a proposal. The web stores `any` or a role.
enum RequiredRole implements WireEnum {
  any('any'),
  associate('associate'),
  partner('partner'),
  unknown('');

  const RequiredRole(this.wire);

  @override
  final String wire;

  /// An empty value means anyone, like the web.
  static RequiredRole fromWire(Object? raw) =>
      (raw is String && raw.isEmpty) ? any : wireEnum(values, raw, unknown);
}
