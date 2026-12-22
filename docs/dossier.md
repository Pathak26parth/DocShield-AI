# Case evidence and export design

[All guides](../README.md#technical-guides) · [Gallery](demo.md) · [Officer tools](workflows.md)

## Evidence dossier

A **per-document evidence and audit dossier** reconstructs one screening decision. The [Reports generator](../frontend/src/lib/pdfReportGenerator.ts) prepares a broader summary. Their audiences and data requirements differ.

| Single case | Summary report |
|---|---|
| Which version did the officer examine? | Which records are included? |
| What did OCR read and which checks disagreed? | How are the loaded records distributed by outcome? |
| Which region needs inspection? | How many records still need attention? |
| What did the officer decide and why? | What time period and filters were used? |

### Design for the exported PDF

1. **Case details** — Scan ID, document type, version, officer, timestamp and full SHA-256.
2. **Decision** — System verdict, separate officer resolution, score breakdown and outstanding checks.
3. **Visual evidence** — Role-permitted document image, heatmap, flagged boxes and page references.
4. **Field evidence** — OCR confidence, normalized values, validation rules and MRZ discrepancies.
5. **Linked evidence** — Duplicate, reuse, identity and passport–visa findings with authorized references.
6. **Audit trail** — Stage timing, resolution notes, limitations and recommended action. Exclude live selfies and liveness footage.

### Worked case · unreadable capture

**Observation** — Glare obscures the expiry date. The machine-readable line cannot be reconstructed reliably. The photograph alone cannot resolve those fields.

**Officer summary in English** — The expiry date could not be read. Request a clearer image of the original document.

**Officer summary in Hindi** — समाप्ति तिथि पढ़ी नहीं जा सकी। मूल दस्तावेज़ की अधिक स्पष्ट तस्वीर माँगें।

The bilingual design maps each sentence to a recorded finding through a phrase table. If a field has no evidence, omit the corresponding conclusion. Test PDF rendering with real Hindi text before using a multilingual export.

### Design for two evidence graphs

- **Case graph** — Select a field to trace its OCR region, confidence, validation rule, forensic overlap and contribution to the verdict. Show the same information in accessible cards.
- **Identity graph** — Connect authorized face clusters, numbers, names and hashes. Highlight one face linked to multiple identities or the same name with different birth dates. Selecting a node should list the permitted scans.
