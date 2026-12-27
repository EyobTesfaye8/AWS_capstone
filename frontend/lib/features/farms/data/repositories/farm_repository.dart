import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_client.dart';
import '../models/farm_model.dart';

class FarmRepository {
  FarmRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  static List<FarmModel> initialDemoFarms() {
    final now = DateTime.now();
    return [
      FarmModel(
        id: 'demo-farm-1',
        userId: 'demo-farmer-1',
        farmName: 'Green Valley Farm',
        region: 'nashik, maharashtra',
        latitude: 19.9975,
        longitude: 73.7898,
        cropType: 'tomato',
        plantingStage: 'vegetative',
        createdAt: now.subtract(const Duration(days: 42)),
        updatedAt: now.subtract(const Duration(days: 2)),
        isDemo: true,
      ),
      FarmModel(
        id: 'demo-farm-2',
        userId: 'demo-farmer-1',
        farmName: 'Riverbend Farm',
        region: 'pune, maharashtra',
        latitude: 18.5204,
        longitude: 73.8567,
        cropType: 'maize',
        plantingStage: 'seedling',
        createdAt: now.subtract(const Duration(days: 25)),
        updatedAt: now.subtract(const Duration(days: 4)),
        isDemo: true,
      ),
    ];
  }

  Future<List<FarmModel>> fetchFarms() async {
    if (config.demoMode) {
      return initialDemoFarms();
    }
    final response = await apiClient.get(
      ApiEndpoints.farms,
      queryParameters: {'page': 1, 'limit': 100},
    );
    final raw = response['data'];
    if (raw is List) {
      return raw
          .whereType<Map<String, dynamic>>()
          .map(FarmModel.fromJson)
          .toList();
    }
    return const [];
  }

  Future<FarmModel> createFarm(FarmModel farm) async {
    if (config.demoMode) {
      final now = DateTime.now();
      return FarmModel(
        id: 'demo-farm-${now.microsecondsSinceEpoch}',
        userId: 'demo-farmer-1',
        farmName: farm.farmName,
        region: farm.region.toLowerCase(),
        latitude: farm.latitude,
        longitude: farm.longitude,
        cropType: farm.cropType.toLowerCase(),
        plantingStage: farm.plantingStage,
        createdAt: now,
        updatedAt: now,
        isDemo: true,
      );
    }
    final response = await apiClient.post(
      ApiEndpoints.farms,
      data: farm.toCreatePayload(),
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return FarmModel.fromJson(data);
  }

  Future<FarmModel> updateFarm(FarmModel farm) async {
    if (config.demoMode) {
      return farm.copyWith(updatedAt: DateTime.now());
    }
    final response = await apiClient.patch(
      ApiEndpoints.farmById(farm.id),
      data: farm.toCreatePayload(),
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return FarmModel.fromJson(data);
  }

  Future<void> deleteFarm(String farmId) async {
    if (config.demoMode) return;
    await apiClient.delete(ApiEndpoints.farmById(farmId));
  }
}
