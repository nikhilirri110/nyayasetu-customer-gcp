import 'dart:convert';

enum ApiErrorKind { unauthorized, forbidden, notFound, payment, validation, conflict, network, server }

/// A failed call to `/api/os/*`, with words fit to show a lawyer.
class ApiError implements Exception {
  const ApiError(this.kind, this.message, {this.status, this.data});

  final ApiErrorKind kind;

  /// The server's `error` text when it sent one, otherwise plain default copy.
  final String message;

  /// HTTP status; null for network failures.
  final int? status;

  /// The response's JSON body when it had one (a 428 carries the
  /// acknowledgement to show: `{error, ack: {kind, text, payload, payload_hash}}`).
  final Object? data;

  static const offlineMessage = "You're offline. Check your connection and try again.";
  static const timeoutMessage = 'This is taking too long. Try again.';
  static const sessionEndedMessage = 'Your session ended. Sign in again.';
  static const forbiddenMessage = "You don't have access to this";
  static const notFoundMessage = 'This was removed';
  static const paymentMessage = 'Monthly spending limit reached.';
  static const movedMessage = 'This site has moved. Check the site address in Settings.';
  static const serverMessage = 'Something went wrong on our side. Try again shortly.';

  /// A file chosen for upload could not be read (moved, deleted or unreadable).
  factory ApiError.unreadableFile(String? name) => ApiError(
        ApiErrorKind.validation,
        name == null ? 'A file could not be read. It may have been moved or deleted.' : '$name could not be read. It may have been moved or deleted.',
      );

  factory ApiError.network({bool timeout = false}) =>
      ApiError(ApiErrorKind.network, timeout ? timeoutMessage : offlineMessage);

  /// Maps a non-2xx response. [body] is the raw response text; the backend's
  /// `handle` wrapper answers `{ "error": "..." }`.
  factory ApiError.fromResponse(int status, String body) {
    final serverText = _errorText(body);
    final data = _json(body);
    ApiError make(ApiErrorKind kind, String fallback) => ApiError(kind, serverText ?? fallback, status: status, data: data);
    return switch (status) {
      401 => make(ApiErrorKind.unauthorized, sessionEndedMessage),
      402 => make(ApiErrorKind.payment, paymentMessage),
      403 => make(ApiErrorKind.forbidden, forbiddenMessage),
      404 => make(ApiErrorKind.notFound, notFoundMessage),
      409 => make(ApiErrorKind.conflict, 'This changed since you opened it. Reload and try again.'),
      >= 500 => make(ApiErrorKind.server, serverMessage),
      // Redirects are never followed (the session token must not leave the site).
      >= 300 && < 400 => ApiError(ApiErrorKind.server, movedMessage, status: status),
      // Usually from a proxy, with no words of its own.
      413 => make(ApiErrorKind.validation, 'This is too large to send. Each file can be up to 50 MB.'),
      429 => make(ApiErrorKind.validation, 'Too many requests just now. Wait a moment and try again.'),
      // 400, 422 and the rest: the request was refused and the server says why.
      _ => make(ApiErrorKind.validation, 'That did not work. Check it and try again.'),
    };
  }

  static Object? _json(String body) {
    if (body.isEmpty) return null;
    try {
      return jsonDecode(body);
    } catch (_) {
      return null;
    }
  }

  static String? _errorText(String body) {
    if (body.isEmpty) return null;
    try {
      final json = jsonDecode(body);
      if (json is Map && json['error'] is String) {
        final text = (json['error'] as String).trim();
        return text.isEmpty ? null : text;
      }
    } catch (_) {
      // Not JSON (a proxy error page, say): use the default copy.
    }
    return null;
  }

  bool get isUnauthorized => kind == ApiErrorKind.unauthorized;
  bool get isForbidden => kind == ApiErrorKind.forbidden;
  bool get isNotFound => kind == ApiErrorKind.notFound;
  bool get isNetwork => kind == ApiErrorKind.network;

  @override
  String toString() => 'ApiError(${kind.name}${status == null ? '' : ' $status'}: $message)';
}
