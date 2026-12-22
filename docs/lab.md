# Reproducing forensic analysis

[All guides](../README.md#technical-guides) · [Setup](setup.md) · [Tests](testing.md) · [Detector coverage](regressions.md) · [Evaluation](evaluation.md)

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

The [CLI bridge](../AI/image_tampering/forensic/cli.py) keeps machine-readable output on standard output and diagnostic messages on standard error. Avoid redirecting both streams into a JSON parser.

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
| [Tampered sample generator](../AI/image_tampering/tools/make_tampered.py) | Inspect how controlled edits are generated. |
| [Benchmark runner](../AI/image_tampering/tools/run_benchmark.py) | Exercise the benchmark workflow. |
| [Real-data evaluator](../AI/image_tampering/tools/eval_real.py) | Review evaluation logic for separately supplied labeled data. |
| [Fusion training](../AI/image_tampering/tools/train_fusion.py) | Inspect how feature-based training is separated from runtime selection. |
| [Calibration loader](../AI/image_tampering/calibration/loader.py) | Trace which configuration supplies the detector rules. |
