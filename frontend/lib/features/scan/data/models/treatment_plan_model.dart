class TreatmentPlanModel {
  const TreatmentPlanModel({
    required this.diagnosisSummary,
    this.treatmentSteps = const [],
    this.dosageAndTiming,
    this.preventiveMeasures = const [],
    this.uncertaintyNotice,
    this.withheldReason,
  });

  final String diagnosisSummary;
  final List<String> treatmentSteps;
  final String? dosageAndTiming;
  final List<String> preventiveMeasures;
  final String? uncertaintyNotice;
  final String? withheldReason;

  factory TreatmentPlanModel.fromJson(Map<String, dynamic> json) {
    List<String> toStringList(dynamic value) {
      if (value is List) {
        return value.map((e) => e.toString()).toList();
      }
      return const [];
    }

    String? cleanOptional(dynamic val) {
      if (val == null) return null;
      final str = val.toString().trim();
      if (str.isEmpty || str.toLowerCase() == 'null') return null;
      return str;
    }

    return TreatmentPlanModel(
      diagnosisSummary: json['diagnosis_summary']?.toString() ?? '',
      treatmentSteps: toStringList(json['treatment_steps']),
      dosageAndTiming: cleanOptional(json['dosage_and_timing']),
      preventiveMeasures: toStringList(json['preventive_measures']),
      uncertaintyNotice: cleanOptional(json['uncertainty_notice']),
      withheldReason: cleanOptional(json['withheld_reason']),
    );
  }
}
