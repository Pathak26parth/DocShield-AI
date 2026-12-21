# Document forensics

Use the maps and decision rules to trace a finding back to the original page. [Back to README](../README.md)

**Contents** · [Reading the evidence](#reading-the-evidence) · [Maps and detectors](#how-to-inspect-the-maps) · [Forensic innovations](#forensic-innovations) · [Calibration and decision logic](#calibration-and-decision-logic)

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
| ![ELA](assets/forensics/ela_heatmap.jpg) | ![Feature matches](assets/forensics/copy_move_matches.jpg) | ![Regions](assets/forensics/localized_tampering.jpg) |

**Design · Decision guide.** Keep unfinished work in processing. Route unreadable or conflicting evidence to review. Examine confirmed mismatches before rejection. Only consider clearance when required checks have finished and no contradictions remain. Consistent enforcement across all screens and exports is still being verified.

### How to inspect the maps

| Noise residual | Boundary response | Stamp candidates |
|:---:|:---:|:---:|
| ![Noise](assets/forensics/noise_heatmap.jpg) | ![Boundary map](assets/forensics/splicing_map.jpg) | ![Stamp candidates](assets/forensics/stamp_candidates.jpg) |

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

## Forensic innovations

**The central question is where the evidence agrees.** Imagine a passport whose entire page was compressed by a messaging app. The page also contains a tiny replacement digit. A page-wide compression score cannot tell an officer which digit to inspect. DocShield keeps local regions alongside document-wide signals so a reviewer can examine the physical location of a finding.

### From an upload to an explanation

The [pipeline entry point](../AI/image_tampering/forensic/pipeline.py) handles image and PDF inputs. The diagram follows both paths from upload to the regions an officer can inspect.

~~~mermaid
flowchart TB
    F[Uploaded bytes] --> P{Input family}
    P -->|Image| I[Decode original pixels]
    P -->|PDF| D[Inspect structure and render pages] --> I
    D --> H[File and page observations]
    I --> W[Working image] & N[Eligible native resolution tiles]
    W --> Q[Quality and recapture checks]
    W --> R[Color spaces and residuals] --> A[Detector findings]
    N --> A
    A --> B[Map local boxes into page coordinates] --> C[Associate overlapping evidence]
    H & C & Q --> E[Combine eligible evidence] --> S[Outcome and explanation]
    C --> V[Regions for visual inspection]
~~~

### 1. Preserve the page and inspect the detail

Downscaling is useful when matching features across a large page. It can also erase the difference between an original character and a pasted replacement. The image pipeline keeps the original dimensions and a working representation.

For eligible high-resolution inputs, overlapping tiles expose original pixels to selected detectors. The working image remains useful for SIFT matching and display. The [forensic configuration](../AI/image_tampering/forensic/config.py) limits pixel and region workloads.

| Operation | Why the scale matters |
|---|---|
| Page-wide feature matching | Repeated patches may be far apart. Comparing isolated tiles could miss the relationship. |
| Text and erasure checks | A changed stroke can occupy only a few source pixels. |
| Noise comparison | Resampling changes the texture that the detector is trying to measure. |
| Boundary inspection | A paste edge can cross a tile boundary. Overlap helps retain its neighborhood. |
| Display | The box has to follow the original field when a reviewer changes zoom. |

**Demonstration.** Start with a clean synthetic page and create a copy with one changed digit. Compare the original-resolution field crops beside the reduced full-page view. Keep the same scale for both crops. A convincing demonstration shows the location even when the detector misses it.

### 2. Read the same pixels in several ways

The [representation builder](../AI/image_tampering/forensic/representations.py) prepares multiple views of the working image. Each view preserves or emphasizes different information.

| Representation | What it emphasizes | Useful question |
|---|---|---|
| RGB | Visible color | What does the officer see in the source? |
| Grayscale | Intensity, strokes and edges | Does the number sit on a different background? |
| HSV | Hue and saturation | Does colored ink cross otherwise similar text? |
| LAB | Lightness and color differences | Does a patch change color independently of brightness? |
| Noise residual | Fine variation left after smoothing | Does texture disappear around one edited field? |

These views share the same source image. Agreement between them can localize a clue, but it does not produce independent statistical proof.

### 3. Separate image quality from suspicion

The [reliability estimator](../AI/image_tampering/forensic/reliability.py) combines size, blur, JPEG quality, recapture likelihood and screenshot likelihood. A small image with strong blur may have very little trustworthy texture left.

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

A date box and a whole-page finding are different objects. The [localizer](../AI/image_tampering/forensic/localization.py) handles region overlap and merging. [Spatial correlation](../AI/image_tampering/fusion/spatial_correlation.py) provides coordinate normalization and overlap calculations. [Region fusion](../AI/image_tampering/fusion/region_fusion.py) attributes supporting signals and builds region reasons.

Two useful geometric quantities answer different questions.

~~~text
Intersection over union = shared area / area covered by either box

Overlap of smaller box = shared area / area of the smaller box
~~~

A character box fully inside a much larger text-line box has complete containment but low intersection over union. Preserving that distinction helps explain why a small field deserves attention even when the containing line is large.

**Worked geometry.** Suppose two hypothetical boxes each cover 100 square pixels and share 60. Their union covers 140. The intersection over union is 60/140, while the smaller-box overlap is 60/100. These examples illustrate geometry only. The model does not use them as thresholds.

### 5. Trace the fusion decision

The [fusion engine](../AI/image_tampering/fusion/engine.py) carries the analysis through several distinct operations.

1. [Normalize detector scores](../AI/image_tampering/fusion/normalizer.py) into comparable representations.
2. Keep raw detector regions available for attribution.
3. Associate supporting signals with localized boxes on the page.
4. Evaluate regional support when combining evidence.
5. Compute the overall score using the applicable fusion rules.
6. Identify disagreement between signals.
7. Generate [human-readable explanations](../AI/image_tampering/fusion/explanation_engine.py) and assemble evidence.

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

## Calibration and decision logic

### Detector roles

The [detector calibration file](../AI/image_tampering/calibration/detectors_v1.json) records provisional decisions from synthetic comparisons.

| Detector | Role | Reason |
|---|---|---|
| Content alteration | Informational only | A clean portrait triggered the detector in the small validation slice. Its findings are excluded from the fusion decision. |
| Double JPEG | Supporting only | Routine rescanning and upload conversion can create the same signature. It cannot independently justify escalation. |

The distinction between generating a signal and allowing it to affect a decision is important. A detector may remain useful for investigation while its influence on the verdict is restricted.

### Four forensic outcomes

The [outcome selector](../AI/image_tampering/calibration/outcomes.py) returns both a label and the source of that decision.

The calibrated branch requires real or mixed calibration data, a valid model probability and ordered thresholds. It checks the tampered cutoff first, then the suspicious cutoff. The checked-in synthetic calibration disables this branch, so the selector uses the rule-based path after the quality and semantic checks.

~~~mermaid
flowchart TD
    Q{Unreliable evidence?} -->|Yes| I[INCONCLUSIVE]
    Q -->|No| S{Semantic signals?}
    S -->|Yes| X[SUSPICIOUS]
    S -->|No| M{Valid calibrated inputs?}
    M -->|Yes| T{Tampered cutoff met?}
    T -->|Yes| A[TAMPERED]
    T -->|No| L{Suspicious cutoff met?}
    L -->|Yes| Y[SUSPICIOUS]
    L -->|No| G[GENUINE]
    M -->|No| R{Medium, high or critical risk?}
    R -->|Yes| Z[SUSPICIOUS]
    R -->|No| H[GENUINE]
~~~

| First applicable condition | Result | Provenance |
|---|---|---|
| Forensic evidence is unreliable | INCONCLUSIVE | Quality fallback |
| Semantic signals are present | SUSPICIOUS | Semantic fallback |
| Eligible calibrated model and valid thresholds | GENUINE, SUSPICIOUS or TAMPERED according to the thresholds | Versioned calibrated fusion |
| Rule-based risk is medium, high or critical | SUSPICIOUS | Hand-rule fallback |
| Remaining low-risk fallback | GENUINE | Hand-rule fallback |

A fallback GENUINE label only describes this detector path. It does not establish that every field was read or that the presenter was verified. The screening decision must also consider missing evidence.

The [Express outcome resolver](../backend/src/services/tampering/tamperingOutcome.js) also checks for confirmed semantic evidence and handles missing or legacy results. The [screening service](../backend/src/services/screening/screening.service.js) combines that evidence with validation, risk and biometric results.

### Why the model probability is disabled

The [fusion calibration record](../AI/image_tampering/calibration/fusion_v1.json) documents six synthetic training source documents and two synthetic validation sources. That evidence is too limited to establish real-world probabilities. The configuration disables the learned artifact for operational probability and threshold decisions.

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
