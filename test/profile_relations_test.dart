import 'package:client/core/network/api_client.dart';
import 'package:client/core/network/authenticated_client.dart';
import 'package:client/features/profile/data/profile_dto.dart';
import 'package:client/features/profile/data/profile_repository.dart';
import 'package:client/features/profile/state/profile_controller.dart';
import 'package:client/features/relations/data/relations_dto.dart';
import 'package:client/features/relations/data/relations_repository.dart';
import 'package:client/features/relations/state/relations_controller.dart';
import 'package:flutter_test/flutter_test.dart';

import 'feed_fakes.dart';

// fixtures 说明：以下 mock 均按旧源码实际读取的字段手工构造
// （17_acct applyUser / 19_feed rememberAuthor / 24_friends /
// 25_safety / 13_vip），不是生产服务器真实响应，不含真实 token。

AuthenticatedClient clientWith(FakeTransport transport) => AuthenticatedClient(
  transport.call,
  AuthSessionBinding(bearerOf: () => 'test-token'),
  sleeper: (_) async {},
);

Map<String, dynamic> meJson() => {
  'user': {
    'id': 1,
    'username': 'me_user',
    'vip': true,
    'profile': {
      'displayName': '我自己',
      'bio': '简介',
      'gender': 'female',
      'birthday': '2000-01-01',
      'avatar': {'letter': '我', 'color': '#2F6F5E', 'image': '/a.png'},
      'cover': '/cover.png',
    },
  },
};

Map<String, dynamic> otherJson({
  bool ai = false,
  String? badge,
  bool vip = false,
  bool risky = false,
}) => {
  'user': {
    'id': 2,
    'username': 'other',
    'displayName': '别人',
    'vip': vip,
    'badge': ?badge,
    'ai': ai,
    'risky': risky,
    'avatar': {'letter': '别', 'color': '#243044'},
    'cover': '/c2.png',
  },
};

