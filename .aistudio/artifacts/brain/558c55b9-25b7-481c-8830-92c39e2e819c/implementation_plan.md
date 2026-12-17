# SignVault — Document Signing & Protected PDF Platform

A modern document signing workspace that lets senders upload PDFs or launch agreements from templates, place signature and form fields for one or more recipients, share secure signing links, and deliver cryptographically fingerprinted, flattened PDFs complete with an embedded Certificate of Completion.

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Choices from Clarification**
> - **Signing & Delivery**: Shareable signing links combined with downloadable finalized PDFs.
> - **PDF Protection**: Flattened PDF output with embedded signatures, SHA-256 cryptographic fingerprints, and an appended Certificate of Completion (audit trail).
> - **Accounts & Persistence**: User accounts and cloud-saved envelopes backed by Firebase Authentication and Cloud Firestore.
> - **Visual Aesthetic**: Crisp modern SaaS minimalism in white (`#FFFFFF` / `#F8FAFC`) and cobalt blue (`#1D4ED8`).

- **Confirmed Decision — Recipient Authentication on Signing Links**: Because the workspace uses Firebase Authentication (Google Sign-In) with strict Firestore security rules, recipients opening a shareable signing link authenticate with their Google account before signing. This binds a verified email identity (`email_verified`) directly into the legal audit trail and protects document data from unauthenticated scraping.
- **Confirmed Decision — Cloud PDF Storage Strategy**: Because Firebase provisions Firestore and Authentication (without a separate object storage bucket), uploaded source PDFs and sealed output PDFs are stored safely in chunked Firestore subcollections under each envelope (supporting multi-page PDFs up to several megabytes across devices and sessions).

---

## 1. Overview & Core Concept

- **What It Does**: SignVault provides an end-to-end electronic signature workflow modeled after enterprise e-signing platforms. Senders prepare agreements on a live interactive PDF canvas, assign color-coded recipients, distribute unique shareable signing links, track signing progress in real time, and download or verify tamper-evident sealed PDFs.
- **Target Audience / Persona**: Founders, legal/operations teams, freelancers, HR managers, and clients who need fast, verifiable PDF execution without risking editable annotation overlays.
- **Key Value**: Every signed field is permanently flattened into the PDF page content stream, paired with SHA-256 integrity hashing and an appended audit certificate, and verifiable at any time via a built-in PDF Integrity Verifier.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Authentication & Dashboard**:
   - Unauthenticated visitors see a focused sign-in gateway explaining SignVault's protection guarantees alongside a direct **Verify a Signed PDF** utility (accessible without needing an envelope owner account) and a Google Sign-In button.
   - Once signed in, the user lands on the **Dashboard & Envelopes** workspace displaying summary metrics (Awaiting Others, Action Required, Completed, Drafts) and a searchable, filterable envelope ledger.
2. **Envelope Creation & Field Placement Studio**:
   - User clicks **New Envelope**, uploads a local `.pdf` file or picks a pre-built legal template (Mutual NDA, Consulting Agreement, Employment Offer Letter), and adds one or more recipients (name, email, role, optional signing order).
   - The **Preparation Studio** renders every PDF page crisply on canvas. The sender drags or clicks to place `Signature`, `Initials`, `Date Signed`, `Full Name`, `Text`, and `Checkbox` fields assigned to specific recipients, adjusts dimensions, and toggles required flags.
   - Clicking **Send Envelope** locks the draft layout, generates per-recipient cryptographic signing tokens, and surfaces copyable shareable signing links.
3. **Recipient Signing Portal**:
   - Opening a shareable signing link verifies the token and loads the document in a clean, distraction-free signing studio with a guided **"Next Required Field"** navigation bar.
   - Clicking a signature or initials field opens the **Adopt Signature Modal** supporting three modes: **Draw** (smooth canvas stroke), **Type** (curated cursive/handwriting styles), or **Upload** (transparent/cropped signature image).
   - Upon completing all required fields and clicking **Finish & Protect PDF**, the system flattens all signatures and field values into the PDF, generates the Certificate of Completion page, computes SHA-256 digests, updates the envelope audit log, and provides immediate PDF download.
4. **PDF Integrity Verification**:
   - From the **Verify PDF** view, any sender or recipient can drop a downloaded PDF file to compute its live SHA-256 digest in-browser and validate it against the sealed envelope record, confirming zero post-signing modification.

### Visual Identity & Theme

