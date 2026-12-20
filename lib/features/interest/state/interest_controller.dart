import 'package:flutter/foundation.dart';
import '../../../core/cd/cd_binding.dart';
import '../data/interest_repository.dart';

class InterestController extends ChangeNotifier {
  InterestController(this.binding, {InterestRepository? repository})
    : repository = repository ?? InterestRepository(binding.api);
  final CdBinding binding;
  final InterestRepository repository;
  Interests? preferences;
  bool busy = false, _disposed = false;
  String? error;
  void _emit() {
    if (!_disposed) notifyListeners();
  }

  Future<void> load() async {
    if (busy) return;
    busy = true;
    error = null;
    _emit();
    try {
      final p = await repository.load();
      if (binding.api.active) preferences = p;
    } catch (_) {
      error = '兴趣偏好加载失败';
    } finally {
      busy = false;
      _emit();
    }
  }

  Future<bool> save(Interests value) async {
    if (busy) return false;
    busy = true;
    error = null;
    _emit();
    try {
      final result = await repository.save(value.toJson());
      if (!binding.api.active || repository.supported == false) return false;
      preferences = result ?? value;
      return true;
    } catch (_) {
      error = '保存失败';
      return false;
    } finally {
      busy = false;
      _emit();
    }
  }

  Future<bool> skip() async {
    if (busy) return false;
    busy = true;
    _emit();
    try {
      await repository.save({'onboarded': true});
      if (!binding.api.active || repository.supported == false) return false;
      return true;
    } catch (_) {
      error = '保存失败';
      return false;
    } finally {
      busy = false;
      _emit();
    }
  }

  Future<bool> hide(String id, InterestReason reason) async {
    if (busy) return false;
    busy = true;
    error = null;
    _emit();
    try {
      final result = await repository.hide(id, reason);
      if (!binding.api.active) return false;
      if (result != null) preferences = result;
      // Only A/B may update the feed membership or filtered source/category.
      if (binding.onInterestHidden != null) {
        binding.onInterestHidden!(id, reason.name);
      } else if (reason == InterestReason.post) {
        binding.removeFromFeed?.call(id);
      }
      return true;
    } catch (_) {
      error = '反馈提交失败';
      return false;
    } finally {
      busy = false;
      _emit();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
