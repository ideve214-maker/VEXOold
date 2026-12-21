import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'identity_action.dart';
import 'providers.dart';
import 'device_directory.dart';

final pushStartupProvider = FutureProvider<void>((ref) async {
  final push = ref.watch(stage5PushProvider);
  if (push != null) await push.start();
});

/// Keep the existing application at a stable position across account changes.
/// Identity review lives above the existing navigator and cannot change its stack.
class Stage5Boot extends ConsumerWidget {
  final Widget child;
  const Stage5Boot({super.key, required this.child});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.watch(myDevicesProvider);
    ref.watch(pushStartupProvider);
    final enabled = ref.watch(
      stage5ServicesProvider.select((s) => s.flags.olm),
    );
    if (!enabled) return child;
    final account = ref.watch(stage5AccountProvider);
    return Stack(
      fit: StackFit.expand,
      alignment: Alignment.topCenter,
      children: [
        child,
        if (account != null && account.active)
          IdentityReview(key: ObjectKey(account), engine: account.engine),
      ],
    );
  }
}
