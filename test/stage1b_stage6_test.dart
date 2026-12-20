// 阶段1b + 阶段6 数据/状态层测试。全部 mock，不访问生产、不用真实 token。
import 'dart:convert';
import 'dart:io';

import 'package:client/core/storage/token_store.dart';
import 'package:client/features/activities/data/activities_dto.dart';
import 'package:client/features/activities/data/activities_repository.dart';
import 'package:client/features/activities/state/activities_controller.dart';
import 'package:client/features/announcements/data/announcement_repository.dart';
import 'package:client/features/announcements/state/announcement_controller.dart';
import 'package:client/features/assistant/data/assistant_dto.dart';
import 'package:client/features/assistant/data/assistant_repository.dart';
import 'package:client/features/assistant/state/assistant_controller.dart';
import 'package:client/features/auth/data/auth_extension_dto.dart';
import 'package:client/features/auth/data/auth_extension_repository.dart';
import 'package:client/features/auth/state/register_controller.dart';
import 'package:client/features/boost/data/boost_dto.dart';
import 'package:client/features/boost/data/boost_repository.dart';
import 'package:client/features/boost/state/boost_controller.dart';
import 'package:client/features/settings/data/settings_dto.dart';
import 'package:client/features/settings/data/settings_repository.dart';
import 'package:client/features/settings/state/settings_controller.dart';
import 'package:client/features/settings/weather_controller.dart';
import 'package:client/features/settings/weather_dto.dart';
import 'package:client/features/settings/weather_repository.dart';
import 'package:client/features/vip/data/vip_dto.dart';
import 'package:client/features/vip/data/vip_repository.dart';
import 'package:client/features/vip/state/vip_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeTokenStore implements TokenStore {
  String? value;
  @override
  Future<String?> read() async => value;
  @override
  Future<void> write(String token) async => value = token;
  @override
  Future<void> clear() async => value = null;
}

class _FakeAuthRepo implements AuthExtensionRepository {
  RegisterResult result =
      RegisterResult.success({'id': 7, 'username': 'abc'}, 'mock-token');
  int calls = 0;
  @override
  Future<RegisterResult> register(RegisterInput input) async {
    calls++;
    return result;
  }

  @override
  Future<AppStatus?> fetchAppStatus() async => const AppStatus();
  @override
  Future<HealthStatus> fetchHealth() async =>
      const HealthStatus(reachable: true);
}

RegisterInput _input({
  String username = 'abc_1',
  String email = 'a@example.com',
  String password = 'abcd1234',
  String again = 'abcd1234',
  bool agreed = true,
}) =>
    RegisterInput(
      username: username,
      email: email,
      password: password,
      passwordAgain: again,
      agreed: agreed,
    );