- **Aesthetic Direction**: Crisp modern SaaS minimalism — disciplined Swiss-grid alignment, single-elevation surfaces with 1px hairline borders, generous whitespace, and clear visual hierarchy free of ornamental clutter.
- **Color Palette (60-30-10)**:
  - **60% Neutral Canvas**: `#FFFFFF` primary surfaces and `#F8FAFC` workspace desk background.
  - **30% Structural Surfaces**: `#F1F5F9` secondary panels, `#E2E8F0` hairline dividers, `#0F172A` primary ink, `#475569` secondary copy, `#64748B` muted metadata.
  - **10% Cobalt Accent**: `#1D4ED8` primary actions, active sidebar indicators, focus rings, and `#EFF6FF` soft cobalt selection tints.
  - **Semantic Status**: `#16A34A` (Completed / Verified), `#D97706` (Awaiting Signature), `#DC2626` (Declined / Voided / Mismatch) — always paired with explicit text labels and icons, never color alone or pill-badge clusters.
- **Typography & Hierarchy**:
  - **Display & UI Headings**: `Plus Jakarta Sans` (SemiBold 600 / Bold 700) with balanced headline wrapping.
  - **Body Prose & Controls**: `DM Sans` (Regular 400 / Medium 500) for dense scannability at `13px`–`15px`.
  - **Technical Identifiers & Metrics**: `JetBrains Mono` with `tabular-nums` for envelope IDs, SHA-256 hashes, timestamps, and dashboard counts.
- **Layout Structure**:
  - Fixed `256px` left workspace sidebar + single-row top header bar (contextual breadcrumbs on the left, single primary cobalt CTA on the right) + full-width main viewport (`1440px` desktop baseline, responsive collapse on narrower viewports).
  - Document Studio switches to a dedicated three-pane layout: Field & Recipient Palette (left), scrollable high-DPI PDF page stack on a neutral slate desk (center), and Field Inspector / Audit Summary (right).

### Interactive Feedback & Motion

- Sub-200ms hover and selection transitions (`cubic-bezier(0.16, 1, 0.3, 1)`), subtle skeleton placeholders while PDF pages or envelopes load, inline validation for missing recipient emails or unplaced required fields, and clear non-blocking completion banners when links are copied or PDFs are sealed.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Client-Side PDF Rendering & Flattening vs. Server-Only Processing**:
  - *Chosen Approach*: Use Mozilla PDF.js for high-DPI canvas page rendering and `pdf-lib` + Web Crypto (`crypto.subtle.digest`) for permanent PDF flattening, certificate page generation, and SHA-256 hashing directly in the browser, storing sealed output chunks in Firestore.
  - *Why*: Eliminates server-side Firestore Admin IAM dependencies on Starter Tier projects, avoids round-trip file upload latency during signing, and guarantees that the exact bytes downloaded by the user match the verified SHA-256 fingerprint.
  - *Alternatives Considered*: Server-side PDF rendering via headless Chromium or native bindings, which increases latency and fails without dedicated cloud storage or elevated IAM permissions.
- **Decision 2 — Two-Stage Cryptographic Fingerprinting**:
  - *Chosen Approach*: Compute (1) the **Source PDF SHA-256** at upload, (2) the **Signed Content SHA-256** across flattened pages before appending the certificate, embed both onto the appended Certificate of Completion page, and record (3) the **Final Sealed PDF SHA-256** of the complete downloadable PDF in Firestore.
  - *Why*: Because a file cannot contain its own SHA-256 digest, separating the embedded signed-content hash from the externally verifiable final-file hash makes tamper detection mathematically airtight.
- **Decision 3 — Token-Gated Subcollections & Hardened Firestore Rules**:
  - *Chosen Approach*: Store signing link metadata keyed by high-entropy random tokens (`signingLinks/{tokenId}` with `get`-only access and `list` disabled) alongside owner/recipient-scoped `envelopes/{envelopeId}` records, `recipients`, `fields`, `auditEvents`, and `pdfChunks` subcollections.
  - *Why*: Prevents envelope enumeration while allowing legitimate link holders and listed recipients to authenticate, view, and sign securely under strict schema validation.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### System & Component Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         SignVault Client SPA                            │
