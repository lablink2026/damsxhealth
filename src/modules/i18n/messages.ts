export interface InterfaceMessages {
  locale: string;
  marketplaceTitle: string;
  bookAppointment: string;
  verifyReport: string;
  clinicalReportHeader: string;
  authorizedReleaseLabel: string;
  specimenLifecycleLabel: string;
  sampleCollectionNotice: string;
  amountDueAtReception: string;
  medicalDisclaimer: string;
}

const MESSAGES: Record<string, InterfaceMessages> = {
  'en-NG': {
    locale: 'en-NG',
    marketplaceTitle: 'Find a licensed laboratory. Book your test.',
    bookAppointment: 'Book Diagnostic Test',
    verifyReport: 'Verify Lab Report',
    clinicalReportHeader: 'Verified Clinical Laboratory Report',
    authorizedReleaseLabel: 'Authorised Signatory',
    specimenLifecycleLabel: 'Specimen Chain of Custody',
    sampleCollectionNotice: 'Present booking reference at specimen reception or home phlebotomy arrival.',
    amountDueAtReception: 'Amount due at reception',
    medicalDisclaimer: 'Laboratory values must be interpreted alongside clinical history by a licensed physician.'
  },
  'en-GB': {
    locale: 'en-GB',
    marketplaceTitle: 'Find an accredited diagnostic clinic. Book your test.',
    bookAppointment: 'Book Diagnostic Appointment',
    verifyReport: 'Verify Laboratory Report',
    clinicalReportHeader: 'Accredited Clinical Pathology Report',
    authorizedReleaseLabel: 'Consultant Clinical Signatory',
    specimenLifecycleLabel: 'Specimen Audit Trail',
    sampleCollectionNotice: 'Present booking reference at clinic reception or phlebotomy appointment.',
    amountDueAtReception: 'Balance due at clinic',
    medicalDisclaimer: 'Pathology results should be reviewed in clinical context by your GP or specialist.'
  },
  'en-US': {
    locale: 'en-US',
    marketplaceTitle: 'Find a CLIA-certified laboratory. Schedule your test.',
    bookAppointment: 'Schedule Lab Test',
    verifyReport: 'Verify Lab Report',
    clinicalReportHeader: 'Certified Clinical Laboratory Report',
    authorizedReleaseLabel: 'Laboratory Director / Signatory',
    specimenLifecycleLabel: 'Specimen Chain of Custody',
    sampleCollectionNotice: 'Present confirmation code at laboratory check-in or mobile draw.',
    amountDueAtReception: 'Balance due at check-in',
    medicalDisclaimer: 'Diagnostic results require clinical correlation by an ordering healthcare provider.'
  },
  fr: {
    locale: 'fr',
    marketplaceTitle: 'Trouvez un laboratoire agréé. Réservez votre analyse.',
    bookAppointment: 'Réserver une analyse',
    verifyReport: 'Vérifier le rapport',
    clinicalReportHeader: 'Compte Rendu de Biologie Médicale',
    authorizedReleaseLabel: 'Biologiste Responsable',
    specimenLifecycleLabel: 'Traçabilité du Prélèvement',
    sampleCollectionNotice: 'Présentez votre référence de réservation lors du prélèvement.',
    amountDueAtReception: 'Montant à régler au laboratoire',
    medicalDisclaimer: 'Ces résultats doivent être interprétés par votre médecin traitant.'
  }
};

export function getLocalizedMessages(locale?: string | null): InterfaceMessages {
  if (!locale) return MESSAGES['en-NG'];
  if (MESSAGES[locale]) return MESSAGES[locale];
  const baseLang = locale.split('-')[0];
  if (baseLang === 'fr') return MESSAGES.fr;
  return MESSAGES['en-NG'];
}