void main() {
  group('注册校验（12_auth.js 规则）', () {
    test('合法输入通过，中文用户名可', () {
      expect(validateRegistration(_input()).ok, isTrue);
      expect(validateRegistration(_input(username: '小明同学')).ok, isTrue);
    });
    test('用户名/邮箱/密码/不一致/未同意逐项拒绝', () {
      expect(validateRegistration(_input(username: 'ab')).error,
          RegisterFieldError.username);
      expect(validateRegistration(_input(username: 'a b c')).error,
          RegisterFieldError.username);
      expect(validateRegistration(_input(email: 'a@b')).error,
          RegisterFieldError.email);
      expect(validateRegistration(_input(password: 'abcdefgh', again: 'abcdefgh')).error,
          RegisterFieldError.password);
      expect(validateRegistration(_input(password: 'abc123', again: 'abc123')).error,
          RegisterFieldError.password);
      expect(validateRegistration(_input(again: 'abcd1235')).error,
          RegisterFieldError.passwordMismatch);
      expect(validateRegistration(_input(agreed: false)).error,
          RegisterFieldError.agreement);
      expect(validateRegistration(_input(), registrationOpen: false).error,
          RegisterFieldError.registrationClosed);
    });
    test('注册成功写 token 并回调恢复登录态；失败透出建议邮箱', () async {
      final repo = _FakeAuthRepo();
      final store = _FakeTokenStore();
      var restored = 0;
      final c = RegisterController(
        repository: repo,
        tokenStore: store,
        onSessionPersisted: () async => restored++,
      );
      expect(await c.register(_input(username: 'x')), isFalse);
      expect(repo.calls, 0);
      expect(await c.register(_input()), isTrue);
      expect(store.value, 'mock-token');
      expect(restored, 1);
      repo.result = RegisterResult.failure('邮箱格式不正确',
          suggest: 'a@gmail.com');
      expect(await c.register(_input()), isFalse);
      expect(c.suggestEmail, 'a@gmail.com');
    });
  });

  group('维护/离线启动决策', () {
    test('维护可浏览写阻断；强制更新阻断', () {
      final maint = decideStartup(
        hasToken: true,
        appStatus: const AppStatus(maintenance: true),
        meStatus: 200,
      );
      expect(maint.decision, StartupDecision.maintenanceBrowseOnly);
      expect(maint.writesBlocked, isTrue);
      expect(maint.mayClearToken, isFalse);
      final force = decideStartup(
        hasToken: true,
        appStatus: const AppStatus(forceUpdate: true),
        meStatus: 200,
      );
      expect(force.decision, StartupDecision.forceUpdate);
    });
    test('401 才清 token；403/503/离线保留', () {
      expect(decideStartup(hasToken: true, meStatus: 401).mayClearToken,
          isTrue);
      for (final code in [403, 503, 0, 500]) {
        final o = decideStartup(hasToken: true, meStatus: code);
        expect(o.decision, StartupDecision.unavailableKeepToken);
        expect(o.mayClearToken, isFalse);
      }
      final offline = decideStartup(hasToken: true, healthStatus: 0);
      expect(offline.decision, StartupDecision.offlineRetry);
      expect(offline.mayClearToken, isFalse);
      expect(decideStartup(hasToken: false).decision,
          StartupDecision.signedOut);
      expect(decideStartup(hasToken: true, meStatus: 200).decision,
          StartupDecision.normal);
      expect(
        decideStartup(
          hasToken: true,
          meStatus: 503,
          maintenanceErrorCode: 'MAINTENANCE',
        ).decision,
        StartupDecision.maintenanceBrowseOnly,
      );
    });
    test('app/status 解析 flags 与版本比较', () {
      final s = AppStatus.fromJson({
        'registrationOpen': false,
        'flags': {'maintenance': true, 'maintenanceMessage': '维护中'},
        'testEmails': true,
      });
      expect(s.registrationOpen, isFalse);
      expect(s.maintenance, isTrue);
      expect(belowMinVersion('2.1.7', '2.2.0'), isTrue);
      expect(belowMinVersion('2.2.0', '2.2.0'), isFalse);
      expect(belowMinVersion('bad', '2.2.0'), isFalse);
    });
  });

  group('VIP 订单状态机与控制器', () {
    test('状态迁移合法性', () {
      expect(PayOrderStatus.pending.canTransitionTo(PayOrderStatus.awaitingReview), isTrue);
      expect(PayOrderStatus.pending.canTransitionTo(PayOrderStatus.paid), isFalse);
      expect(PayOrderStatus.awaitingReview.canTransitionTo(PayOrderStatus.paid), isTrue);
      expect(PayOrderStatus.paid.canTransitionTo(PayOrderStatus.refunded), isTrue);
      expect(PayOrderStatus.rejected.canTransitionTo(PayOrderStatus.pending), isFalse);
      expect(validateReceipt(mime: 'image/gif', bytes: 10), isNotNull);
      expect(validateReceipt(mime: 'image/png', bytes: 6 * 1024 * 1024), isNotNull);
      expect(validateReceipt(mime: 'image/webp', bytes: 100), isNull);
    });
    test('fixture 解析 catalog/me，flag 只看服务器', () {
      final fixture = jsonDecode(
        File('test/fixtures/stage6_contract.json').readAsStringSync(),
      ) as Map<String, dynamic>;
      final catalog = VipCatalog.fromJson(
          Map<String, dynamic>.from(fixture['vipCatalog'] as Map));
      final me = VipMe.fromJson(
          Map<String, dynamic>.from(fixture['vipMe'] as Map));
      expect(catalog.purchaseEnabled, isTrue);
      expect(catalog.enabledMethods.single.id, 'wechat');
      expect(me.flag('vip_badge'), isTrue);
      expect(const VipMe(active: false).flag('vip_badge'), isFalse);
    });
    test('购买未开放不下单；下单与提交已付款以服务器状态为准', () async {
      final repo = _FakeVipRepo();
      final c = VipController(accountId: '1', repository: repo);
      expect(await c.createOrder(period: 'month', method: 'wechat'), isFalse);
      expect(repo.createCalls, 0);
      expect(await c.load(), isTrue);
      expect(await c.createOrder(period: 'month', method: 'wechat'), isTrue);
      expect(c.currentOrder!.status, PayOrderStatus.pending);
      expect(await c.submitPaid(), isTrue);
      expect(c.currentOrder!.status, PayOrderStatus.awaitingReview);
      expect(await c.submitPaid(), isFalse);
    });
  });

  group('推广订单', () {
    test('默认套餐/方式、开放订单识别、状态机、取消不支持', () async {
      final fixture = jsonDecode(
        File('test/fixtures/stage6_contract.json').readAsStringSync(),
      ) as Map<String, dynamic>;
      final catalog = BoostCatalog.fromJson(
          Map<String, dynamic>.from(fixture['boostCatalog'] as Map));
      expect(catalog.defaultPlanId, '2');
      expect(catalog.defaultMethodId, 'wechat');
      expect(BoostOrderStatus.awaitingReview.canTransitionTo(BoostOrderStatus.active), isTrue);
      expect(BoostOrderStatus.pending.canTransitionTo(BoostOrderStatus.active), isFalse);

      final repo = _FakeBoostRepo(catalog);
      final c = BoostController(accountId: '1', repository: repo);
      expect(await c.load('42'), isTrue);
      expect(c.currentOrder!.status, BoostOrderStatus.pending);
      expect(await c.submitPaid('9'), isTrue);
      expect(c.currentOrder!.status, BoostOrderStatus.awaitingReview);
      expect(await c.cancelOrder('9'), isFalse);
      expect(c.error, contains('不支持取消'));
    });
  });

  group('活动报名与投票规则', () {
    test('报名乐观 patch 失败回滚；满员/结束/本人不可报名', () async {
      final repo = _FakeActivitiesRepo();
      final c = ActivitiesController(
        accountId: '1',
        repository: repo,
        nowMs: () => 1000,
      );
      c.upsertActivity(const ActivityDto(
        id: 'a1',
        state: ActivityState.ongoing,
        count: 1,
        cap: 2,
      ));
      repo.failSignup = true;
      expect(await c.signup('a1'), isFalse);
      expect(c.activity('a1')!.joined, isFalse);
      expect(c.activity('a1')!.count, 1);
      repo.failSignup = false;
      expect(await c.signup('a1'), isTrue);
      expect(c.activity('a1')!.joined, isTrue);
      expect(c.activity('a1')!.count, 2);
      expect(await c.cancelSignup('a1'), isTrue);
      expect(c.activity('a1')!.joined, isFalse);
      c.upsertActivity(const ActivityDto(
          id: 'a2', state: ActivityState.ended, count: 0));
      expect(await c.signup('a2'), isFalse);
    });
    test('单选/多选/过期/已投校验与投票回包', () async {
      final repo = _FakeActivitiesRepo();
      final c = ActivitiesController(
        accountId: '1',
        repository: repo,
        nowMs: () => 1000,
      );
      c.upsertPoll(const PollDto(
        id: 'p1',
        options: [PollOption(id: '1'), PollOption(id: '2')],
      ));
      expect(await c.vote('p1', ['1', '2']), isFalse);
      expect(await c.vote('p1', ['9']), isFalse);
      expect(await c.vote('p1', ['1']), isTrue);
      expect(c.poll('p1')!.voted, isTrue);
      expect(await c.vote('p1', ['2']), isFalse);

      c.upsertPoll(const PollDto(
        id: 'p2',
        allowMultiple: true,
        closesAt: 500,
        options: [PollOption(id: '1')],
      ));
      expect(await c.vote('p2', ['1']), isFalse);
      expect(c.error, '投票已截止');

      c.upsertPoll(const PollDto(
        id: 'p3',
        allowMultiple: true,
        options: [PollOption(id: '1'), PollOption(id: '2')],
      ));
      c.togglePick('p3', '1');
      c.togglePick('p3', '2');
      c.togglePick('p3', '2');
      expect(c.picks('p3'), {'1'});
      expect(await c.vote('p3'), isTrue);
      expect(repo.lastVoteIds, ['1']);
      expect(canCreatePollOrActivity('official'), isTrue);
      expect(canCreatePollOrActivity(null), isFalse);
    });
  });

  group('公告与助手', () {
    test('公告 version 已读不再提示', () async {
      final c = AnnouncementController(
        repository: _FakeAnnouncementRepo(),
        seenStore: InMemoryAnnouncementSeenStore(),
      );
      await c.check();
      expect(c.pending!.version, 'v1');
      await c.acknowledge();
      expect(c.pending, isNull);
      await c.check();
      expect(c.pending, isNull);
    });
    test('助手历史上限、问题长度、私聊翻译拒绝', () async {
      final repo = _FakeAssistantRepo();
      final c = AssistantController(accountId: '1', repository: repo);
      expect(await c.ask('x' * 301), isFalse);
      for (var i = 0; i < 25; i++) {
        expect(await c.ask('问题$i'), isTrue);
      }
      expect(c.messages.length, assistantHistoryKeep);
      expect(repo.lastHistoryLength, lessThanOrEqualTo(assistantHistorySend));
      final rejected = await c.translate(
        'm:1',
        'secret',
        scene: TranslateScene.privateChat,
      );
      expect(rejected, isNull);
      expect(repo.translateCalls, 0);
      final ok = await c.translate('p:1', 'hello', scene: TranslateScene.post);
      expect(ok!.text, '你好');
      expect(truncateRunes('a' * 2001, 2000).length, 2000);
    });
  });

  group('设置偏好与天气', () {
    test('偏好读写、旧皮肤名迁移、skin 同步失败回滚、账号隔离', () async {
      final store = InMemorySettingsLocalStore();
      final repo = _FakeSettingsRepo();
      final a = SettingsController(
        accountId: '1',
        repository: repo,
        localStore: store,
      );
      final b = SettingsController(
        accountId: '2',
        repository: repo,
        localStore: store,
      );
      await a.load();
      await b.load();
      expect(await a.setSkin('facebook'), isTrue);
      expect(a.prefs.skin, 'social-blue');
      expect(b.prefs.skin, skinFallback);
      expect(await a.setLanguage(AppLanguage.en), isTrue);
      expect(await a.setUiSize(UiSize.lg), isTrue);
      expect(await a.setSound(false), isTrue);
      final reloaded = SettingsController(
        accountId: '1',
        repository: repo,
        localStore: store,
      );
      await reloaded.load();
      expect(reloaded.prefs.language, AppLanguage.en);
      expect(reloaded.prefs.uiSize, UiSize.lg);
      expect(reloaded.prefs.sound, isFalse);
      repo.fail = true;
      expect(await a.setSkin('glass'), isFalse);
      expect(a.prefs.skin, 'social-blue');
      await a.load(serverSkin: 'tiktok');
      expect(a.prefs.skin, 'pulse');
    });
    test('天气缓存、未配置不显示、每日已展示', () async {
      final repo = _FakeWeatherRepo();
      final c = SettingsWeatherController(
        accountId: '1',
        repository: repo,
        now: () => DateTime(2026, 12, 20, 9),
      );
      expect(await c.load(), isTrue);
      expect(await c.load(), isTrue);
      expect(repo.calls, 1);
      expect(c.shouldShowFeedCard, isTrue);
      c.markShownToday();
      expect(c.shouldShowFeedCard, isFalse);
      repo.configured = false;
      expect(await c.load(force: true), isTrue);
      expect(c.configured, isFalse);
      expect(c.shouldShowFeedCard, isFalse);
    });
  });
}

