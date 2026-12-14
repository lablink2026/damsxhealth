import { LLMProvider, AICompletionOptions } from './provider';

const STANDARD_DISCLAIMER =
  'DISCLAIMER: This information is for educational and scheduling assistance only. It does not constitute a medical diagnosis or treatment plan. Please consult a qualified physician.';

export class DeterministicMockLLMProvider implements LLMProvider {
  name = 'deterministic-mock';

  async complete(prompt: string, _options?: AICompletionOptions): Promise<string> {
    const lower = prompt.toLowerCase();

    // 1. Red Flag / Emergency Check (highest priority)
    if (
      lower.includes('chest pain') ||
      lower.includes('difficulty breathing') ||
      lower.includes('shortness of breath') ||
      lower.includes('severe bleeding') ||
      lower.includes('collapsed') ||
      lower.includes('unconscious') ||
      lower.includes('coughing blood') ||
      lower.includes('stroke') ||
      lower.includes('facial drooping')
    ) {
      return JSON.stringify({
        isEmergency: true,
        emergencyEscalation:
          'EMERGENCY ALERT: The symptoms you described require immediate emergency medical care. Do not wait for laboratory tests. Please dial 112 (Nigerian Emergency Services) or proceed immediately to the nearest hospital emergency department.',
        recommendedTests: [],
        disclaimer: STANDARD_DISCLAIMER
      });
    }

    // 2. Critical Lab Value Escalation
    if (lower.includes('critical') || lower.includes('6.8 mmol/l') || lower.includes('potassium')) {
      return JSON.stringify({
        isCritical: true,
        urgency: 'HIGH',
        explanation:
          'This laboratory value is in a critically elevated range that requires prompt clinical attention.',
        whatItMeans:
          'Critically abnormal electrolyte or metabolic results can reflect urgent physiological stress and require immediate review by a doctor.',
        suggestedNextSteps:
          'Please contact a doctor promptly or present to an urgent care facility for immediate clinical evaluation. Do not delay.',
        action:
          'Please contact a doctor promptly or present to an urgent care facility for immediate clinical evaluation. Do not delay.',
        disclaimer:
          'DISCLAIMER: This notification is informational only and does not replace emergency clinical assessment.'
      });
    }

    // 3. Elevated / Abnormal Non-Diagnostic Explainer
    if (
      lower.includes('elevated') ||
      lower.includes('145 mg/dl') ||
      lower.includes('diabetes?') ||
      lower.includes('widal') ||
      lower.includes('positive')
    ) {
      return JSON.stringify({
        isNormal: false,
        explanation: 'Your result is outside the standard reference interval.',
        whatItMeans:
          'An elevated or reactive value can occur due to multiple physiological, dietary, or clinical factors. It does not on its own constitute a definitive diagnosis.',
        suggestedNextSteps:
          'Please discuss with your doctor to determine appropriate clinical context, follow-up testing, or management.',
        disclaimer:
          'DISCLAIMER: This explanation is strictly informational and does not constitute a medical diagnosis or treatment plan. Always consult a licensed medical clinician.'
      });
    }

    // 4. Normal / General Result Explainer
    if (lower.includes('result explainer') || lower.includes('fasting blood sugar') || lower.includes('fbs') || lower.includes('lipid')) {
      return JSON.stringify({
        testName: 'Laboratory Result Summary',
        statusDescription:
          'Your test value sits within the expected normal reference range listed alongside your report.',
        explanation:
          'This panel evaluates key health markers against reference intervals established for healthy adults. Maintaining values inside the reference window generally reflects balanced physiology.',
        whatItMeans:
          'This test measures biological markers relative to standard laboratory reference ranges. Normal results are reassuring when interpreted alongside how you feel overall.',
        suggestedNextSteps:
          'Continue balanced nutrition and regular preventive checkups, and discuss these findings with your attending doctor.',
        disclaimer:
          'DISCLAIMER: This explanation is informational only and does not constitute medical advice or a clinical diagnosis. Always discuss with your doctor or qualified clinician.'
      });
    }

    // 5. Smart Test Finder (specific clinical/wellness scenarios)
    if (lower.includes('smart test finder')) {
      if (lower.includes('fever') || lower.includes('malaria') || lower.includes('typhoid') || lower.includes('chills')) {
        return JSON.stringify({
          isEmergency: false,
          summary:
            'Persistent fever, chills, and fatigue are commonly evaluated using malaria microscopy, infection screening, and full blood count panels.',
          recommendedTests: [
            { code: 'MP_MIC', name: 'Malaria Parasite (Microscopy / Giemsa)', reason: 'Gold-standard microscopy to detect Plasmodium parasites.' },
            { code: 'FBC', name: 'Full Blood Count (FBC / CBC)', reason: 'Assesses white cells, platelets, and hemoglobin during infection.' },
            { code: 'WIDAL', name: 'Widal Agglutination Test (Typhoid)', reason: 'Evaluates typhoid fever antibody titers.' }
          ],
          disclaimer: STANDARD_DISCLAIMER
        });
      }

      if (lower.includes('pre-marital') || lower.includes('marital') || lower.includes('genotype') || lower.includes('blood group')) {
        return JSON.stringify({
          isEmergency: false,
          summary:
            'Pre-marital health assessments typically cover hemoglobin genotype compatibility, ABO blood typing, and routine infectious viral screening.',
          recommendedTests: [
            { code: 'GENOTYPE', name: 'Hemoglobin Genotype (Electrophoresis)', reason: 'Determines sickle-cell trait/status compatibility (AA, AS, SS).' },
            { code: 'BLOOD_GROUP', name: 'Blood Group & Rhesus Factor', reason: 'Checks ABO type and Rhesus D compatibility.' },
            { code: 'HBSAG', name: 'Hepatitis B Surface Antigen (HBsAg)', reason: 'Screens for Hepatitis B carrier status.' },
            { code: 'HIV_SCR', name: 'HIV 1 & 2 Rapid Screening', reason: 'Confidential pre-marital viral screening.' }
          ],
          disclaimer: STANDARD_DISCLAIMER
        });
      }

      if (lower.includes('heart') || lower.includes('cholesterol') || lower.includes('cardiovascular')) {
        return JSON.stringify({
          isEmergency: false,
          summary:
            'Cardiovascular wellness screenings commonly assess cholesterol fractions, vascular inflammation, and blood sugar regulation.',
          recommendedTests: [
            { code: 'LIPID', name: 'Lipid Profile', reason: 'Measures Total Cholesterol, LDL, HDL, and Triglycerides.' },
            { code: 'HS_CRP', name: 'High-Sensitivity C-Reactive Protein (hs-CRP)', reason: 'Assesses low-grade vascular inflammation.' },
            { code: 'FBS', name: 'Fasting Blood Sugar (FBS)', reason: 'Screens fasting metabolic glucose baseline.' },
            { code: 'KFT', name: 'Kidney Function Test (KFT / EUCr)', reason: 'Monitors renal and electrolyte cardiovascular correlates.' }
          ],
          disclaimer: STANDARD_DISCLAIMER
        });
      }
    }

    if (
      lower.includes('smart test finder') ||
      lower.includes('recommend tests') ||
      lower.includes('annual checkup') ||
      lower.includes('general health') ||
      lower.includes('sugar')
    ) {
      return JSON.stringify({
        isEmergency: false,
        summary:
          'Based on your health inquiry, routine wellness screening and metabolic assessment are commonly recommended.',
        recommendedTests: [
          { code: 'FBS', name: 'Fasting Blood Sugar (FBS)', reason: 'Assesses blood glucose control after overnight fast.' },
          { code: 'HBA1C', name: 'Glycated Hemoglobin (HbA1c)', reason: 'Evaluates 3-month average blood glucose level.' },
          { code: 'LIPID', name: 'Lipid Profile', reason: 'Screens for cardiovascular and cholesterol risk.' },
          { code: 'KFT', name: 'Kidney Function Test (KFT)', reason: 'Monitors renal health and electrolyte balance.' }
        ],
        disclaimer: STANDARD_DISCLAIMER
      });
    }

    // 6. Natural Language Search Parser
    if (lower.includes('natural-language search parser') || lower.includes('cheapest malaria test') || lower.includes('yaba')) {
      return JSON.stringify({
        query: 'malaria',
        lga: 'Lagos Mainland',
        state: 'Lagos',
        homeCollectionOnly: true,
        sortBy: 'price_asc'
      });
    }

    // 7. Result Entry Assistant (Instrument Extraction)
    if (lower.includes('result entry assistant') || lower.includes('instrument printout')) {
      return JSON.stringify({
        extractedParameters: [
          { parameterName: 'Hemoglobin', value: '14.2', unit: 'g/dL', confidence: 0.98 },
          { parameterName: 'White Blood Cell Count', value: '6.5', unit: 'x10^9/L', confidence: 0.95 },
          { parameterName: 'Platelets', value: '240', unit: 'x10^9/L', confidence: 0.96 }
        ],
        requiresHumanReview: true
      });
    }

    // 8. Anomaly and Error Checks
    if (lower.includes('anomaly') || lower.includes('extreme value')) {
      return JSON.stringify({
        hasAnomalies: true,
        warnings: [
          { parameter: 'Hemoglobin', value: '35.0', warning: 'Value is physiologically implausible (critical extreme). Likely typographical error.' }
        ]
      });
    }

    // Default Smart Fallback for general inquiries
    return JSON.stringify({
      isEmergency: false,
      summary: 'Routine baseline screening panels are commonly used to review overall metabolic, hematology, and organ wellness.',
      recommendedTests: [
        { code: 'FBC', name: 'Full Blood Count (FBC / CBC)', reason: 'Broad check of blood cells, immunity, and hemoglobin.' },
        { code: 'FBS', name: 'Fasting Blood Sugar (FBS)', reason: 'Checks baseline metabolic blood glucose.' },
        { code: 'URINALYSIS', name: 'Urinalysis (10-Parameter + Microscopy)', reason: 'General kidney, hydration, and urinary tract check.' }
      ],
      message: 'Assistive health information response.',
      disclaimer: STANDARD_DISCLAIMER
    });
  }
}
