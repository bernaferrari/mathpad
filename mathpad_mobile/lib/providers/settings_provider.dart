import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

// Theme Mode Provider
final themeModeProvider = StateProvider<ThemeMode>((ref) => ThemeMode.system);

// Font Scale Provider (1.0 = normal)
final fontScaleProvider = StateProvider<double>((ref) => 1.0);
