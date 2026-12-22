# How forensic outcomes are selected

[All guides](../README.md#technical-guides) · [Detection pipeline](forensics.md) · [Maps](evidence.md) · [Six cases](cases.md)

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

| First applicable condition | Result | Provenance |
|---|---|---|
| Forensic evidence is unreliable | INCONCLUSIVE | Quality fallback |
| Semantic signals are present | SUSPICIOUS | Semantic fallback |
| Eligible calibrated model and valid thresholds | GENUINE, SUSPICIOUS or TAMPERED according to the thresholds | Versioned calibrated fusion |
| Rule-based risk is medium, high or critical | SUSPICIOUS | Hand-rule fallback |
| Remaining low-risk fallback | GENUINE | Hand-rule fallback |

A fallback GENUINE label only describes this detector path. It does not establish that every field was read or that the presenter was verified. The screening decision must also consider missing evidence.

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