class _FakeVipRepo implements VipRepository {
  int createCalls = 0;
  @override
  Future<VipCatalog> fetchCatalog({CancelToken? cancel}) async =>
      const VipCatalog(
        purchaseEnabled: true,
        prices: [VipPrice(period: 'month', label: '月卡')],
        methods: [PayMethod(id: 'wechat', name: '微信支付')],
      );
  @override
  Future<VipMe> fetchMe({CancelToken? cancel}) async => const VipMe();
  @override
  Future<List<PayOrder>> fetchOrders({CancelToken? cancel}) async => const [];
  @override
  Future<PayOrder> createOrder({
    required String period,
    required String method,
  }) async {
    createCalls++;
    return const PayOrder(id: 'o1', code: 'C1', status: PayOrderStatus.pending);
  }

  @override
  Future<PayOrder> submitPaid(String orderId,
          {Map<String, dynamic>? receipt}) async =>
      const PayOrder(
          id: 'o1', code: 'C1', status: PayOrderStatus.awaitingReview);
  @override
  Future<PayOrder> fetchOrder(String orderId) async =>
      const PayOrder(id: 'o1', code: 'C1', status: PayOrderStatus.paid);
}

class _FakeBoostRepo implements BoostRepository {
  _FakeBoostRepo(this.catalog);
  final BoostCatalog catalog;
  @override
  Future<BoostCatalog> fetchCatalog({CancelToken? cancel}) async => catalog;
  @override
  Future<List<BoostOrder>> fetchOrders(String postId,
          {CancelToken? cancel}) async =>
      const [BoostOrder(id: '9', status: BoostOrderStatus.pending)];
  @override
  Future<BoostOrder> createOrder({
    required String postId,
    required String planId,
    required String method,
  }) async =>
      const BoostOrder(id: '10', status: BoostOrderStatus.pending);
  @override
  Future<BoostOrder> submitPaid(String orderId) async =>
      const BoostOrder(id: '9', status: BoostOrderStatus.awaitingReview);
}

