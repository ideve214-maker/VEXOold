import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/media/media_grid.dart';
import '../../../core/media/media_repository.dart';
import '../../../core/theme/vexo_theme.dart';
import '../data/post_dto.dart';

/// C/D 展示用转帖引用描述符（合并适配：数据源为 A/B 真实 RepostRef）。
class CdRepostRef {
  const CdRepostRef(this.id, this.deleted, this.embedded);
  final String id;
  final bool deleted;
  final PostDto? embedded;
  static CdRepostRef? of(PostDto post, CdBinding binding) {
    final raw = post.repostOf;
    if (raw == null || raw.id.isEmpty) return null;
    return CdRepostRef(raw.id, raw.deleted, raw.embedded);
  }
}

class RepostEmbed extends StatelessWidget {
  const RepostEmbed({
    super.key,
    required this.binding,
    required this.reference,
    required this.onOpen,
  });
  final CdBinding binding;
  final CdRepostRef reference;
  final void Function(String) onOpen;
  static double extent(
    CdRepostRef ref,
    CdBinding binding,
    double width,
    double viewport,
    double scale,
  ) {
    if (ref.deleted) return 48 * scale;
    final p = binding.postOf(ref.id) ?? ref.embedded;
    if (p == null) return 48 * scale;
    final media = MediaRef.list(p.media);
    return 40 * scale +
        64 * scale +
        (media.isEmpty ? 0 : MediaGrid.heightFor(media, width - 24, viewport)) +
        16;
  }

  @override
  Widget build(BuildContext context) {
    final p = binding.postOf(reference.id) ?? reference.embedded;
    return Material(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: const BorderSide(color: VexoColors.line),
      ),
      clipBehavior: Clip.antiAlias,
      color: VexoColors.surface,
      child: InkWell(
        onTap: reference.deleted ? null : () => onOpen(reference.id),
        child: Padding(
          padding: const EdgeInsets.all(10),
          child: reference.deleted
              ? Center(child: Text(tr('原帖已删除')))
              : p == null
              ? Center(child: Text(tr('查看原帖')))
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${authorName(p)}  ${timeLabel(p.createdAt)}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    Text(
                      p.text,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (MediaRef.list(p.media).isNotEmpty)
                      Expanded(
                        child: MediaGrid(
                          repository: binding.media,
                          media: MediaRef.list(p.media),
                        ),
                      ),
                  ],
                ),
        ),
      ),
    );
  }
}
