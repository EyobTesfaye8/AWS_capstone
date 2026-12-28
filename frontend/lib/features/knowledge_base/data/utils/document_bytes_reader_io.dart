import 'dart:io';
import 'dart:typed_data';

Future<Uint8List?> readDocumentBytesFromPath(String path) async {
  final file = File(path.trim());
  if (!await file.exists()) return null;
  return file.readAsBytes();
}
