import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import '../files/temp_files.dart' show downloadFolderPrefix;
import '../pb/pb_client.dart';
import '../pb/secure_auth_store.dart';
import '../site.dart';
import 'api_error.dart';

/// One file in an [OsApi.upload]. Give either a [path] (streamed from disk) or [bytes].
class UploadFile {
  const UploadFile({required this.name, this.path, this.bytes, this.field = 'files'})
      : assert((path == null) != (bytes == null), 'Give either a path or bytes');

  /// File name the server sees (its extension decides how the file is read).
  final String name;
  final String? path;
  final Uint8List? bytes;

  /// Multipart field name; most routes read `files`, a few read `file`.
  final String field;
}

typedef TokenReader = String Function();

/// Asks for a fresh session token. True: the new token is now in effect.
/// False: the server rejected the session. Throws when it could not be reached.
typedef TokenRefresher = Future<bool> Function();

/// The writes (and a few reads) the backend exposes under `/api/os/*`.
///
/// Every call carries `Authorization: Bearer <session token>` and no `Origin`
/// header. A 401 refreshes the session once and retries; if that fails the
/// session is ended through [onSignedOut].
class OsApi {
  OsApi({
    required this.baseUrl,
    required this.client,
    required this.token,
    required this.refresh,
    required this.onSignedOut,
    this.timeout = const Duration(seconds: 60),
    Future<Directory> Function()? tempDir,
  }) : _tempDir = tempDir ?? getTemporaryDirectory;

  /// Site address with no trailing slash.
  final String baseUrl;
  final http.Client client;
  final TokenReader token;
  final TokenRefresher refresh;
  final void Function() onSignedOut;
  final Duration timeout;
  final Future<Directory> Function() _tempDir;

  Future<bool>? _refreshing;

  Future<T> get<T>(String path, {Map<String, String>? query}) async {
    final res = await _text(() => http.Request('GET', _uri(path, query)));
    return _decode<T>(res);
  }

  /// [timeout] replaces the usual limit for a call the server may take minutes over.
  Future<T> post<T>(String path, Object? body, {Duration? timeout}) async {
    final res = await _text(() => _json('POST', path, body), within: timeout);
    return _decode<T>(res);
  }

  /// A partial update (`PATCH`), as the web's task and matter routes take it.
  Future<T> patch<T>(String path, Object? body) async {
    final res = await _text(() => _json('PATCH', path, body));
    return _decode<T>(res);
  }

  /// A whole replacement (`PUT`), as `/briefs/settings` takes it.
  Future<T> put<T>(String path, Object? body) async {
    final res = await _text(() => _json('PUT', path, body));
    return _decode<T>(res);
  }

  Future<T> delete<T>(String path) async {
    final res = await _text(() => http.Request('DELETE', _uri(path)));
    return _decode<T>(res);
  }

  /// Multipart upload. No time limit (large scans on slow links); [onProgress]
  /// reports bytes written so far out of the whole request body. [lists] are
  /// fields sent once per value under the same name (`outcomes`), which the
  /// server reads with `formData.getAll`.
  Future<T> upload<T>(
    String path, {
    required List<UploadFile> files,
    Map<String, String> fields = const {},
    Map<String, List<String>> lists = const {},
    void Function(int sent, int total)? onProgress,
  }) async {
    final res = await _text(() async {
      final req = _ProgressMultipartRequest('POST', _uri(path), onProgress)..fields.addAll(fields);
      // A part with no file name is a plain field to the server.
      for (final e in lists.entries) {
        for (final v in e.value) {
          req.files.add(http.MultipartFile.fromString(e.key, v));
        }
      }
      // Files are opened fresh for every attempt, so a retry after a refreshed session re-reads them.
      for (final f in files) {
        try {
          req.files.add(f.path != null
              ? await http.MultipartFile.fromPath(f.field, f.path!, filename: f.name)
              : http.MultipartFile.fromBytes(f.field, f.bytes!, filename: f.name));
        } on FileSystemException {
          throw ApiError.unreadableFile(f.name);
        }
      }
      return req;
    }, limit: false);
    return _decode<T>(res);
  }

