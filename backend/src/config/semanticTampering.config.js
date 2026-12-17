export const SEMANTIC_MISMATCH_DISTANCE_THRESHOLD = 0.25;
export const SEMANTIC_MIN_COMPARABLE_LENGTH = 3;
export const SEMANTIC_MIN_OCR_CONFIDENCE = 0.9;
export const SEMANTIC_FIELD_OVERLAP_MIN_AREA = 1;
export const SEMANTIC_MISMATCH_SCORE = 0.55;
export const SEMANTIC_CHECKSUM_SCORE = 0.55;
export const SEMANTIC_PIXEL_MISMATCH_SCORE = 0.75;
export const SEMANTIC_RISK_LEVELS = Object.freeze({ LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 });
export const SEMANTIC_OCR_CONFUSIONS = Object.freeze({ O: '0', I: '1', S: '5', B: '8' });
export const SEMANTIC_FIELD_PAIRS = Object.freeze([
  { field: 'passport_number', rule: 'VISUAL_MRZ_NUMBER_MISMATCH', mrz: ['passportNumber', 'mrz_passport_number'], visual: ['visual_passport_number', 'visualPassportNumber', 'passport_number'] },
  { field: 'visa_number', rule: 'VISUAL_MRZ_NUMBER_MISMATCH', mrz: ['visaNumber', 'mrz_visa_number'], visual: ['visual_visa_number', 'visualVisaNumber', 'visa_number'] },
  { field: 'name', rule: 'VISUAL_MRZ_NAME_MISMATCH', mrz: ['fullName', 'mrz_name'], visual: ['visual_name', 'visual_full_name', 'visualFullName', 'name'] },
  { field: 'date_of_birth', rule: 'VISUAL_MRZ_DOB_MISMATCH', mrz: ['dateOfBirth', 'mrz_date_of_birth'], visual: ['visual_date_of_birth', 'visualDateOfBirth', 'date_of_birth'] },
  { field: 'date_of_expiry', rule: 'VISUAL_MRZ_EXPIRY_MISMATCH', mrz: ['dateOfExpiry', 'mrz_date_of_expiry'], visual: ['visual_date_of_expiry', 'visualDateOfExpiry', 'date_of_expiry'] },
  { field: 'gender', rule: 'VISUAL_MRZ_GENDER_MISMATCH', mrz: ['gender', 'mrz_gender'], visual: ['visual_gender', 'visualGender', 'gender'] },
  { field: 'nationality', rule: 'VISUAL_MRZ_NATIONALITY_MISMATCH', mrz: ['nationality', 'mrz_nationality'], visual: ['visual_nationality', 'visualNationality', 'nationality'] },
]);