class _FakeActivitiesRepo implements ActivitiesRepository {
  bool failSignup = false;
  List<String> lastVoteIds = const [];
  @override
  Future<ActivityDto> fetchActivity(String id, {CancelToken? cancel}) async =>
      ActivityDto(id: id, state: ActivityState.ongoing, mine: true);
  @override
  Future<List<ActivitySignup>> fetchSignups(String id,
          {CancelToken? cancel}) async =>
      const [];
  @override
  Future<ActivityDto> signup(String id) async {
    if (failSignup) throw Exception('mock fail');
    return ActivityDto(
        id: id, state: ActivityState.ongoing, joined: true, count: 2, cap: 2);
  }

  @override
  Future<ActivityDto> cancelSignup(String id) async => ActivityDto(
      id: id, state: ActivityState.ongoing, joined: false, count: 1, cap: 2);
  @override
  Future<PollDto> vote(String pollId, List<String> optionIds,
      {required bool allowMultiple}) async {
    lastVoteIds = optionIds;
    return PollDto(
      id: pollId,
      allowMultiple: allowMultiple,
      voted: true,
      options: const [PollOption(id: '1', voted: true), PollOption(id: '2')],
    );
  }
}

class _FakeAnnouncementRepo implements AnnouncementRepository {
  @override
  Future<Announcement?> fetchCurrent() async =>
      const Announcement(version: 'v1', title: '公告', body: '内容');
}

