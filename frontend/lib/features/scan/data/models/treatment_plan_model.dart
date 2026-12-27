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

    return TreatmentPlanModel(
      diagnosisSummary: json['diagnosis_summary']?.toString() ?? '',
      treatmentSteps: toStringList(json['treatment_steps']),
      dosageAndTiming: json['dosage_and_timing']?.toString(),
      preventiveMeasures: toStringList(json['preventive_measures']),
      uncertaintyNotice: json['uncertainty_notice']?.toString(),
      withheldReason: json['withheld_reason']?.toString(),
    );
  }
}
