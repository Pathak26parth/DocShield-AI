# Forensic evidence and decision logic

**In this guide:** [Reading evidence](#reading-the-evidence) · [Forensic innovations](#forensic-innovations) · [Investigation examples](#six-investigation-examples) · [Calibration and decisions](#calibration-and-decision-logic)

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
| ![ELA](../../docs/assets/forensics/ela_heatmap.jpg) | ![Feature matches](../../docs/assets/forensics/copy_move_matches.jpg) | ![Regions](../../docs/assets/forensics/localized_tampering.jpg) |

**Decision guide.** Keep unfinished work in processing. Route unreadable or conflicting evidence to review. Examine confirmed mismatches before rejection. Only consider clearance when required checks have finished and no contradictions remain. Consistent enforcement across all screens and exports is still being verified.


### How to inspect the maps

| Noise residual | Boundary response | Stamp candidates |
|:---:|:---:|:---:|
| ![Noise](../../docs/assets/forensics/noise_heatmap.jpg) | ![Boundary map](../../docs/assets/forensics/splicing_map.jpg) | ![Stamp candidates](../../docs/assets/forensics/stamp_candidates.jpg) |

A useful comparison starts with the original. Locate the flagged rectangle, identify the field underneath it and check whether a natural edge, seal, fold or printed rule explains the response. Then compare other signals over the same area.

#### [Capture quality](../../AI/image_tampering/forensic/quality.py)

Inspect sharpness, exposure and contrast before interpreting local artifacts. A blurred photograph can hide both genuine texture and editing traces.

#### [Screen recapture](../../AI/image_tampering/forensic/recapture.py)

Look for evidence associated with photographing a display or another representation. Recapture can arise from a legitimate workflow.

#### [Error level analysis](../../AI/image_tampering/forensic/ela.py)

Recompress the image and examine where pixel differences concentrate. High-contrast lettering can produce a strong response on a clean page.

#### [Repeated JPEG compression](../../AI/image_tampering/forensic/double_jpeg.py)

Look for compression history consistent with multiple encodes. Messaging applications routinely re-encode an entire image.

#### [Noise residuals](../../AI/image_tampering/forensic/noise.py)

Compare fine texture across nearby areas, especially around values and portraits. Smooth paper and printed photographs have naturally different texture.

#### [Copy and move](../../AI/image_tampering/forensic/copy_move.py)

Compare repeated local features that may indicate a copied patch. Security patterns and repeated logos also produce correspondences.

#### [Splicing](../../AI/image_tampering/forensic/splicing.py)

Inspect abrupt transitions around a region that might have been inserted. A physical photo border or laminate edge can resemble a splice.

#### [Portrait replacement](../../AI/image_tampering/forensic/photo_replacement.py)

Inspect the portrait region for evidence of a changed image boundary. A border anomaly alone cannot establish who is pictured.

#### [Writing and erasure](../../AI/image_tampering/forensic/content_alteration.py)

Look for added strokes and disrupted paper backgrounds over text. Legitimate signatures and stamps can cross printed fields.

#### [Text manipulation](../../AI/image_tampering/forensic/text_tampering.py)

Inspect local text consistency around dates, names and identifiers. Dense QR modules, barcodes and table lines are important negative controls.

#### [Stamps and seals](../../AI/image_tampering/forensic/stamp.py)

Identify candidate stamp regions for comparison with the printed page. An image candidate cannot authenticate a consular seal.

#### [File history](../../AI/image_tampering/forensic/metadata.py)

Read available file metadata for editing and encoding clues. Export tools can legitimately change or remove metadata.

#### [PDF structure](../../AI/image_tampering/forensic/pdf_structure.py)

Examine revision markers, font resources and the relationship between the text layer and rendered content. A revision can be legitimate. Signature validation requires separate trust checks.

#### [Localization](../../AI/image_tampering/forensic/localization.py)

Connect findings to a region so an officer can inspect the original pixels. Preserve the page number for multipage PDFs.

#### [Combining signals](../../AI/image_tampering/forensic/fusion.py)

Consider evidence from several detectors together with reliability and capture quality. Related compression features must not be interpreted as independent proof.

## Forensic innovations

**The central question is where the evidence agrees.** Imagine a passport whose entire page was compressed by a messaging app. The page also contains a tiny replacement digit. A page-wide compression score cannot tell an officer which digit to inspect. DocShield keeps local regions alongside document-wide signals so a reviewer can examine the physical location of a finding.

### From an upload to an explanation

~~~mermaid
flowchart TB
    F[Uploaded bytes] --> P{Input family}
    P -->|Image| I[Decode original pixels]
    P -->|PDF| D[Inspect structure and render pages]
    D --> I
    D --> H[File and page observations]
    I --> W[Working image]
    I --> N[Eligible native resolution tiles]
    W --> Q[Quality and recapture checks]
    W --> R[Color spaces and residuals]
    R --> A[Detector findings]
    N --> A
    A --> B[Map local boxes into page coordinates]
    B --> C[Associate overlapping evidence]
    H --> E[Combine eligible evidence]
    C --> E
    Q --> E
    E --> S[Outcome and explanation]
    C --> V[Regions for visual inspection]
~~~

The [pipeline entry point](../../AI/image_tampering/forensic/pipeline.py) handles image and PDF inputs. The following distinctions matter when demonstrating the system.

### 1. Preserve the page and inspect the detail

Downscaling is useful when matching features across a large page. It can also erase the difference between an original character and a pasted replacement. The image pipeline keeps the original dimensions and a working representation.

For eligible high-resolution inputs, overlapping tiles expose original pixels to selected detectors. The working image remains useful for SIFT matching and display. The [forensic configuration](../../AI/image_tampering/forensic/config.py) limits pixel and region workloads.

| Operation | Why the scale matters |
|---|---|
| Page-wide feature matching | Repeated patches may be far apart. Comparing isolated tiles could miss the relationship. |
| Text and erasure checks | A changed stroke can occupy only a few source pixels. |
| Noise comparison | Resampling changes the texture that the detector is trying to measure. |
| Boundary inspection | A paste edge can cross a tile boundary. Overlap helps retain its neighborhood. |
| Display | The box has to follow the original field when a reviewer changes zoom. |

**Demonstration.** Start with a clean synthetic page and create a copy with one changed digit. Compare the original-resolution field crops beside the reduced full-page view. Keep the same scale for both crops. A convincing demonstration shows the location even when the detector misses it.

### 2. Read the same pixels in several ways

The [representation builder](../../AI/image_tampering/forensic/representations.py) prepares multiple views of the working image. Each view preserves or emphasizes different information.

| Representation | What it emphasizes | Useful question |
|---|---|---|
| RGB | Visible color | What does the officer see in the source? |
| Grayscale | Intensity, strokes and edges | Does the number sit on a different background? |
| HSV | Hue and saturation | Does colored ink cross otherwise similar text? |
| LAB | Lightness and color differences | Does a patch change color independently of brightness? |
| Noise residual | Fine variation left after smoothing | Does texture disappear around one edited field? |

These views share the same source image. Agreement between them can localize a clue, but it does not produce independent statistical proof.

### 3. Separate image quality from suspicion

The [reliability estimator](../../AI/image_tampering/forensic/reliability.py) combines size, blur, JPEG quality, recapture likelihood and screenshot likelihood. A small image with strong blur may have very little trustworthy texture left.

~~~text
reliability = size factor
            × blur factor
            × compression factor
            × recapture factor
            × screenshot factor
~~~

The implementation bounds the result between zero and one. This quantity describes the usability of image evidence. It cannot tell an officer the probability that a person submitted a fake document.

| Capture problem | What may disappear | Useful next capture |
|---|---|---|
| Motion blur | Thin digit strokes and portrait edges | Stabilize the camera and refocus. |
| Reflections | A date or part of the machine-readable line | Change the lighting angle and keep the page flat. |
| Heavy compression | Texture and subtle boundary differences | Request the original upload. |
| Screenshot | Native metadata and acquisition history | Request the original file or a fresh scan. |
| Photograph of a screen | Genuine print texture beneath display patterns | Capture the physical document directly. |

### 4. Locate agreement across detectors

A date box and a whole-page finding are different objects. The [localizer](../../AI/image_tampering/forensic/localization.py) handles region overlap and merging. [Spatial correlation](../../AI/image_tampering/fusion/spatial_correlation.py) provides coordinate normalization and overlap calculations. [Region fusion](../../AI/image_tampering/fusion/region_fusion.py) attributes supporting signals and builds region reasons.

Two useful geometric quantities answer different questions.

~~~text
Intersection over union = shared area / area covered by either box

Overlap of smaller box = shared area / area of the smaller box
~~~

A character box fully inside a much larger text-line box has complete containment but low intersection over union. Preserving that distinction helps explain why a small field deserves attention even when the containing line is large.

**Worked geometry.** Suppose two hypothetical boxes each cover 100 square pixels and share 60. Their union covers 140. The intersection over union is 60/140, while the smaller-box overlap is 60/100. These are geometric examples, not model thresholds.

### 5. Trace the fusion decision

The [fusion engine](../../AI/image_tampering/fusion/engine.py) carries the analysis through several distinct operations.

1. [Normalize detector scores](../../AI/image_tampering/fusion/normalizer.py) into comparable representations.
2. Keep raw detector regions available for attribution.
3. Associate supporting signals with localized boxes on the page.
4. Evaluate regional support when combining evidence.
5. Compute the overall score using the applicable fusion rules.
6. Identify disagreement between signals.
7. Generate [human-readable explanations](../../AI/image_tampering/fusion/explanation_engine.py) and assemble evidence.

A useful explanation should let an officer return to a specific location. “Inspect the portrait boundary on page two” gives the officer a concrete action. A single high score leaves that work unexplained.

### 6. Keep PDF structure separate from rendered appearance

A PDF can contain selectable text, a scan, multiple embedded images or a mixture. Rasterizing it creates pixels that did not necessarily exist as a camera image. The PDF branch distinguishes digital input from other classes and can mark individual image checks as inapplicable.

| Layer | Evidence | Interpretation |
|---|---|---|
| File | Producer, creator and revision clues | How the file may have been assembled |
| Page | Text layer, font resources and rendered content | Whether visible and embedded representations warrant comparison |
| Region | Local detector findings and coordinates | Which area the officer should inspect |
| Document | Strongest page and detector observations | Which page deserves attention first |

The implementation tags regions by page, identifies suspicious pages, assigns unique region identifiers and combines findings across pages. The strongest result for one detector can come from a different page than the strongest result for another. Always retain page provenance when comparing them.

**Example.** A two-page file includes a clean bio page and an edited supporting page. A useful test checks both whether the edit was detected and whether the system placed it on page two. A document-level warning alone cannot establish localization quality.

## Six investigation examples

The following walkthroughs are evaluation scenarios. Each pairs a suspected modification with a plausible innocent explanation and a control.

### A. Date of birth edited after scanning

**Question** — Can the reviewer distinguish a changed digit from an OCR substitution?

1. Compare the printed date with the extracted value.
2. Read the encoded date and inspect its check digit.
3. Inspect spacing, stroke width and background continuity around the disputed digit.
4. Look for agreement between text, residual and boundary findings.
5. Repeat with the same clean page saved at the same JPEG quality.

A legible conflict deserves investigation. If the printed digit is obscured, retain the uncertainty and request a clearer original.

### B. Portrait pasted into an existing frame

**Question** — Is the photograph inconsistent with the area around it?

1. Inspect the four borders and corners at the source resolution.
2. Check for abrupt changes in texture or an unnatural rectangular seam.
3. Compare the photograph with a genuine control from a similar layout.
4. Evaluate presenter similarity separately after the required liveness step.

A genuine laminated photograph can have strong edges. Conversely, a replacement portrait may match the presenter perfectly. The portrait comparison and the document-integrity check address different risks.

### C. Stamp copied from another part of a page

**Question** — Do two seal impressions contain unexpectedly similar detail?

1. Locate stamp candidates and check their overlap with text.
2. Inspect repeated local features in the surrounding regions.
3. Compare the apparent orientation and exact placement of imperfections.
4. Include a control with repeated printed logos or security motifs.

Repeated artwork is common on official stationery. A candidate requires context and, where available, an authorized reference specimen.

### D. Text covered with a solid patch or colored stroke

**Question** — Did a mark obscure an important value?

1. Compare the patch with the surrounding paper color.
2. Check whether the mark crosses a required identifier.
3. Review loss of background texture and any new writing.
4. Test clean tables, QR codes, barcodes, signatures and colored stamps.

An unreadable field remains unreadable even if the cause is unknown. The content-alteration detector has a restricted role in the provisional configuration described below.

### E. Metadata changed without visible pixel edits

**Question** — Does the file history justify closer inspection?

1. Preserve the source bytes and digest.
2. Compare available editing and encoding metadata.
3. Inspect for a localized change in the visible content.
4. Compare a clean file exported through the same software.

Metadata may change during routine conversion. Missing metadata is also common. Keep provenance observations distinct from a confirmed visible modification.

### F. Clean document photographed from a phone

**Question** — Can the officer recognize when the capture destroyed useful evidence?

1. Inspect scale, blur, compression and screen recapture observations.
2. Compare the photo with an original digital copy where authorized.
3. Look for page-wide display artifacts rather than isolated field changes.
4. Request a direct capture when confidence in the evidence is insufficient.

A retake is a meaningful operational outcome. Count it separately from both successful clearance and detection.

## Calibration and decision logic

### Detector roles

The [detector calibration file](../../AI/image_tampering/calibration/detectors_v1.json) records provisional decisions from synthetic comparisons.

| Detector | Role | Reason |
|---|---|---|
| Content alteration | Informational only | A clean portrait triggered the detector in the small validation slice. Its findings are excluded from the fusion decision. |
| Double JPEG | Supporting only | Routine rescanning and upload conversion can create the same signature. It cannot independently justify escalation. |

The distinction between generating a signal and allowing it to affect a decision is important. A detector may remain useful for investigation while its influence on the verdict is restricted.

### Four forensic outcomes

The [outcome selector](../../AI/image_tampering/calibration/outcomes.py) returns both a label and the source of that decision.

| First applicable condition | Result | Provenance |
|---|---|---|
| Forensic evidence is unreliable | INCONCLUSIVE | Quality fallback |
| Semantic signals are present | SUSPICIOUS | Semantic fallback |
| Eligible calibrated model and valid thresholds | GENUINE, SUSPICIOUS or TAMPERED according to the thresholds | Versioned calibrated fusion |
| Rule-based risk is medium, high or critical | SUSPICIOUS | Hand-rule fallback |
| Remaining low-risk fallback | GENUINE | Hand-rule fallback |

A fallback GENUINE label only describes this detector path. It does not establish that every field was read or that the presenter was verified. The screening decision must also consider missing evidence.

### Why the model probability is disabled

The [fusion calibration record](../../AI/image_tampering/calibration/fusion_v1.json) documents six synthetic training source documents and two synthetic validation sources. That evidence is too limited to establish real-world probabilities. The configuration disables the learned artifact for operational probability and threshold decisions.

The distinction matters when presenting results. A detector index can rank cases for inspection. Claiming that the same index is the chance of fraud would require a separate calibration study.

### How to evaluate a detector change

1. Freeze a source-grouped split before changing detector settings.
2. Record results with the existing detector configuration.
3. Change one detector role or one configured threshold at a time.
4. Re-run the same controls, edited files and degraded variants.
5. Count the cases that changed from correct to incorrect and the reverse.
6. Inspect false positives by field type and capture method.
7. Report the number of inconclusive cases even when the detection rate improves.
8. Keep a new configuration only when independent evidence supports the change.
