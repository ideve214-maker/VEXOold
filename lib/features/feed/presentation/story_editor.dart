import 'package:flutter/material.dart';
import '../../../core/cd/cd_binding.dart';
import '../../composer/presentation/compose_page.dart';

class StoryEditor extends StatelessWidget {
  const StoryEditor({super.key, required this.binding});
  final CdBinding binding;
  @override
  Widget build(BuildContext context) =>
      ComposePage(binding: binding, story: true);
}
