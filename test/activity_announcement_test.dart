import 'package:client/features/activities/activity_cards.dart';
import 'package:client/features/activities/data/activities_dto.dart';
import 'package:client/features/composer/data/compose_draft_store.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('投票卡高度随选项与多选提交钮变化', () {
    const single = PollDto(id: 'p', options: [PollOption(id: '1'), PollOption(id: '2')]);
    const multi = PollDto(id: 'p', allowMultiple: true, options: [PollOption(id: '1'), PollOption(id: '2')]);
    expect(pollCardHeight(multi, 1) - pollCardHeight(single, 1), 52);
    expect(activityCardHeight(1), 104);
  });

  test('草稿 poll/activity 往返', () {
    final draft = ComposeDraft(poll: {'question': 'q', 'options': ['a', 'b']});
    final restored = ComposeDraft.fromJson(draft.toJson());
    expect(restored.poll!['question'], 'q');
    expect(restored.activity, isNull);
  });

  testWidgets('帖子投票卡呈现问题选项与结果', (tester) async {
    await tester.pumpWidget(const ProviderScope(
      child: MaterialApp(
        home: Scaffold(
          body: PollCardView(
            poll: PollDto(
              id: 'p1',
              question: '去哪',
              voted: true,
              totalVotes: 4,
              options: [
                PollOption(id: '1', text: '海边', votes: 3, voted: true),
                PollOption(id: '2', text: '山里', votes: 1),
              ],
            ),
          ),
        ),
      ),
    ));
    await tester.pump();
    expect(find.text('去哪'), findsOneWidget);
    expect(find.text('海边'), findsOneWidget);
    expect(find.text('75%'), findsOneWidget);
  });

  testWidgets('活动卡呈现标题报名数', (tester) async {
    await tester.pumpWidget(const ProviderScope(
      child: MaterialApp(
        home: Scaffold(
          body: ActivityCardView(
            activity: ActivityDto(id: 'a1', title: '摄影漫步', count: 3, cap: 10, online: true),
          ),
        ),
      ),
    ));
    await tester.pump();
    expect(find.text('摄影漫步'), findsOneWidget);
    expect(find.textContaining('3 / 10 人报名'), findsOneWidget);
  });
}
