# Field extraction and MRZ validation

[All guides](../README.md#technical-guides) · [Face and liveness](biometrics.md) · [Linked identities (design)](identity.md)

## Document families

The [FastAPI application](../AI/app.py) registers a field extractor and validator for each of five families. The exact values available depend on the document layout and capture quality.

| Family | Fields to inspect | Common ambiguity |
|---|---|---|
| Passport | Number, holder, nationality, birth date, expiry, MRZ | OCR can turn a letter O into a zero. |
| Visa | Holder, linked passport number, validity, entries, duration | The visa number and passport number have different meanings. |
| National ID | Identifier, name, birth date | An identifier can pass a check digit and still belong to someone else. |
| Driving licence | Licence number, holder, issue and expiry dates | Regional layouts place dates beside different labels. |
| Permit | Permit identifier, holder and validity period | A stamp may cover a required date. |

## Field extraction across pages

The [OCR service](../AI/document_detection/ocr/service.py) can process PDF pages. The [document stage](../backend/src/services/verification/documentStage.service.js) compares candidate parser output across page texts for passport and visa documents. It considers populated values and MRZ validity when selecting domain fields.

When both the Python extractor and the backend parser return MRZ data, the stage examines line availability and the supplied validation object. During debugging, preserve page-level text long enough to determine where a missing field originated. Do not copy personal text into shared logs.

## Checksums and validation

The [validation service](../backend/src/services/validation/documentValidation.service.js) handles several date representations, normalization of OCR confusions in numeric MRZ positions and Verhoeff checks for Aadhaar numbers.

- A check digit can detect some transcription errors.
- A date comparison can reveal an inconsistent chronology.
- A local watchlist hit can identify a record requiring follow-up.
- None of these checks alone establishes cryptographic issuer authenticity.

## Printed text and machine-readable data

The [passport parser](../backend/src/services/parsers/passportParser.js) and [visa parser](../backend/src/services/parsers/visaParser.js) interpret structured lines alongside extracted fields. For a TD3 passport, inspect both 44-character lines, the document number, birth date, expiry and check digits. Preserve the raw value when normalizing filler characters or likely OCR substitutions.

**Worked example.** The printed date reads 14 May 1998. The encoded date appears to read 19 May 1998. Inspect the two digits and the check digit. If glare covers the printed day, ask for a retake. If both values remain legible and disagree, record the contradiction and escalate.

**Design for stronger MRZ evidence.** Compare each field with the visual inspection zone. Measure character spacing against the fixed-pitch line and flag localized deviations. Evaluate on clean scans as well as edits before introducing a new verdict rule.
