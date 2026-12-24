import 'dart:async';
import '../../../core/i18n/i18n.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/media/media_grid.dart';
import '../../../core/media/media_repository.dart';
import '../../../core/theme/vexo_theme.dart';

const adHideReasons = ['不感兴趣', '重复看到', '内容不适', '虚假广告'];

class AdTracker {
  AdTracker(this.api, {this.dwell = const Duration(seconds: 1)});
  final CdApi api;
  final Duration dwell;
  final _seen = <String>{};
  final _timers = <String, Timer>{};
  bool _disposed = false;
  Future<void> track(String id, String action, {Json body = const {}}) async {
    if (_disposed || !api.active) return;
    if (!const {'impression', 'click', 'hide'}.contains(action)) {
      throw ArgumentError(action);
    }
    try {
      await api.json(
        'POST',
        '/api/marketing/ads/${Uri.encodeComponent(id)}/$action',
        body: body,
      );
    } catch (_) {
      /* source treats tracking failures as non-blocking */
    }
  }

  void visible(String key, String id, bool value) {
    if (_disposed) return;
    if (!value) {
      _timers.remove(key)?.cancel();
      return;
    }
    if (_seen.contains(key) || _timers.containsKey(key)) return;
    _timers[key] = Timer(dwell, () {
      _timers.remove(key);
      if (_disposed || !api.active) return;
      _seen.add(key);
      unawaited(track(id, 'impression'));
    });
  }

  void retainVisible(Set<String> keys) {
    for (final key in _timers.keys.toList()) {
      if (!keys.contains(key)) _timers.remove(key)?.cancel();
    }
  }

  void pause() => retainVisible({});
  void dispose() {
    _disposed = true;
    pause();
  }
}

class AdCard extends StatelessWidget {
  const AdCard({
    super.key,
    required this.binding,
    required this.ad,
    required this.tracker,
    required this.onHide,
  });
  final CdBinding binding;
  final Json ad;
  final AdTracker tracker;
  final VoidCallback onHide;
  static String adText(Object? raw) =>
      String.fromCharCodes(str(raw).runes.take(125)) +
      (str(raw).runes.length > 125 ? '…' : '');
  static double extent(
    Json ad,
    double width,
    double viewportHeight,
    double scale,
  ) {
    final media = MediaRef.list(ad['media']);
    final hasFooter =
        ad['linkUrl'] != null ||
        ad['title'] != null ||
        ad['subtitle'] != null ||
        ad['domain'] != null;
    return 72 +
        ((str(ad['text']).isNotEmpty) ? (54 * scale + 8) : 0) +
        (media.isEmpty
            ? 0
            : MediaGrid.heightFor(media, width - 32, viewportHeight) + 8) +
        (hasFooter ? 84 * scale : 0) +
        (ad['kind'] == 'sdk' && ad['sdk'] is Map ? 48 : 0) +
        16;
  }

  Uri? _https(Object? raw) {
    final uri = Uri.tryParse(str(raw));
    return uri?.scheme == 'https' &&
            uri!.host.isNotEmpty &&
            uri.userInfo.isEmpty
        ? uri
        : null;
  }

  Future<void> _go() async {
    final uri = _https(ad['linkUrl']);
    if (uri == null) return;
    unawaited(tracker.track(idOf(ad['id'])!, 'click'));
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final id = idOf(ad['id']) ?? '';
    final media = MediaRef.list(ad['media']);
    final domain = str(ad['domain']).isNotEmpty
        ? str(ad['domain'])
        : _https(ad['linkUrl'])?.host ?? '';
    final sdk = ad['sdk'];
    final avatar = MediaRef.parse(ad['avatar']);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Material(
        color: VexoColors.surface,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                height: 56,
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 20,
                      child: avatar != null
                          ? ClipOval(
                              child: SizedBox(
                                width: 40,
                                height: 40,
                                child: MediaImage(
                                  repository: binding.media,
                                  media: avatar,
                                ),
                              ),
                            )
                          : Text(
                              str(ad['advertiser']).isNotEmpty
                                  ? String.fromCharCode(
                                      str(ad['advertiser']).runes.first,
                                    )
                                  : 'V',
                            ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            str(ad['advertiser']).isEmpty
                                ? 'VEXO'
                                : str(ad['advertiser']),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          Text(tr('推广'),
                            style: TextStyle(
                              color: VexoColors.secondary,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                    PopupMenuButton<String>(
                      itemBuilder: (_) => adHideReasons
                          .map((s) => PopupMenuItem(value: s, child: Text(s)))
                          .toList(),
                      onSelected: (reason) {
                        unawaited(
                          tracker.track(id, 'hide', body: {'reason': reason}),
                        );
                        onHide();
                        binding.onAdHidden?.call(id);
                      },
                    ),
                  ],
                ),
              ),
              if (str(ad['text']).isNotEmpty)
                SizedBox(
                  height: 54 * MediaQuery.textScalerOf(context).scale(1),
                  child: InkWell(
                    onTap: _https(ad['linkUrl']) != null ? _go : null,
                    child: Text(
                      adText(ad['text']),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              if (ad['kind'] == 'sdk' &&
                  sdk is Map &&
                  sdk['provider'] == 'revive')
                TextButton(
                  onPressed:
                      binding.onSdkAd != null && _https(sdk['slot']) != null
                      ? () => binding.onSdkAd!(_https(sdk['slot'])!)
                      : null,
                  child: Text(tr('推广内容')),
                ),
              if (media.isNotEmpty) ...[
                MediaGrid(repository: binding.media, media: media),
                const SizedBox(height: 8),
              ],
              if (domain.isNotEmpty ||
                  str(ad['title']).isNotEmpty ||
                  str(ad['subtitle']).isNotEmpty ||
                  _https(ad['linkUrl']) != null)
                Expanded(
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (domain.isNotEmpty)
                              Text(
                                domain.toUpperCase(),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 11),
                              ),
                            if (str(ad['title']).isNotEmpty)
                              Text(
                                str(ad['title']),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            if (str(ad['subtitle']).isNotEmpty)
                              Text(
                                str(ad['subtitle']),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: VexoColors.secondary,
                                ),
                              ),
                          ],
                        ),
                      ),
                      if (_https(ad['linkUrl']) != null)
                        FilledButton(
                          onPressed: _go,
                          child: Text(
                            str(ad['cta']).isEmpty ? '了解详情' : str(ad['cta']),
                          ),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