│                                                                         │
│  ┌──────────────┐   ┌────────────────────────────────────────────────┐  │
│  │ Auth Gate &  │   │                Workspace Shell                 │  │
│  │ Firebase SDK │──▶│  Sidebar Nav · Breadcrumb Header · Toast Bus   │  │
│  └──────────────┘   └──────┬───────────────┬──────────────┬──────────┘  │
│                            │               │              │             │
│             ┌──────────────▼──┐   ┌────────▼───────┐   ┌──▼──────────┐  │
│             │ Dashboard &     │   │ Preparation &  │   │ Verify PDF  │  │
│             │ Envelope Ledger │   │ Signing Studio │   │ Integrity   │  │
│             └─────────────────┘   └───┬────────┬───┘   └──────┬──────┘  │
│                                       │        │              │         │
│                          ┌────────────▼──┐  ┌──▼────────────┐ │         │
│                          │ PDF.js Canvas │  │ pdf-lib Seal  │ │         │
│                          │ Page Renderer │  │ & Audit Engine│ │         │
│                          └───────────────┘  └──────┬────────┘ │         │
│                                                    │          │         │
│                                             ┌──────▼──────────▼──────┐  │
│                                             │  Web Crypto SHA-256    │  │
│                                             │  Fingerprinter         │  │
│                                             └────────────────────────┘  │
└───────────────────────────────────────┬─────────────────────────────────┘
                                        │ Authenticated SDK + Rules
                                        ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                   Firebase Auth & Cloud Firestore                       │
│                                                                         │
│  /users/{uid}                                                           │
│  /envelopes/{envId} ──┬─ /pdfChunks/{chunkId}   (source & sealed bytes) │
│                       ├─ /fields/{fieldId}      (normalized coords)     │
│                       ├─ /recipients/{recId}    (roles & signed state)  │
│                       └─ /auditEvents/{evtId}   (immutable trail)       │
│  /signingLinks/{tokenId}                        (get-only token lookup) │
│  /verificationLedger/{sha256}                   (public hash proof)     │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Model & State

- **Envelope**: `id`, `ownerId`, `ownerName`, `ownerEmail`, `title`, `status` (`draft | sent | partially_signed | completed | voided`), `pageCount`, `sourceSha256`, `signedContentSha256`, `finalSealedSha256`, `recipientEmails` (bounded array for secure list queries), `createdAt`, `updatedAt`, `completedAt`.
- **Recipient**: `id`, `envelopeId`, `name`, `email`, `color`, `order`, `status` (`pending | viewed | signed | declined`), `tokenId`, `signedByUid`, `signedByEmail`, `signedAt`.
- **Field**: `id`, `envelopeId`, `recipientId`, `type` (`signature | initials | date | name | text | checkbox`), `pageIndex`, `xPct`, `yPct`, `widthPct`, `heightPct`, `required`, `value`, `signatureDataUrl` (compact PNG data URL), `completedAt`.
- **PDF Chunks**: Stored under `envelopes/{envelopeId}/pdfChunks/{kind}_{index}` (`kind`: `source` or `sealed`) with bounded base64 string slices (`<= 600KB` per document) to stay comfortably within Firestore's 1MB document limit.
- **Audit Events**: Append-only timeline (`created`, `sent`, `viewed`, `signed`, `sealed`, `voided`) with actor identity, server timestamp, and summary metadata.
- **Verification Ledger**: Keyed by `finalSealedSha256` storing non-PII integrity proof (`envelopeId`, `title`, `sealedAt`, `sourceSha256`, `signedContentSha256`, `signerCount`) so any recipient holding the final PDF can verify its authenticity without exposing private envelope documents.

### Security Safeguards

- Strict Firestore Security Rules enforcing verified Google authentication (`email_verified == true`), explicit key allowlists and size bounds on every write, immutable ownership/timestamp fields, terminal state locking once an envelope is `completed` or `voided`, and `get`-only access on token-indexed signing links and SHA-256 verification proofs.
- No sensitive secrets or admin bypass keys are exposed to the client; all document access relies on authenticated Firebase rules and cryptographic link tokens.

### Interactive Component & State Mapping

- **Dashboard & Ledger**: Queries owned envelopes and envelopes addressed to the signed-in user's email; supports live text search, status segmented filters, link copying, voiding drafts/sent envelopes, and one-click sealed PDF download.
- **Preparation Studio**: Validates PDF uploads (type, page count, size bounds), generates template PDFs cleanly on demand, tracks dirty field state locally to minimize Firestore writes, and commits batch writes on Save Draft or Send Envelope.
- **Signing Portal**: Resolves `token` from the URL via `signingLinks/{token}`, enforces sequential signing order if enabled, highlights remaining required fields, validates all required fields before sealing, triggers `pdf-lib` flattening + SHA-256 hashing, atomically records the completion state and verification proof, and unlocks the **Download Protected PDF** button.
- **PDF Integrity Verifier**: Accepts file drag-and-drop or file picker input, hashes the raw PDF bytes via Web Crypto `SHA-256`, looks up `verificationLedger/{hash}`, and renders a clear Verified or Mismatch report with side-by-side hash comparisons.
