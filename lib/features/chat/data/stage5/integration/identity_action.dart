import 'dart:async';
import '../../../../../core/i18n/i18n.dart';
import 'package:flutter/material.dart';
import '../../e2ee_engine.dart';

/// Mounted only while Olm is explicitly enabled. No automatic trust or retry.
class IdentityReview extends StatefulWidget {
  final E2eeEngine engine;
  const IdentityReview({super.key, required this.engine});
  @override
  State<IdentityReview> createState() => _IdentityReviewState();
}

class _IdentityReviewState extends State<IdentityReview> {
  late final StreamSubscription<IdentityKeyChanged> _sub;
  final Map<(String, String), IdentityKeyChanged> _queue = {};
  IdentityKeyChanged? get _current =>
      _queue.isEmpty ? null : _queue.values.first;
  String? _number, _error;
  bool _busy = false;
  @override
  void initState() {
    super.initState();
    _sub = widget.engine.identityKeyChanges.listen((e) {
      if (!mounted) return;
      final before = _current;
      setState(() {
        _queue[(e.peerId, e.deviceId)] = e;
        if (_current != before) {
          _number = null;
          _error = null;
        }
      });
    });
  }

  @override
  void dispose() {
    unawaited(_sub.cancel());
    super.dispose();
  }

  void _dismiss(IdentityKeyChanged e) {
    if (!mounted || e != _current) return;
    setState(() {
      _queue.remove((e.peerId, e.deviceId));
      _number = null;
      _error = null;
    });
  }

  Future<void> _action(IdentityKeyChanged e) async {
    if (_busy || e != _current) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      if (_number == null) {
        final value = await widget.engine.safetyNumber(e.newEd25519);
        if (mounted && e == _current) {
          setState(() {
            _number = value;
          });
        }
      } else {
        await widget.engine.trustIdentity(e.peerId, e.deviceId, e.newEd25519);
        _dismiss(e);
      }
    } catch (_) {
      if (mounted && e == _current) {
        setState(() {
          _error = '设备身份未确认';
          _number = null;
        });
      }
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final e = _current;
    if (e == null) return const SizedBox.shrink();
    // No route pushes, page recreation or navigation to a new entry.
    return Localizations(
      locale: const Locale("en"),
      delegates: const [
        DefaultWidgetsLocalizations.delegate,
        DefaultMaterialLocalizations.delegate,
      ],
      child: Directionality(
        textDirection: TextDirection.ltr,
        child: SafeArea(
          child: Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Theme(
                data: ThemeData.dark(),
                child: Material(
                  color: const Color(0xff15181c),
                  borderRadius: BorderRadius.circular(16),
                  child: SingleChildScrollView(
                    primary: false,
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(tr('设备身份待确认'),
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(trf('账号  {0}\n设备  {1}', [e.peerId, e.deviceId])),
                        if (_number != null) Text(trf('安全号码\n{0}', [_number])),
                        if (_error != null) Text(_error!),
                        Wrap(
                          children: [
                            TextButton(
                              onPressed: _busy ? null : () => _dismiss(e),
                              child: Text(tr('取消')),
                            ),
                            TextButton(
                              onPressed: _busy ? null : () => _action(e),
                              child: Text(
                                _number == null ? '查看安全号码' : '已核对，信任设备',
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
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
