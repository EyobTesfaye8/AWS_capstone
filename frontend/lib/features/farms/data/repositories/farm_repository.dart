import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/network/pagination_meta.dart';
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

  Future<List<FarmModel>> fetchFarms({
    String? region,
    String? cropType,
  }) async {
    final result = await fetchFarmsPage(
      page: 1,
      limit: 100,
      region: region,
      cropType: cropType,
    );
    return result.items;
  }

  Future<PaginatedResult<FarmModel>> fetchFarmsPage({
    int page = 1,
    int limit = 20,
    String? region,
    String? cropType,
  }) async {
    if (config.demoMode) {
      final demo = initialDemoFarms();
      return PaginatedResult(
        items: demo,
        pagination: PaginationMeta(
          page: 1,
          limit: demo.length,
          total: demo.length,
          totalPages: 1,
        ),
      );
    }
    final response = await apiClient.get(
      ApiEndpoints.farms,
      queryParameters: {
        'page': page,
        'limit': limit,
        if (region != null && region.trim().isNotEmpty)
          'region': region.trim().toLowerCase(),
        if (cropType != null && cropType.trim().isNotEmpty)
          'crop_type': cropType.trim().toLowerCase(),
      },
    );
    final raw = response['data'];
    final items = raw is List
        ? raw.whereType<Map<String, dynamic>>().map(FarmModel.fromJson).toList()
        : const <FarmModel>[];
    final pagination = PaginationMeta.fromJson(
      response['pagination'] as Map<String, dynamic>?,
    );
    return PaginatedResult(items: items, pagination: pagination);
  }

  Future<FarmModel> fetchFarmById(String farmId) async {
    if (config.demoMode) {
      for (final f in initialDemoFarms()) {
        if (f.id == farmId) return f;
      }
    }
    final response = await apiClient.get(ApiEndpoints.farmById(farmId));
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return FarmModel.fromJson(data);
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
