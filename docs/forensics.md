# Image and PDF analysis

[All guides](../README.md#technical-guides) · [Maps](evidence.md) · [Decision rules](calibration.md) · [Six cases](cases.md)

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

The [pipeline entry point](../AI/image_tampering/forensic/pipeline.py) handles image and PDF inputs. The following distinctions matter when demonstrating the system.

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

**Worked geometry.** Suppose two hypothetical boxes each cover 100 square pixels and share 60. Their union covers 140. The intersection over union is 60/140, while the smaller-box overlap is 60/100. These are geometric examples, not model thresholds.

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