class _FakeAssistantRepo implements AssistantRepository {
  int translateCalls = 0;
  int lastHistoryLength = 0;
  @override
  Future<AssistantMessage> ask({
    required String question,
    required List<AssistantMessage> history,
    required String lang,
  }) async {
    lastHistoryLength = history.length;
    return const AssistantMessage(role: 'assistant', text: '回答');
  }

  @override
  Future<List<AssistantFaqItem>> fetchFaq({String lang = 'zh'}) async =>
      const [AssistantFaqItem(question: 'q', answer: 'a')];
  @override
  Future<TranslateResult> translate(
    String text, {
    required TranslateScene scene,
    String? to,
  }) async {
    if (scene == TranslateScene.privateChat) {
      throw const PrivateChatTranslateRejected();
    }
    translateCalls++;
    return const TranslateResult(text: '你好', to: 'zh');
  }
}

class _FakeSettingsRepo implements SettingsRepository {
  bool fail = false;
  @override
  Future<void> syncSkin(String skin) async {
    if (fail) throw Exception('mock fail');
  }
}

class _FakeWeatherRepo implements SettingsWeatherRepository {
  int calls = 0;
  bool configured = true;
  @override
  Future<WeatherSnapshot> fetch({WeatherPlace? place, CancelToken? cancel}) async {
    calls++;
    return WeatherSnapshot(
      configured: configured,
      place: const WeatherPlace(name: '曲阜'),
    );
  }

  @override
  Future<WeatherSnapshot> searchCity(String query,
          {CancelToken? cancel}) async =>
      const WeatherSnapshot(configured: true);
}
