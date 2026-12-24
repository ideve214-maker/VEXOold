import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'session.dart';

class LoginPage extends ConsumerStatefulWidget {
  const LoginPage({super.key});
  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _account = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _account.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    final checking = session.phase == SessionPhase.checking;
    final unavailable = session.phase == SessionPhase.unavailable;
    return Scaffold(
      appBar: AppBar(title: const Text('VEXO')),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 460),
            child: ListView(
              shrinkWrap: true,
              padding: const EdgeInsets.all(24),
              children: [
                Text(tr('登录'), style: TextStyle(fontSize: 24)),
                const SizedBox(height: 24),
                TextField(controller: _account, enabled: !checking,
                    autofillHints: const [AutofillHints.username],
                    decoration: InputDecoration(labelText: tr('用户名或邮箱'))),
                const SizedBox(height: 12),
                TextField(controller: _password, enabled: !checking,
                    obscureText: true, autocorrect: false, enableSuggestions: false,
                    autofillHints: const [AutofillHints.password],
                    decoration: InputDecoration(labelText: tr('密码'))),
                if (session.message != null) Padding(
                  padding: const EdgeInsets.only(top: 12),
                  child: Text(session.message!),
                ),
                const SizedBox(height: 20),
                FilledButton(
                  onPressed: checking ? null : () {
                    final password = _password.text;
                    _password.clear();
                    ref.read(sessionProvider.notifier).login(_account.text, password);
                  },
                  child: Text(checking ? '正在连接' : '登录'),
                ),
                if (unavailable) TextButton(
                  onPressed: () => ref.read(sessionProvider.notifier).restore(),
                  child: Text(tr('重试')),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
