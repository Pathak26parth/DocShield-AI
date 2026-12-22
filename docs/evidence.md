# Interpreting forensic maps

[All guides](../README.md#technical-guides) · [Detection pipeline](forensics.md) · [Decision rules](calibration.md) · [Six cases](cases.md)

## Reading the evidence

| Question | Signal available in the code | What remains uncertain |
|---|---|---|
| What does the document say? | OCR, passport and visa parsers, dates, MRZ and check digits | A correct checksum cannot establish who issued it. |
| Could part of the image have changed? | Compression differences, noise, copy-move matches, boundaries, text and stamp candidates | Genuine scans can trigger the same signals. |
| Has a PDF been revised? | Structure, metadata and text-layer observations | Digital signature trust is unverified. |
| Does the presenter resemble the portrait? | Face comparison and challenge-based liveness paths | Performance on replay attacks needs recorded trials. |
| What should the officer inspect? | Semantic checks, screening summary, risk and tampering findings | An uncalibrated index is not a probability of fraud. |

| Compression differences | Repeated image features | Localized findings |
|:---:|:---:|:---:|
| ![ELA](./assets/forensics/ela_heatmap.jpg) | ![Feature matches](./assets/forensics/copy_move_matches.jpg) | ![Regions](./assets/forensics/localized_tampering.jpg) |

**Decision guide.** Keep unfinished work in processing. Route unreadable or conflicting evidence to review. Examine confirmed mismatches before rejection. Only consider clearance when required checks have finished and no contradictions remain. Consistent enforcement across all screens and exports is still being verified.


### How to inspect the maps

| Noise residual | Boundary response | Stamp candidates |
|:---:|:---:|:---:|
| ![Noise](./assets/forensics/noise_heatmap.jpg) | ![Boundary map](./assets/forensics/splicing_map.jpg) | ![Stamp candidates](./assets/forensics/stamp_candidates.jpg) |

A useful comparison starts with the original. Locate the flagged rectangle, identify the field underneath it and check whether a natural edge, seal, fold or printed rule explains the response. Then compare other signals over the same area.

#### [Capture quality](../AI/image_tampering/forensic/quality.py)

Inspect sharpness, exposure and contrast before interpreting local artifacts. A blurred photograph can hide both genuine texture and editing traces.

#### [Screen recapture](../AI/image_tampering/forensic/recapture.py)

Look for evidence associated with photographing a display or another representation. Recapture can arise from a legitimate workflow.

#### [Error level analysis](../AI/image_tampering/forensic/ela.py)

Recompress the image and examine where pixel differences concentrate. High-contrast lettering can produce a strong response on a clean page.

#### [Repeated JPEG compression](../AI/image_tampering/forensic/double_jpeg.py)

Look for compression history consistent with multiple encodes. Messaging applications routinely re-encode an entire image.

#### [Noise residuals](../AI/image_tampering/forensic/noise.py)

Compare fine texture across nearby areas, especially around values and portraits. Smooth paper and printed photographs have naturally different texture.

#### [Copy and move](../AI/image_tampering/forensic/copy_move.py)

Compare repeated local features that may indicate a copied patch. Security patterns and repeated logos also produce correspondences.

#### [Splicing](../AI/image_tampering/forensic/splicing.py)

Inspect abrupt transitions around a region that might have been inserted. A physical photo border or laminate edge can resemble a splice.

#### [Portrait replacement](../AI/image_tampering/forensic/photo_replacement.py)

Inspect the portrait region for evidence of a changed image boundary. A border anomaly alone cannot establish who is pictured.

#### [Writing and erasure](../AI/image_tampering/forensic/content_alteration.py)

Look for added strokes and disrupted paper backgrounds over text. Legitimate signatures and stamps can cross printed fields.

#### [Text manipulation](../AI/image_tampering/forensic/text_tampering.py)

Inspect local text consistency around dates, names and identifiers. Dense QR modules, barcodes and table lines are important negative controls.

#### [Stamps and seals](../AI/image_tampering/forensic/stamp.py)

Identify candidate stamp regions for comparison with the printed page. An image candidate cannot authenticate a consular seal.

#### [File history](../AI/image_tampering/forensic/metadata.py)

Read available file metadata for editing and encoding clues. Export tools can legitimately change or remove metadata.

#### [PDF structure](../AI/image_tampering/forensic/pdf_structure.py)

Examine revision markers, font resources and the relationship between the text layer and rendered content. A revision can be legitimate. Signature validation requires separate trust checks.

#### [Localization](../AI/image_tampering/forensic/localization.py)

Connect findings to a region so an officer can inspect the original pixels. Preserve the page number for multipage PDFs.

#### [Combining signals](../AI/image_tampering/forensic/fusion.py)

Consider evidence from several detectors together with reliability and capture quality. Related compression features must not be interpreted as independent proof.
