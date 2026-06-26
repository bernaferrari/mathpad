import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../database/database.dart';

final databaseProvider = Provider<AppDatabase>((ref) {
  return AppDatabase();
});

final documentsProvider = FutureProvider<List<Document>>((ref) async {
  final db = ref.watch(databaseProvider);
  return db.getAllDocuments();
});
