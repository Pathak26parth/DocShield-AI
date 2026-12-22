# Face comparison and liveness

[All guides](../README.md#technical-guides) · [OCR and MRZ](ocr.md) · [Linked identities (design)](identity.md)

## Presenter verification

The [face service](../AI/face) separates detection, embeddings, comparison and liveness. The browser can request a challenge before submitting face evidence. A high similarity score cannot compensate for an incomplete challenge.

~~~mermaid
flowchart TD
  A[Capture portrait and challenge response] --> B{Usable capture?}
  B -->|No| C[Request a retake]
  B -->|Yes| D{Liveness established?}
  D -->|Uncertain| E[Hold for review]
  D -->|Yes| F[Compare presenter with document portrait]
  F --> G[Record comparison evidence]
~~~

This diagram describes the required decision policy. A successful face comparison does not authenticate the document itself.

[Camera challenge setup and tests](module4.md) · [Liveness trials](evaluation.md#liveness-trials)
