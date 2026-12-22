# Data storage and access controls

[All guides](../README.md#technical-guides) · [Architecture](architecture.md) · [API](api.md) · [Repository map](engineering.md)

## Data and privacy

### Database map

The [SQL migrations](../backend/src/database/migrations) describe the application records. Use the migration runner so dependent tables exist before inserts.

| Migration group | Records | Purpose |
|---|---|---|
| 001–008 | Users, roles, permissions, tokens and audit logs | Sessions and accountability |
| 009–011 | Organizations, members and invitations | Membership context |
| 012–015 | Documents, versions, processing status and jobs | Upload lifecycle |
| 016–019 | Extractions, analyses, findings and indicators | Source evidence |
| 020–024 | Tampering, face checks, risk, screening and watchlists | Decision inputs |
| 025–031 | Timestamps, skipped states, encryption metadata, lookup indexes and liveness statuses | Version handling and retrieval |
| 032–034 | Review queue cases/events, watchlist DOB/expiry/source, policies and session activity | Admin governance and enforced settings |

### Handling sensitive data

- **Audit log privacy**: Audit entries store actor ID, action, resource type/ID, timestamp, IP/user-agent summary, sanitized policy diffs (old vs new), and status metadata. The audit serializer recursively strips and **never stores** raw images, selfies, video frames, face crops, portraits, extracted OCR/document text, passwords, or raw access/refresh tokens.

- Keep file encryption keys separate from database backups. Losing the key can make stored versions unreadable.
- Use fictional documents for demos. Review exported files for identifiers before sharing screenshots.
- Enforce account and organization access on the server for lists, counts, previews and downloads.
- Keep live selfies, video frames and face crops out of persistent metadata and logs. Remove temporary files even on failure.
- Treat embeddings as sensitive data. Require explicit retention and deletion controls before gallery enrollment.

## File storage and integrity

The [storage service](../backend/src/services/storage.service.js) works with the [document encryption service](../backend/src/services/security/documentEncryption.service.js). The configured Cloudinary path stores an encrypted payload. Database version records include the fields needed to interpret it.

| Value | Purpose |
|---|---|
| SHA-256 | Compare original file bytes with retrieved plaintext |
| AES-256-GCM | Encrypt the document and authenticate the ciphertext |
| Initialization vector | Supply the per-encryption input required for decryption |
| Authentication tag | Detect a failed authenticated decryption |
| Key version | Identify which key version belongs to the stored payload |
| Storage reference | Locate the corresponding object |

Always configure an independent key. The repository includes development fallback behavior that must be removed or disabled before handling real identity material. Replacing an encryption key without migrating existing records can make historical versions unreadable.

## Organization membership and personal history

An organization establishes a workspace. A personal history screen should only list the signed-in uploader's own documents. The same restriction needs to apply to pagination counts, search, direct links, previews, version downloads and derived evidence.

**Two-account acceptance test**

1. Create two fictional accounts with membership in the same organization.
2. Sign in as the first account and upload a uniquely named fixture.
3. Confirm the uploader can open the document and its version history.
4. Sign out and enter the second account in the same browser.
5. Check the Vault, Analysis, Threats and Reports document lists.
6. Search for the unique filename and inspect the total count.
7. Try the original document link. It should disclose no document metadata.
8. Upload a different fixture as the second account and verify separation in both directions.

A shared operational review queue needs a separate authorized access policy. Never grant broad visibility through an uploader query parameter.