void main() {
  group('ProfileDto 解析', () {
    test('自己：嵌套 profile 形态，字段齐全', () {
      final me = ProfileDto.fromUserJson(
        Map<String, dynamic>.from(meJson()['user'] as Map),
      );
      expect(me.id, '1');
      expect(me.displayName, '我自己');
      expect(me.bio, '简介');
      expect(me.avatarImage, '/a.png');
      expect(me.cover, '/cover.png');
      expect(me.vip, isTrue);
      expect(me.isInternal, isFalse);
      expect(me.officialInternalLabel, isNull);
    });

    test('他人/AI/VIP/风险：扁平形态，内部标签只认 badge=internal', () {
      final aiOnly = ProfileDto.fromUserJson(
        Map<String, dynamic>.from(otherJson(ai: true)['user'] as Map),
      );
      expect(aiOnly.isInternal, isTrue);
      // ai=true 但 badge 非 internal：无「官方内部账号」标签（既有语义）。
      expect(aiOnly.officialInternalLabel, isNull);

      final internal = ProfileDto.fromUserJson(
        Map<String, dynamic>.from(
          otherJson(ai: true, badge: 'internal', vip: true)['user'] as Map,
        ),
      );
      expect(internal.officialInternalLabel, '官方内部账号');
      expect(internal.vip, isTrue);

      final risky = ProfileDto.fromUserJson(
        Map<String, dynamic>.from(otherJson(risky: true)['user'] as Map),
      );
      expect(risky.riskLabel, contains('多人举报'));
    });

    test('VipStatusDto：flag 需 active+enabled，收藏额度取 value', () {
      final vip = VipStatusDto.fromJson({
        'vip': {'active': true},
        'entitlements': {
          'vip_badge': {'enabled': true},
          'profile_decoration': {'enabled': false},
          'personal_saved_items_plus': {'value': 200},
        },
      });
      expect(vip.badgeOn, isTrue);
      expect(vip.decorationOn, isFalse);
      expect(vip.savedItemsLimit, 200);
      final expired = VipStatusDto.fromJson({
        'vip': {'active': false},
        'entitlements': {
          'vip_badge': {'enabled': true},
        },
      });
      expect(expired.badgeOn, isFalse);
    });
  });

  group('ProfileRepository 契约', () {
    test('fetchMe / fetchUser 路径与 hidden 形态', () async {
      final transport = FakeTransport([
        ApiReply(200, meJson()),
        ApiReply(200, otherJson()),
        const ApiReply(404, {
          'error': {'code': 'NOT_FOUND', 'message': '找不到该用户'},
        }),
      ]);
      final repo = HttpProfileRepository(clientWith(transport));
      expect((await repo.fetchMe()).id, '1');
      expect((await repo.fetchUser('2')).displayName, '别人');
      final hidden = await repo.fetchUser('3');
      expect(hidden.hidden, isTrue);
      expect(hidden.hiddenCode, 'NOT_FOUND');
      expect(transport.calls.map((c) => c.path), [
        '/api/me',
        '/api/users/2',
        '/api/users/3',
      ]);
      expect(transport.calls.every((c) => c.bearer == 'test-token'), isTrue);
    });

    test('编辑资料/外观/vip 路径与 body', () async {
      final transport = FakeTransport([
        ApiReply(200, meJson()),
        const ApiReply(200, {'profile': {}}),
        const ApiReply(200, {
          'vip': {'active': true},
          'entitlements': {},
        }),
      ]);
      final repo = HttpProfileRepository(clientWith(transport));
      await repo.updateProfile(
        const EditProfileInput(displayName: '新名', bio: '新简介'),
      );
      expect(transport.calls[0].path, '/api/me/profile');
      final body = transport.calls[0].body as Map;
      expect(body['displayName'], '新名');
      expect((body['avatar'] as Map)['kind'], 'color');
      expect(await repo.updateLook(const LookInput(cover: '')), isNull);
      expect(transport.calls[1].path, '/api/me/look');
      expect((await repo.fetchVipMe()).active, isTrue);
      expect(transport.calls[2].path, '/api/vip/me');
    });
  });

  group('ProfileController 关注乐观/回滚/计数', () {
    Future<({ProfileController profile, FakeTransport transport})> setup(
      List<Object> replies,
    ) async {
      final transport = FakeTransport(replies);
      final client = clientWith(transport);
      final relations = HttpRelationsRepository(client);
      final profile = ProfileController(
        accountId: '1',
        repository: HttpProfileRepository(client),
        followGateway: relations,
        fetchFollows: (kind, {userId}) =>
            relations.fetchFollows(kind, userId: userId),
      );
      profile.upsert(
        const ProfileDto(
          id: '1',
          counts: ProfileCounts(following: 10, followers: 5),
        ),
      );
      profile.upsert(
        const ProfileDto(
          id: '2',
          followedByMe: false,
          counts: ProfileCounts(following: 3, followers: 100),
        ),
      );
      return (profile: profile, transport: transport);
    }

    test('关注成功：双方计数同步增，服务器粉丝数校准', () async {
      final s = await setup([
        const ApiReply(200, {'following': true}),
        const ApiReply(200, {'users': [], 'followerCount': 101}),
      ]);
      expect(await s.profile.setFollowing('2', true), isTrue);
      expect(s.profile.profileOf('2')!.followedByMe, isTrue);
      expect(s.profile.profileOf('2')!.counts.followers, 101);
      expect(s.profile.myProfile!.counts.following, 11);
      expect(s.transport.calls[0].path, '/api/follows');
      expect((s.transport.calls[0].body as Map)['userId'], 2);
    });

    test('关注失败：计数与状态回滚快照', () async {
      final s = await setup([
        const ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
      ]);
      expect(await s.profile.setFollowing('2', true), isFalse);
      expect(s.profile.profileOf('2')!.followedByMe, isFalse);
      expect(s.profile.profileOf('2')!.counts.followers, 100);
      expect(s.profile.myProfile!.counts.following, 10);
    });

    test('服务器 following 与乐观不一致时纠正', () async {
      final s = await setup([
        const ApiReply(200, {'following': false}),
        const ApiReply(200, {'users': [], 'followerCount': 100}),
      ]);
      expect(await s.profile.setFollowing('2', true), isTrue);
      expect(s.profile.profileOf('2')!.followedByMe, isFalse);
      expect(s.profile.myProfile!.counts.following, 10);
    });

    test('拉黑状态下拒绝关注；对自己拒绝', () async {
      final s = await setup([]);
      s.profile.applyBlockState('2', blocked: true);
      expect(s.profile.profileOf('2')!.blockedByMe, isTrue);
      expect(await s.profile.setFollowing('2', true), isFalse);
      expect(await s.profile.setFollowing('1', true), isFalse);
      expect(s.transport.calls, isEmpty);
    });

    test('账号隔离：不同 accountId 实例资料不串', () async {
      final a = await setup([]);
      final transportB = FakeTransport([]);
      final clientB = clientWith(transportB);
      final relationsB = HttpRelationsRepository(clientB);
      final profileB = ProfileController(
        accountId: '9',
        repository: HttpProfileRepository(clientB),
        followGateway: relationsB,
      );
      expect(a.profile.myProfile!.id, '1');
      expect(profileB.myProfile, isNull);
      expect(profileB.profileOf('2'), isNull);
    });
  });

  group('RelationsController 好友申请流/拉黑', () {
    Future<({RelationsController relations, FakeTransport transport})> setup(
      List<Object> replies,
    ) async {
      final transport = FakeTransport(replies);
      final client = clientWith(transport);
      final relationsRepo = HttpRelationsRepository(client);
      final profile = ProfileController(
        accountId: '1',
        repository: HttpProfileRepository(client),
        followGateway: relationsRepo,
      );
      profile.upsert(const ProfileDto(id: '2', followedByMe: true));
      final relations = RelationsController(
        accountId: '1',
        repository: relationsRepo,
        profileController: profile,
      );
      return (relations: relations, transport: transport);
    }

    test('加载好友+申请，状态判定正确', () async {
      final s = await setup([
        const ApiReply(200, {
          'friends': [
            {
              'userId': 2,
              'user': {'id': 2, 'displayName': '好友甲', 'username': 'a'},
            },
          ],
        }),
        const ApiReply(200, {
          'incoming': [
            {'userId': 3, 'mutualFriends': 2},
          ],
          'outgoing': [
            {'userId': 4},
          ],
        }),
      ]);
      expect(await s.relations.loadFriends(), isTrue);
      expect(s.relations.friendStatusOf('2'), FriendStatus.accepted);
      expect(s.relations.friendStatusOf('3'), FriendStatus.incoming);
      expect(s.relations.friendStatusOf('4'), FriendStatus.outgoing);
      expect(s.relations.friendStatusOf('5'), FriendStatus.none);
      expect(s.relations.pendingRequestCount, 1);
      expect(s.relations.incoming.first.mutualFriends, 2);
    });

    test('申请→撤回、接受、拒绝、删除 本地迁移', () async {
      final s = await setup([
        const ApiReply(200, {
          'friends': [
            {'userId': 2},
          ],
        }),
        const ApiReply(200, {
          'incoming': [
            {'userId': 3},
          ],
          'outgoing': [],
        }),
        const ApiReply(200, {}), // request 5
        const ApiReply(200, {}), // cancel 5
        const ApiReply(200, {}), // accept 3
        const ApiReply(200, {}), // remove 2
      ]);
      await s.relations.loadFriends();
      expect(await s.relations.friendAction(FriendAction.request, '5'), isTrue);
      expect(s.relations.friendStatusOf('5'), FriendStatus.outgoing);
      expect(await s.relations.friendAction(FriendAction.cancel, '5'), isTrue);
      expect(s.relations.friendStatusOf('5'), FriendStatus.none);
      expect(await s.relations.friendAction(FriendAction.accept, '3'), isTrue);
      expect(s.relations.friendStatusOf('3'), FriendStatus.accepted);
      expect(await s.relations.friendAction(FriendAction.remove, '2'), isTrue);
      expect(s.relations.friendStatusOf('2'), FriendStatus.none);
      expect(s.transport.calls.map((c) => c.path).skip(2), [
        '/api/friends/request',
        '/api/friends/cancel',
        '/api/friends/accept',
        '/api/friends/remove',
      ]);
    });

    test('好友动作失败不动本地列表', () async {
      final s = await setup([
        const ApiReply(200, {'friends': []}),
        const ApiReply(200, {
          'incoming': [
            {'userId': 3},
          ],
          'outgoing': [],
        }),
        const ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
      ]);
      await s.relations.loadFriends();
      expect(await s.relations.friendAction(FriendAction.accept, '3'), isFalse);
      expect(s.relations.friendStatusOf('3'), FriendStatus.incoming);
    });

    test('拉黑连带解除好友/关注并同步资料；解除恢复', () async {
      final s = await setup([
        const ApiReply(200, {
          'users': [
            {'id': 2, 'displayName': '别人', 'followedByMe': true},
          ],
          'followingCount': 1,
          'followerCount': 0,
        }),
        const ApiReply(200, {
          'friends': [
            {'userId': 2},
          ],
        }),
        const ApiReply(200, {'incoming': [], 'outgoing': []}),
        const ApiReply(200, {}), // block
        const ApiReply(200, {}), // unblock
      ]);
      await s.relations.loadMyFollowing();
      await s.relations.loadFriends();
      expect(s.relations.isFollowing('2'), isTrue);
      expect(await s.relations.block('2'), isTrue);
      expect(s.relations.isBlocked('2'), isTrue);
      expect(s.relations.isFollowing('2'), isFalse);
      expect(s.relations.friendStatusOf('2'), FriendStatus.none);
      expect(await s.relations.unblock('2'), isTrue);
      expect(s.relations.isBlocked('2'), isFalse);
      expect(s.transport.calls[3].path, '/api/blocks');
      expect(s.transport.calls[4].path, '/api/blocks/remove');
    });

    test('关注列表解析 followedByMe 与计数', () async {
      final transport = FakeTransport([
        const ApiReply(200, {
          'users': [
            {'id': 2, 'displayName': '别人', 'followedByMe': true},
            {'id': 3, 'displayName': '路人', 'followedByMe': false},
          ],
          'followingCount': 9,
          'followerCount': 8,
        }),
      ]);
      final repo = HttpRelationsRepository(clientWith(transport));
      final result = await repo.fetchFollows(FollowKind.followers, userId: '2');
      expect(result.entries.length, 2);
      expect(result.entries.first.followedByMe, isTrue);
      expect(result.followerCount, 8);
      expect(transport.calls.single.query, {'kind': 'followers', 'user': '2'});
    });
  });
}