  /// Saves the response to a temporary file named from `Content-Disposition`.
  /// A download that fails part way leaves nothing behind.
  Future<File> download(String path) => downloadFrom(_uri(path));

  /// [download] for an address on this site, such as a stored file behind the
  /// `/pb` door (`pb.files.getUrl`). The session token only ever goes to this
  /// site, so any other address is refused.
  Future<File> downloadFrom(Uri url) async {
    final site = Uri.parse(baseUrl);
    if (url.scheme != site.scheme || url.host != site.host || url.port != site.port) {
      throw ArgumentError.value(url, 'url', 'Not an address on this site');
    }
    final path = url.path;
    final res = await _send(() => http.Request('GET', url));
    Directory? dir;
    try {
      dir = await (await _tempDir()).createTemp(downloadFolderPrefix);
      final file = File('${dir.path}${Platform.pathSeparator}${_fileName(res.headers['content-disposition'], path)}');
      final sink = file.openWrite();
      try {
        await sink.addStream(res.stream);
      } catch (_) {
        // The sink is already shut by the failed stream; the original error is the one to report.
        try {
          await sink.close();
        } catch (_) {}
        rethrow;
      }
      await sink.close();
      return file;
    } catch (e) {
      try {
        await dir?.delete(recursive: true);
      } catch (_) {}
      if (e is SocketException || e is http.ClientException || e is TlsException) throw ApiError.network();
      rethrow;
    }
  }

  // ---- internals ----

  Uri _uri(String path, [Map<String, String>? query]) {
    final uri = Uri.parse('$baseUrl/api/os${path.startsWith('/') ? path : '/$path'}');
    if (query == null || query.isEmpty) return uri;
    return uri.replace(queryParameters: {...uri.queryParameters, ...query});
  }

  http.Request _json(String method, String path, Object? body) {
    final req = http.Request(method, _uri(path));
    req.headers['Content-Type'] = 'application/json';
    if (body != null) req.body = jsonEncode(body);
    return req;
  }

  T _decode<T>(String body) {
    if (body.trim().isEmpty) {
      if (null is T) return null as T;
      throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
    }
    try {
      return jsonDecode(body) as T;
    } catch (_) {
      throw const ApiError(ApiErrorKind.server, ApiError.serverMessage);
    }
  }

  Future<String> _text(
    FutureOr<http.BaseRequest> Function() build, {
    bool limit = true,
    Duration? within,
  }) async {
    final res = await _send(build, limit: limit, within: within);
    try {
      return await _bounded(res.stream.bytesToString(), limit, within);
    } on TimeoutException {
      throw ApiError.network(timeout: true);
    } on SocketException {
      throw ApiError.network();
    } on http.ClientException {
      throw ApiError.network();
    }
  }

  Future<R> _bounded<R>(Future<R> f, bool limit, [Duration? within]) => limit ? f.timeout(within ?? timeout) : f;

  /// Sends one request, handling the session: Bearer in, 401 refreshed once.
  /// Returns the 2xx response; anything else throws an [ApiError].
  Future<http.StreamedResponse> _send(
    FutureOr<http.BaseRequest> Function() build, {
    bool limit = true,
    Duration? within,
  }) async {
    for (var attempt = 0;; attempt++) {
      final sentWith = token();
      final res = await _once(build, sentWith, limit, within);
      if (res.statusCode >= 200 && res.statusCode < 300) return res;

      final body = await _bounded(res.stream.bytesToString(), limit, within).catchError((_) => '');
      if (res.statusCode != 401 || sentWith.isEmpty) throw ApiError.fromResponse(res.statusCode, body);

      // 401 with a session: refresh it once and retry once, otherwise sign out.
      if (attempt == 1) {
        onSignedOut();
        throw ApiError.fromResponse(401, body);
      }
      // Someone else (a parallel request) may have refreshed already.
      final current = token();
      if (current.isEmpty) throw ApiError.fromResponse(401, body);
      if (current == sentWith) {
        final ok = await _refreshOnce();
        if (!ok) {
          onSignedOut();
          throw ApiError.fromResponse(401, body);
        }
      }
    }
  }

