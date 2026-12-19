# Forensic lab and regression atlas

**In this guide:** [Laboratory](#forensic-laboratory) · [Readiness](#check-readiness) · [CLI](#run-the-forensic-cli) · [Benchmark utilities](#benchmark-utilities) · [Regression atlas](#regression-atlas)

## Forensic laboratory

Run the following commands from the AI directory with the Python environment activated. Use synthetic images. Diagnostic output can contain document pixels and should stay out of public artifacts.

### Check readiness

~~~sh
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/ready
curl http://127.0.0.1:8000/api/v1/tampering/health
curl http://127.0.0.1:8000/api/v1/document/document-types
~~~

Readiness and process health answer different questions. Confirm that the resources needed for the intended demonstration actually loaded before starting a timed trial.

### Run the forensic CLI

Replace the example path with a synthetic input on your machine.

~~~sh
python -m image_tampering.forensic.cli --input ./example.jpg
~~~

For a controlled investigation, request debug maps in a private working directory.

~~~sh
python -m image_tampering.forensic.cli --input ./example.pdf --save-debug --debug-dir ./output/private-review
~~~

The [CLI bridge](../../AI/image_tampering/forensic/cli.py) keeps machine-readable output on standard output and diagnostic messages on standard error. Avoid redirecting both streams into a JSON parser.

### Compare two captures

1. Keep the original test page and a deliberately compressed version.
2. Use the same environment, detector configuration and page selection.
3. Record input dimensions and image quality observations.
4. Compare the number and location of regions.
5. Inspect evidence that appears only after compression.
6. Repeat with an edited copy of the original.
7. Document any finding that appears on the clean and edited versions alike.

### Benchmark utilities

| Utility | Use |
|---|---|
| [Tampered sample generator](../../AI/image_tampering/tools/make_tampered.py) | Inspect how controlled edits are generated. |
| [Benchmark runner](../../AI/image_tampering/tools/run_benchmark.py) | Exercise the benchmark workflow. |
| [Real-data evaluator](../../AI/image_tampering/tools/eval_real.py) | Review evaluation logic for separately supplied labeled data. |
| [Fusion training](../../AI/image_tampering/tools/train_fusion.py) | Inspect how feature-based training is separated from runtime selection. |
| [Calibration loader](../../AI/image_tampering/calibration/loader.py) | Trace which configuration supplies the detector rules. |

## Regression atlas

The expandable groups below map concrete test scenarios to source files. They describe coverage. Run the listed commands to establish results for your checkout.

<details>
<summary><strong>Capture quality</strong></summary>

Check whether the capture is usable before evaluating individual regions.

[Open test source](../../AI/tests/test_tampering_quality.py)

~~~sh
python -m pytest -q tests/test_tampering_quality.py
~~~

- Quality metrics flat image
- Sharpness and blur detection
- Representations dimensions and channels
- Noise residual generation

</details>

<details>
<summary><strong>Display and recapture artifacts</strong></summary>

Distinguish acquisition effects from deliberate editing.

[Open test source](../../AI/tests/test_tampering_recapture.py)

~~~sh
python -m pytest -q tests/test_tampering_recapture.py
~~~

- Recapture detects periodic screen like pattern
- Recapture keeps random texture low

</details>

<details>
<summary><strong>Compression residuals</strong></summary>

Check error maps on controls and modified patches.

[Open test source](../../AI/tests/test_tampering_ela.py)

~~~sh
python -m pytest -q tests/test_tampering_ela.py
~~~

- Ela basic execution
- Ela png support
- Ela clean vs edited
- Ela coordinate mapping
- Ela debug file creation

</details>

<details>
<summary><strong>Repeated encoding</strong></summary>

Investigate the effect of benign re-encoding.

[Open test source](../../AI/tests/test_tampering_double_jpeg.py)

~~~sh
python -m pytest -q tests/test_tampering_double_jpeg.py
~~~

- Double jpeg flags a region with a shifted block grid
- Double jpeg leaves uniform clean image unflagged

</details>

<details>
<summary><strong>Local texture</strong></summary>

Inspect differences in neighboring image regions.

[Open test source](../../AI/tests/test_tampering_noise.py)

~~~sh
python -m pytest -q tests/test_tampering_noise.py
~~~

- Noise basic execution
- Noise png support
- Noise clean vs edited
- Noise coordinate mapping
- Noise debug file creation

</details>

<details>
<summary><strong>Repeated patches</strong></summary>

Check copied areas against repeated document patterns.

[Open test source](../../AI/tests/test_tampering_copy_move.py)

~~~sh
python -m pytest -q tests/test_tampering_copy_move.py
~~~

- Copy move basic execution
- Copy move clean vs tampered
- Copy move coordinate mapping
- Copy move debug file creation
- Copy move original unchanged

</details>

<details>
<summary><strong>Splice boundaries</strong></summary>

Inspect abrupt transitions around inserted areas.

[Open test source](../../AI/tests/test_tampering_splicing.py)

~~~sh
python -m pytest -q tests/test_tampering_splicing.py
~~~

- Qr code rejection
- Splicing clean p1 no false positive
- Splicing certificate friend photo detected
- Splicing pipeline fusion integration

</details>

<details>
<summary><strong>Portrait changes</strong></summary>

Exercise the portrait-specific evidence path.

[Open test source](../../AI/tests/test_tampering_photo_replacement.py)

~~~sh
python -m pytest -q tests/test_tampering_photo_replacement.py
~~~

- Photo replacement flags a mismatched portrait patch
- Photo replacement keeps a uniform clean card low

</details>

<details>
<summary><strong>Scribbles and cover-ups</strong></summary>

Check colored and neutral modifications alongside clean controls.

[Open test source](../../AI/tests/test_tampering_content_alteration.py)

~~~sh
python -m pytest -q tests/test_tampering_content_alteration.py
~~~

- Defaced image p3 detection
- Defaced passport p5 detection
- Clean scanned documents not flagged as altered
- Clean aadhaar pdf not flagged as altered
- Synthetic digital scribble tampering

</details>

<details>
<summary><strong>Text changes</strong></summary>

Compare altered digits with legitimate typography and structured layouts.

[Open test source](../../AI/tests/test_tampering_text.py)

~~~sh
python -m pytest -q tests/test_tampering_text.py
~~~

- Clean scanned document text tampering low
- Clean ocr character comparison groups different font sizes
- Digit replacement and erasure detected
- Inserted text phrase inpainted patch detected
- Multipage pdf text tampering page attribution

</details>

<details>
<summary><strong>Stamp candidates</strong></summary>

Exercise the stamp detector independently of identity matching.

[Open test source](../../AI/tests/test_tampering_stamp.py)

~~~sh
python -m pytest -q tests/test_tampering_stamp.py
~~~

- Stamp no stamp
- Stamp clean detected
- Stamp non stamp rejection
- Stamp overlaps weighting
- Stamp debug outputs

</details>

<details>
<summary><strong>File history</strong></summary>

Inspect metadata extraction and the handling of absent tags.

[Open test source](../../AI/tests/test_tampering_metadata.py)

~~~sh
python -m pytest -q tests/test_tampering_metadata.py
~~~

- Metadata basic jpeg exif
- Metadata basic png
- Metadata software detection
- Metadata gps privacy
- Metadata timestamp consistency

</details>

<details>
<summary><strong>PDF page analysis</strong></summary>

Check page-level behavior and rendering.

[Open test source](../../AI/tests/test_tampering_pdf.py)

~~~sh
python -m pytest -q tests/test_tampering_pdf.py
~~~

- Is pdf detection
- Load and preprocess pdf
- Clean pdf not tampered
- Clean digital invoice pdf
- Clean scanned pdf

</details>

<details>
<summary><strong>Region localization</strong></summary>

Inspect geometric attribution independently of document classification.

[Open test source](../../AI/tests/test_tampering_localization.py)

~~~sh
python -m pytest -q tests/test_tampering_localization.py
~~~

- Calculate overlap ratio smaller
- Merge boxes
- Localize regions empty
- Localize regions no merge
- Localize regions overlapping merging

</details>

<details>
<summary><strong>Spatial correlation</strong></summary>

Verify that coordinate systems agree before combining boxes.

[Open test source](../../AI/tests/test_tampering_spatial_correlation.py)

~~~sh
python -m pytest -q tests/test_tampering_spatial_correlation.py
~~~

- Two overlapping detectors correlated
- Non overlapping regions stay separate
- Three overlapping detectors strong evidence
- Single detector weak evidence
- Coordinate scale mapping before iou

</details>

<details>
<summary><strong>Evidence fusion</strong></summary>

Inspect how the engine combines detector results.

[Open test source](../../AI/tests/test_tampering_fusion.py)

~~~sh
python -m pytest -q tests/test_tampering_fusion.py
~~~

- Clean image low evidence
- Tampered image high evidence
- Overlapping signals merged region
- Separate signals two regions
- Metadata only weak evidence

</details>

<details>
<summary><strong>Score separation</strong></summary>

Compare distributions and classification metrics on the test fixtures.

[Open test source](../../AI/tests/test_tampering_calibration.py)

~~~sh
python -m pytest -q tests/test_tampering_calibration.py
~~~

- Score calibration and distribution separation
- Confusion matrix and classification metrics
- Uploaded files forensic classification

</details>

<details>
<summary><strong>Generalization</strong></summary>

Exercise the broader scenarios across image and PDF inputs.

[Open test source](../../AI/tests/test_tampering_generalized.py)

~~~sh
python -m pytest -q tests/test_tampering_generalized.py
~~~

- Clean table document not flagged
- Clean qr code document not flagged
- Multipage pdf single tampered page

</details>
