# Linking identities across documents (design)

[All guides](../README.md#technical-guides) · [OCR and MRZ](ocr.md) · [Face and liveness](biometrics.md)

## Design for linked identities

| Evidence | Comparison | Information for the officer |
|---|---|---|
| DUPLICATE_FILE | Equal SHA-256 within one organization | Earlier scan, time, officer and verdict, subject to access rights |
| NEAR_DUPLICATE_FILE | Perceptual hashes within a configured Hamming distance | Candidate resized or recompressed copies to inspect |
| IDENTITY_CONFLICT | Same number with conflicting name, birth date or portrait | Original and conflicting values with source quality |
| REUSE_ALERT | Number or face seen at another checkpoint within a configured window | Checkpoints and elapsed time |
| MULTIPLE_IDENTITY | A liveness-gated face match linked to different identity details | Authorized links to the relevant scans |
| CROSS_DOCUMENT_MISMATCH | Legible passport and visa fields disagree | Side-by-side values and OCR confidence |

A repeated file can be a legitimate resubmission. Escalate a conflict for review and reserve rejection for confirmed contradictions. Organization-level matching must respect access rights even when two officers submit related documents.

#### Gallery search and retention

The proposed one-to-many search uses encrypted 512-dimensional ArcFace embeddings linked to scan IDs and document numbers. Only a successful liveness-gated match qualifies for enrollment. Compare cosine similarity on same-person and different-person pairs before selecting a threshold. Restrict searches by role, log each query, expire records by retention policy and support deletion by scan.

#### Passport and visa comparison

| Field | Comparison rule |
|---|---|
| Passport number | Compare with the visa's linked passport field. Keep the visa serial separate. |
| Surname and given names | Normalize spacing, case and MRZ fillers. Preserve raw spellings. |
| Birth date | Compare parsed dates only after resolving ambiguous formats. |
| Nationality | Map recognized codes to a consistent representation. |
| Validity | Inspect the visa validity period against passport expiry. |
| Unreadable value | Display NOT COMPARED and request a clearer view. |

#### Local watchlist

The [watchlist routes](../backend/src/routes/watchlist.routes.js) support listing, creating and deactivating entries. The extended design combines document-number matching with name and birth date, validates CSV imports, excludes expired entries and identifies the source as the local watchlist. A mock registry must remain clearly labeled.