  Future<http.StreamedResponse> _once(
    FutureOr<http.BaseRequest> Function() build,
    String token,
    bool limit, [
    Duration? within,
  ]) async {
    final http.BaseRequest req;
    try {
      req = await build();
    } on FileSystemException {
      throw ApiError.unreadableFile(null);
    }
    // A redirect could carry the session token to another host: never follow one.
    req.followRedirects = false;
    if (token.isNotEmpty) req.headers['Authorization'] = 'Bearer $token';
    req.headers['Accept'] = 'application/json';
    try {
      final sent = client.send(req);
      return await (limit ? sent.timeout(within ?? timeout) : sent);
    } on TimeoutException {
      throw ApiError.network(timeout: true);
    } on SocketException {
      throw ApiError.network();
    } on TlsException {
      throw ApiError.network();
    } on FileSystemException {
      throw ApiError.unreadableFile(null);
    } on http.ClientException {
      throw ApiError.network();
    }
  }

  /// Parallel 401s share one refresh.
  Future<bool> _refreshOnce() {
    final running = _refreshing;
    if (running != null) return running;
    final f = () async {
      try {
        return await refresh();
      } on ApiError {
        rethrow;
      } catch (_) {
        // Could not reach the server to refresh: that is a connection problem, not a sign-out.
        throw ApiError.network();
      }
    }();
    _refreshing = f;
    return f.whenComplete(() => _refreshing = null);
  }
}

class _ProgressMultipartRequest extends http.MultipartRequest {
  _ProgressMultipartRequest(super.method, super.url, this.onProgress);

  final void Function(int sent, int total)? onProgress;

  @override
  http.ByteStream finalize() {
    final total = contentLength;
    final stream = super.finalize();
    if (onProgress == null) return stream;
    var sent = 0;
    return http.ByteStream(stream.transform(StreamTransformer<List<int>, List<int>>.fromHandlers(
      handleData: (data, sink) {
        sent += data.length;
        sink.add(data);
        onProgress!(sent, total);
      },
    )));
  }
}

/// File name from a `Content-Disposition` header, falling back to the last
/// path segment. Never contains a path separator.
String _fileName(String? header, String path) {
  String? name;
  if (header != null) {
    final star = RegExp(r"filename\*\s*=\s*(?:UTF-8|utf-8)?'[^']*'([^;]+)").firstMatch(header);
    if (star != null) {
      try {
        name = Uri.decodeComponent(star.group(1)!.trim());
      } catch (_) {}
    }
    name ??= RegExp(r'filename\s*=\s*"([^"]*)"').firstMatch(header)?.group(1) ??
        RegExp(r'filename\s*=\s*([^;]+)').firstMatch(header)?.group(1)?.trim();
  }
  name ??= Uri.parse(path).pathSegments.where((s) => s.isNotEmpty).lastOrNull;
  name = (name ?? '').replaceAll(RegExp(r'[\\/\x00-\x1f]'), '_').trim();
  if (name.isEmpty || name == '.' || name == '..') return 'download';
  return name;
}

final httpClientProvider = Provider<http.Client>((ref) {
  final client = http.Client();
  ref.onDispose(client.close);
  return client;
});

/// The API for the current site and signed-in session.
final osApiProvider = Provider<OsApi>((ref) {
  final site = ref.watch(siteProvider);
  final pb = ref.watch(pbProvider);
  final store = ref.watch(authStoreProvider);
  // A session is only sent to the site that issued it.
  bool mine() => store.site == site.baseUrl;
  return OsApi(
    baseUrl: site.baseUrl,
    client: ref.watch(httpClientProvider),
    token: () => mine() ? store.token : '',
    refresh: () async => mine() && await refreshPbAuth(pb),
    onSignedOut: store.clear,
  );
});
