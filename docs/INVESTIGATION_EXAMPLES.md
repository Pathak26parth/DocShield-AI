# Six investigation examples

Compare each suspected edit with a plausible innocent explanation and a control. [Back to README](../README.md)

**Contents** · [Birth date](#a-date-of-birth-edited-after-scanning) · [Portrait](#b-portrait-pasted-into-an-existing-frame) · [Stamp](#c-stamp-copied-from-another-part-of-a-page) · [Covered text](#d-text-covered-with-a-solid-patch-or-colored-stroke) · [Metadata](#e-metadata-changed-without-visible-pixel-edits) · [Phone photo](#f-clean-document-photographed-from-a-phone)

## A. Date of birth edited after scanning

**Question** — Can the reviewer distinguish a changed digit from an OCR substitution?

1. Compare the printed date with the extracted value.
2. Read the encoded date and inspect its check digit.
3. Inspect spacing, stroke width and background continuity around the disputed digit.
4. Look for agreement between text, residual and boundary findings.
5. Repeat with the same clean page saved at the same JPEG quality.

A legible conflict deserves investigation. If the printed digit is obscured, retain the uncertainty and request a clearer original.

## B. Portrait pasted into an existing frame

**Question** — Is the photograph inconsistent with the area around it?

1. Inspect the four borders and corners at the source resolution.
2. Check for abrupt changes in texture or an unnatural rectangular seam.
3. Compare the photograph with a genuine control from a similar layout.
4. Evaluate presenter similarity separately after the required liveness step.

A genuine laminated photograph can have strong edges. Conversely, a replacement portrait may match the presenter perfectly. The portrait comparison and the document-integrity check address different risks.

## C. Stamp copied from another part of a page

**Question** — Do two seal impressions contain unexpectedly similar detail?

1. Locate stamp candidates and check their overlap with text.
2. Inspect repeated local features in the surrounding regions.
3. Compare the apparent orientation and exact placement of imperfections.
4. Include a control with repeated printed logos or security motifs.

Repeated artwork is common on official stationery. A candidate requires context and, where available, an authorized reference specimen.

## D. Text covered with a solid patch or colored stroke

**Question** — Did a mark obscure an important value?

1. Compare the patch with the surrounding paper color.
2. Check whether the mark crosses a required identifier.
3. Review loss of background texture and any new writing.
4. Test clean tables, QR codes, barcodes, signatures and colored stamps.

An unreadable field remains unreadable even if the cause is unknown. The content-alteration detector has a restricted role in the [provisional detector configuration](FORENSICS.md#detector-roles).

## E. Metadata changed without visible pixel edits

**Question** — Does the file history justify closer inspection?

1. Preserve the source bytes and digest.
2. Compare available editing and encoding metadata.
3. Inspect for a localized change in the visible content.
4. Compare a clean file exported through the same software.

Metadata may change during routine conversion. Missing metadata is also common. Keep provenance observations distinct from a confirmed visible modification.

## F. Clean document photographed from a phone

**Question** — Can the officer recognize when the capture destroyed useful evidence?

1. Inspect scale, blur, compression and screen recapture observations.
2. Compare the photo with an original digital copy where authorized.
3. Distinguish page-wide display artifacts from isolated field changes.
4. Request a direct capture when confidence in the evidence is insufficient.

A retake is a meaningful operational outcome. Count it separately from both successful clearance and detection.
