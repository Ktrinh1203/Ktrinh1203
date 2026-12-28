# NeuroLink V1.1 — Complete Feature Catalog (27 Domain Features)

**Purpose**: Authoritative inventory of all **27** domain features in `D:\Antigravity\Neurolink_V1.1`, separating **Implementation**, **Test**, **Runtime**, and **Deployed** status into independent dimensions so `IMPLEMENTED` never implies `TESTED`, `RUNTIME_VERIFIED`, or `DEPLOYED`.

**Status Taxonomy Legend**:
- **Implementation**: `IMPLEMENTED` | `PARTIALLY_IMPLEMENTED` | `NOT_IMPLEMENTED` | `BLOCKED` | `UNKNOWN`
- **Test**: `TESTED` *(automated tests passed against current or recorded baseline; staleness noted)* | `PARTIALLY_TESTED` *(partial suite or mock-only)* | `NOT_TESTED`
- **Runtime**: `RUNTIME_VERIFIED` *(observed running end-to-end in live local/loopback stack)* | `PARTIALLY_RUNTIME_VERIFIED` | `NOT_RUNTIME_VERIFIED`
- **Deployed**: `DEPLOYED` *(live public host)* | `NOT_DEPLOYED` *(all full-stack backend/DB/AI/IoT features)*

---

## 1. Master Feature Matrix (All 27 Features)

| ID | Feature Name | Domain | Implementation | Test | Runtime | Deployed | Mocked / Deferred |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FEAT-AUTH-01` | Session Auth & Password Mgmt | Auth & Profiles | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C/5D-A)* | `NOT_DEPLOYED` | No *(disabled on static GH Pages)* |
| `FEAT-AUTH-02` | User Profile, Avatar & Cover Media | Auth & Profiles | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C/5D-A)* | `NOT_DEPLOYED` | No *(local disk only)* |
| `FEAT-RBAC-01` | RBAC & Dual-Mode Switching | Roles & Modes | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5D-A)* | `NOT_DEPLOYED` | No *(sub-roles via regex)* |
| `FEAT-SOCIAL-01` | Communities & Specialty Boards | Social Community | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5D-A)* | `NOT_DEPLOYED` | **Yes** (`json` default; F-001) |
| `FEAT-SOCIAL-02` | Social Feed, Filtering, Spotlight & Follow | Social Community | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C/5D-A)* | `NOT_DEPLOYED` | No *(client regex categories)* |
| `FEAT-POST-01` | Posts, Media, Comments, Likes & Reports | Posts & Reactions | `PARTIALLY_IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C/5D-A)* | `NOT_DEPLOYED` | No *(bookmarking missing)* |
| `FEAT-MSG-01` | Direct Messaging & Real-Time Chat Dock | Messaging / Chat | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C/5D-A)* | `NOT_DEPLOYED` | No |
| `FEAT-CONS-01` | Clinical Consultations & Escrow Bounty | Consultations | `PARTIALLY_IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C/5D-A)* | `NOT_DEPLOYED` | No *(no cancel/refund API)* |
| `FEAT-VERIF-01` | Professional Verification & Admin FSM | Verification | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5D-A)* | `NOT_DEPLOYED` | No |
| `FEAT-VERIF-02` | Credential OCR Extraction & Comparison | Verification | `PARTIALLY_IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `PARTIALLY_RUNTIME_VERIFIED` | `NOT_DEPLOYED` | **Yes** (UTF-8/regex **stub**) |
| `FEAT-HEALTH-01` | Health Diary, Check-ins & Work Plan | EEG Health Hub | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C)* | `NOT_DEPLOYED` | No *(empty stats show defaults)* |
| `FEAT-HEALTH-02` | Layperson Abstracted EEG vs Pro View | EEG Health Hub | `IMPLEMENTED` | `NOT_TESTED` *(UI logic)* | `RUNTIME_VERIFIED` *(Phase 5D-A)* | `NOT_DEPLOYED` | No *(hardcoded doc shortcuts)* |
| `FEAT-EEG-VAULT-01` | Personal EEG Vault, CSV & Consent | EEG Data & Consent | `PARTIALLY_IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5D-A)* | `NOT_DEPLOYED` | **Yes** (`json` + no `EegRawArtifact`) |
| `FEAT-QEEG-01` | qEEG 5-Step Flow, Waveforms & Topomap | EEG Workspace | `IMPLEMENTED` | `TESTED` *(DEP-1/DEP-4C)* | `RUNTIME_VERIFIED` *(DEP-4D)* | `NOT_DEPLOYED` | **Yes** (5/6 curated synthetic) |
| `FEAT-QEEG-02` | Annotations, Sign-off & PDF Export | EEG Workspace | `PARTIALLY_IMPLEMENTED` | `TESTED` *(DEP-1 PDF)* | `PARTIALLY_RUNTIME_VERIFIED` | `NOT_DEPLOYED` | No *(`localStorage` only; Win font)* |
| `FEAT-RES-01` | Research Hub & Scholarly Contributions | Research & Data | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C)* | `NOT_DEPLOYED` | No *(static demo projects tab)* |
| `FEAT-RES-02` | Data Bank Marketplace & Credit Purchase | Research & Data | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C)* | `NOT_DEPLOYED` | No |
| `FEAT-RES-03` | Neural Training DB & ML Export Gate | Research & Data | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `PARTIALLY_RUNTIME_VERIFIED` | `NOT_DEPLOYED` | **Yes** (export blocked in `json` mode) |
| `FEAT-PAY-01` | Credit Wallet, Ledger, VietQR & Payouts | Credits & Payments | `PARTIALLY_IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C)* | `NOT_DEPLOYED` | **Yes** (`simulate-paid` + manual payout) |
| `FEAT-DEV-01` | Hardware Devices, Telemetry, WS & Sim | Devices & IoT | `PARTIALLY_IMPLEMENTED` | `TESTED` *(DEP-4C 161/161)* | `RUNTIME_VERIFIED` *(DEP-4D sim)* | `NOT_DEPLOYED` | No *(`GAP-01` missing; sim used)* |
| `FEAT-ECG-01` | ECG Signal Processing & ECG ML | ECG | `NOT_IMPLEMENTED` | `NOT_TESTED` *(reject only)* | `NOT_RUNTIME_VERIFIED` | `NOT_DEPLOYED` | **Yes** (absent / deferred) |
| `FEAT-AI-01` | AI/ML Stroke Classification & DSP Triage | AI / ML | `PARTIALLY_IMPLEMENTED` | `TESTED` *(DEP-1 22/22)* | `RUNTIME_VERIFIED` *(DEP-4D)* | `NOT_DEPLOYED` | **Yes** (uncalibrated heuristic; no N=1/LLM) |
| `FEAT-ADMIN-01` | Admin Console, Reports & Rewards Ops | Admin & Moderation | `PARTIALLY_IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5D-A)* | `NOT_DEPLOYED` | No *(no user mgmt/suspend UI)* |
| `FEAT-RT-01` | Notifications & Real-Time SSE Bus | Notifications & RT | `IMPLEMENTED` | `TESTED` *(DEP-4C/4D)* | `RUNTIME_VERIFIED` *(DEP-4D)* | `NOT_DEPLOYED` | No *(in-memory bus)* |
| `FEAT-SEARCH-01` | Global Search (Users, Pros, Posts) | Search | `IMPLEMENTED` | `TESTED` *(stale 2026-12-26)* | `RUNTIME_VERIFIED` *(Phase 5C)* | `NOT_DEPLOYED` | No |
| `FEAT-LAND-01` | Bilingual Landing & Static GH Pages | Public Landing | `IMPLEMENTED` | `NOT_TESTED` | `RUNTIME_VERIFIED` *(static build)* | `DEPLOYED` *(Landing ONLY)* | **Yes** (`VITE_STATIC_HOST=true`) |
| `FEAT-MOB-01` | Mobile App (Capacitor) & ESP32 Firmware | Mobile & Hardware | `IMPLEMENTED` | `PARTIALLY_TESTED` *(0 mobile; HIL/FW deferred)* | `NOT_RUNTIME_VERIFIED` *(Nov 2026 stale)* | `NOT_DEPLOYED` *(APK CI separate)* | **Yes** (preserved/deferred) |

---

## 2. Features That Exist Only Partially, As Stubs, Or Not At All

This section highlights every feature where surface UI or schema names can mislead non-specialist reviewers into thinking full production capability exists:

1. **ECG (`FEAT-ECG-01` — `NOT_IMPLEMENTED`)**: Zero ECG ML models, zero weights, zero ECG ingestion endpoints, and zero ECG UI exist. The only code occurrences of `ecg` are a decorative CSS keyframe `animate-[ecg-flow_...]` in [`LandingPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx#L127-L131) / [`AppShell.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx#L116-L120) and an explicit fail-closed `UNSUPPORTED_MODALITY` rejection in [`training-eligibility.policy.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/training-eligibility.policy.ts#L8).
2. **Credential OCR (`FEAT-VERIF-02` — `PARTIALLY_IMPLEMENTED` / Stub)**: [`ocr.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/ocr.service.ts#L91-L163) does **not** invoke Tesseract or any image/PDF OCR engine. It converts the uploaded file buffer to UTF-8 text and matches `OCR_TEXT_START...OCR_TEXT_END` markers or regex patterns. Scanned raster certificates (PNG/JPEG/WebP) fall back to `MANUAL_REVIEW_REQUIRED`.
3. **AI / ML Stroke Inference (`FEAT-AI-01` — `PARTIALLY_IMPLEMENTED`)**:
   - [`qeeg_service/models/stroke_3class_production_model.joblib`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/models/stroke_3class_production_model.joblib) (7,591 bytes) runs 3-class probabilities (`Control_Mimic`, `Ischemic_Stroke`, `Hemorrhagic_Stroke`), which [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1635-L1906) combines with hardcoded rules/thresholds into a 5-class layer explicitly flagged `outputType='EXPERIMENTAL_HEURISTIC_SCORE'`, `isCalibratedProbability=false`, `validationStatus='UNVALIDATED_FOR_CLINICAL_TRIAGE'`.
   - The optional **94 MB N=1 bundle** (`hospital_grade_n1_3state_bundle.joblib`, referenced at [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L83)) is **absent** from the repository.
   - **Zero LLM / generative AI** integration exists anywhere in the repo.
   - TypeScript fallback [`qeeg-dsp.engine.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/qeeg/qeeg-dsp.engine.ts#L1-L12) uses pure DSP heuristics (disabled by default via `QEEG_ALLOW_TS_FALLBACK=false`).
4. **VietQR Payments & Outbound Payouts (`FEAT-PAY-01` — `PARTIALLY_IMPLEMENTED`)**: While wallet locking and the HMAC-SHA256 hash-chained `CreditTransaction` ledger are real, top-up confirmation relies on an external webhook or the built-in `POST /api/payments/topup-orders/:orderCode/simulate-paid` sandbox endpoint. Bank payouts generate a payout VietQR URL for **manual admin transfer**—there is no automated bank transfer API.
5. **Hardware Devices & Key Rotation (`FEAT-DEV-01` — `PARTIALLY_IMPLEMENTED`)**: `GAP-01` confirmed—`rotate-key` endpoint and UI do **not** exist in [`devices.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts), [`devices.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.service.ts), or [`HardwareDevicePanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx). Rotating a device key requires deleting and recreating the device. `POST /api/devices/:id/ble-sync` is used only by `mobile/`, not the web UI.
6. **qEEG Annotations & Sign-off (`FEAT-QEEG-02` — `PARTIALLY_IMPLEMENTED`)**: Physician interval annotations and clinical sign-off (`confirmedAt`/`confirmedBy`) are saved **only in browser `localStorage`** (`neurolink_eeg_review_<caseId>` in [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L1993-L2031)), not in PostgreSQL. Python `GET /api/qeeg/export-pdf-summary` works only for curated case IDs (not uploaded CSVs) and breaks Vietnamese accents on Linux ([`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L70-L75)).
7. **Personal EEG Raw Vault (`FEAT-EEG-VAULT-01` — `PARTIALLY_IMPLEMENTED`)**: `EegRawArtifact` exists in [`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1214-L1243) (including `S3_COMPATIBLE` enum), but has **zero backend upload/download routes or S3 client code**. The personal vault tab renders synthetic preview waves and exports metadata+template CSVs rather than original uploaded signals.
8. **Missing Secondary Workflows**:
   - **Post Bookmarking (`FEAT-POST-01`)**: Not implemented in schema, API, or UI.
   - **Consultation Cancel / Refund (`FEAT-CONS-01`)**: `ConsultationStatus.CANCELLED` and `CreditTransactionType.CONSULTATION_REFUND` exist in Prisma, but no cancel/refund endpoint exists in [`consultations.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.routes.ts).
   - **Admin User Suspension UI (`FEAT-ADMIN-01`)**: Auth checks `AccountStatus.SUSPENDED`, but no Admin API or UI exists to search or suspend/unsuspend users; `/api/realtime/security-status` also has no Admin UI view.

> [!NOTE]
> **Scope Note on `mobile/` (`FEAT-MOB-01`)**: The `mobile/` workspace (React + Capacitor Android + Web Bluetooth GATT sync) is preserved on disk and builds via [`.github/workflows/build-android-apk.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/build-android-apk.yml), but is **explicitly excluded from Docker web builds** ([`.dockerignore`](file:///D:/Antigravity/Neurolink_V1.1/.dockerignore#L34)) and **out of scope for the web demo**.

---

## 3. Detailed Feature Cards (All 27 Features)

### Domain: Authentication & User Profiles

#### `FEAT-AUTH-01` — Session Authentication & Password Management
- **Description**: User registration, login (email or username), logout, current-user session hydration, and password change using `HttpOnly` SHA-256 `pbl4_sid` session cookies and CSRF tokens.
- **Frontend**: [`LoginPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L8-L30), [`RegisterPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RegisterPage.tsx), [`SettingsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/SettingsPage.tsx), [`AuthContext.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/AuthContext.tsx)
- **Backend API**: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/change-password` ([`auth.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/auth/auth.routes.ts#L24-L58))
- **Database / Store**: `User`, `Session` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L285-L367))
- **Required Role / Permission**: Public for register/login; active authenticated session for `/me` and `/change-password`.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`auth.test.ts` 14/14, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C/5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false` *(Real PG sessions + `bcryptjs`; blocked on static GitHub Pages when `VITE_STATIC_HOST=true`)*
- **Known Limitation**: No email verification, forgot-password/reset-password flow, or OAuth SSO.

#### `FEAT-AUTH-02` — User Profile, Avatar & Cover Media Management
- **Description**: View profiles at `/u/:username`, edit `displayName` and `bio`, upload/delete avatar and cover photos with magic-byte validation and polyglot signature scan.
- **Frontend**: [`ProfilePage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfilePage.tsx), [`SettingsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/SettingsPage.tsx#L72-L250)
- **Backend API**: `GET /api/users/:idOrUsername`, `PATCH /api/users/me`, `POST/DELETE /api/users/me/avatar`, `POST/DELETE /api/users/me/cover` ([`users.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/users.routes.ts#L56-L113))
- **Database / Store**: `User` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L285-L350)) + `UPLOAD_DIR` (`/uploads/*`)
- **Required Role / Permission**: Authenticated user (self only for mutations).
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`social.test.ts` / `auth.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C/5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false` | **Evidence**: [`upload.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/middleware/upload.ts#L17-L69), [`fileSecurity.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/lib/fileSecurity.ts#L18-L60)
- **Known Limitation**: Local disk storage only; no cloud object storage integration for avatar/cover.

### Domain: Roles & Mode Switching

#### `FEAT-RBAC-01` — Role-Based Access Control & Dual-Mode Switching (General vs Professional)
- **Description**: Server-side RBAC (`USER`, `ADMIN`, plus verified `ProfessionalProfile`) and client `ModeContext` toggling between General Mode and Professional Mode (`/dashboard`).
- **Frontend**: [`ModeContext.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/context/ModeContext.tsx#L22-L259), [`guards.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/auth/guards.tsx), [`AppShell.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx)
- **Backend API**: `GET /api/auth/me`, `POST /api/users/me/professional`, `DELETE /api/users/me/professional/:type` ([`users.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/users.routes.ts#L41-L53), [`professional.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/professional.service.ts#L7-L77))
- **Database / Store**: `User` (`Role`), `ProfessionalProfile` (`ProfessionalType`, `VerificationStatus`) ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L19-L39))
- **Required Role / Permission**: Verified `ProfessionalProfile` for Professional Mode & `/dashboard`; `ADMIN` for `/admin`.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`verification.test.ts`, `phase1_p0_security.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Fine-grained sub-roles (`DOCTOR`, `HEALTHCARE_WORKER`, `RESEARCHER`, `RESEARCH_STUDENT`) are inferred via regex heuristics on title/specialty in `ModeContext.tsx:22-42` rather than DB enums.

### Domain: Social Community

#### `FEAT-SOCIAL-01` — Communities & Specialty Boards
- **Description**: Browse general and verified-only clinical/research boards, join/leave communities with server verification checks on restricted boards.
- **Frontend**: [`CommunitiesPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/CommunitiesPage.tsx#L14-L150) (`/communities`)
- **Backend API**: `GET /api/communities`, `POST /api/communities/:id/join`, `DELETE /api/communities/:id/join` ([`communities.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/communities/communities.routes.ts#L20-L47))
- **Database / Store**: `Community`, `CommunityMember` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1245-L1279)) or `communities.json` via `state-store`.
- **Required Role / Permission**: Authenticated user; verified professional required to join `isVerifiedOnly` communities.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`phase5b`/`5c` tests, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(Defaults to `STATE_STORE_BACKEND=json`; `F-001` blocks `postgres` in production; UI initializes with `FALLBACK_COMMUNITIES` while loading)*
- **Known Limitation**: No dedicated community-scoped post feeds or member rosters in UI.

#### `FEAT-SOCIAL-02` — Social Feed, Category Filtering, Spotlight & Follow Graph
- **Description**: Infinite-scroll community & following feeds with clinical topic filtering, online verified professional spotlight sidebar, and follow/unfollow relationships.
- **Frontend**: [`FeedPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/FeedPage.tsx#L23-L150) (`/feed`), [`FollowButton.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/user/FollowButton.tsx)
- **Backend API**: `GET /api/posts`, `GET /api/community-insights/spotlight` ([`community-insights.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/community-insights/community-insights.routes.ts#L6-L9)), `POST/DELETE /api/users/:id/follow` ([`users.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/users/users.routes.ts#L18-L30))
- **Database / Store**: `Post`, `Follow`, `ProfessionalProfile` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L463-L540))
- **Required Role / Permission**: Authenticated in UI (`GET /api/posts` and spotlight readable on API).
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`social.test.ts` 7/7, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C/5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false` *(Topic filtering uses client-side regex on post text)*
- **Known Limitation**: No dedicated follower/following list modal or DB category column on `Post`.

### Domain: Posts, Comments & Reactions

#### `FEAT-POST-01` — Posts, Media Upload, Comments, Likes & Reporting
- **Description**: Create posts (up to 4 JPEG/PNG/WebP images), edit/delete posts, like/unlike, CRUD comments, copy share link, and file moderation reports.
- **Frontend**: [`CreatePostCard.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/feed/CreatePostCard.tsx), [`PostCard.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/feed/PostCard.tsx#L27-L120), [`CommentSection.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/feed/CommentSection.tsx)
- **Backend API**: `POST/GET/PATCH/DELETE /api/posts/*`, `POST/DELETE /api/posts/:id/like`, `GET/POST /api/posts/:id/comments`, `PATCH/DELETE /api/posts/comments/:commentId`, `POST /api/reports` ([`posts.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/posts/posts.routes.ts#L25-L128), [`moderation.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.routes.ts#L15-L20))
- **Database / Store**: `Post`, `PostMedia`, `Comment`, `PostLike`, `Report` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L463-L527))
- **Required Role / Permission**: Authenticated user; author for edit/delete (or `ADMIN` for delete).
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`social.test.ts` & `discovery_and_moderation.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C/5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Only single Like reaction; post bookmarking/saved posts is absent from schema, API, and UI.

### Domain: Messaging / Chat

#### `FEAT-MSG-01` — Direct Messaging & Real-Time Chat Dock
- **Description**: 1-to-1 direct conversations (unique `directKey`), paginated messages, `/messages` inbox, persistent `ChatPopupDock`, and SSE `message:new` push.
- **Frontend**: [`MessagesPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/MessagesPage.tsx#L12-L80), [`ChatPopupContext.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/messages/ChatPopupContext.tsx#L27-L72), [`ChatPopupDock.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/messages/ChatPopupDock.tsx)
- **Backend API**: `GET/POST /api/conversations`, `GET /api/conversations/:id`, `GET/POST /api/conversations/:id/messages` ([`messages.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/messages/messages.routes.ts#L17-L60))
- **Database / Store**: `Conversation`, `ConversationParticipant`, `Message` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L548-L584))
- **Required Role / Permission**: Authenticated conversation participant.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`messaging.test.ts` 3/3, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C/5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Text-only 1-to-1 chat (4,000 char max); no group chat, file/EEG attachments, or typing indicators.

### Domain: Consultations

#### `FEAT-CONS-01` — Clinical Consultations ('Hỏi bác sĩ') & Escrow Bounty
- **Description**: Create consultation tickets with optional credit bounty locked in escrow, attach personal `EegDataset` or `NeuralTrainingSample`, acute stroke red-flag triage, claim/reply by verified pros, and requester acceptance releasing bounty.
- **Frontend**: [`ConsultationsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ConsultationsPage.tsx#L86-L148) (`/consultations`)
- **Backend API**: `GET/POST /api/consultations`, `POST /api/consultations/:id/claim`, `POST /api/consultations/:id/replies`, `POST /api/consultations/:id/accept/:replyId` ([`consultations.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.routes.ts#L17-L58), [`consultations.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/consultations/consultations.service.ts#L119-L495))
- **Database / Store**: `ConsultationTicket`, `ConsultationReply`, `CreditWallet`, `CreditTransaction` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L917-L959))
- **Required Role / Permission**: Authenticated user to create/accept own ticket; Verified Professional (or `ADMIN`) to view queue/claim/reply; anti-self-claim enforced.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`unified_eeg_and_startup_pillars.test.ts`, `phase5d_referential_integrity.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C/5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: `ConsultationStatus.CANCELLED` and `CONSULTATION_REFUND` exist in Prisma, but NO cancel/refund endpoint exists in `consultations.routes.ts`; no follow-up chat thread beyond structured replies.

### Domain: Professional Verification

#### `FEAT-VERIF-01` — Professional Verification Submission & Admin FSM Dossier Review
- **Description**: Submit credentials (CCHN/ORCID, specialty, institution) with private SHA-256-hashed files; admin FSM review (`CLAIM`, `REQUEST_INFO`, `APPROVE`, `REJECT`, `REVOKE`) with anti-self-approval and immutable `VerificationAuditLog`.
- **Frontend**: [`SettingsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/SettingsPage.tsx), [`AdminPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx#L128-L629), [`ProfessionalBadge.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/user/ProfessionalBadge.tsx)
- **Backend API**: `GET /api/verifications/my`, `POST /api/verifications/submit`, `GET /api/verifications/:id/documents/:docId`, `GET/POST /api/admin/verifications/requests*` ([`verification.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.routes.ts#L25-L115), [`verification.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/verification.service.ts#L22-L377))
- **Database / Store**: `ProfessionalProfile`, `VerificationRequest`, `VerificationDocument`, `VerificationAuditLog` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L372-L457))
- **Required Role / Permission**: Authenticated user for own requests/docs; `ADMIN` (non-applicant) for review decisions.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`verification.test.ts` 12/12, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Legacy `PATCH /api/admin/verifications/:id` remains in `moderation.routes.ts:44-59` (returns 410 disabled in production).

#### `FEAT-VERIF-02` — Verification Document OCR Evidence Extraction & Comparison
- **Description**: Generates `OcrEvidenceDossier` on upload comparing extracted name, CCHN/ORCID, specialty, and keywords against claimed fields, shown side-by-side in `AdminPage`.
- **Frontend**: [`AdminPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx#L336-L480)
- **Backend API**: `buildDocumentEvidenceDossier` inside `POST /api/verifications/submit` ([`ocr.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/verification/ocr.service.ts#L91-L286))
- **Database / Store**: `VerificationDocument.ocrData` (`Json`, [`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L436))
- **Required Role / Permission**: `ADMIN` for comparison dossier.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`verification.test.ts` via text fixtures, stale `2026-12-26`) | Runtime: `PARTIALLY_RUNTIME_VERIFIED` | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(STUB: no Tesseract/image OCR engine; reads UTF-8 text or `OCR_TEXT_START...OCR_TEXT_END` markers only; raster images trigger `MANUAL_REVIEW_REQUIRED`)*
- **Known Limitation**: Cannot extract text from scanned certificate photos/PNGs/JPEGs.

### Domain: EEG Health Hub

#### `FEAT-HEALTH-01` — Health Diary ('Nhật ký sức khỏe'), Check-ins & Weekly Work Plan
- **Description**: Daily neuro check-ins (focus score, TAR, BSI, Alpha peak, sleep, stress, notes, optional `NeuralTrainingSample` link), trend chart, and weekly EEG work/recovery block planner CRUD.
- **Frontend**: [`MyHealthPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/MyHealthPage.tsx#L40-L265) (`/my-health`), [`PhysiologicalTrendChart.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PhysiologicalTrendChart.tsx)
- **Backend API**: `GET /api/self-service/overview`, `POST /api/self-service/check-ins`, `POST/PATCH/DELETE /api/self-service/work-plan` ([`self-service.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/self-service/self-service.routes.ts#L15-L48), [`self-service.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/self-service/self-service.service.ts#L9-L94))
- **Database / Store**: `HealthCheckIn`, `WorkingPlanBlock` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L961-L993))
- **Required Role / Permission**: Authenticated user (strictly owner-scoped).
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`unified_eeg_and_startup_pillars.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false` *(When 0 check-ins exist, `summaryStats` shows default baseline numbers: 82 focus, 1.15 TAR, 0.07 BSI, 7.5h sleep)*
- **Known Limitation**: No automatic sync from device telemetry into `HealthCheckIn`.

#### `FEAT-HEALTH-02` — Layperson Abstracted EEG Summary View vs Pro View
- **Description**: Dual-mode EEG view switching via `ModeContext`: General users see plain-language clarity, alertness, left-right balance, 4 state bars, and 'Send to Doctor' shortcuts; Verified Pros see the 5-step qEEG workstation.
- **Frontend**: [`PatientEegSummaryView.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/PatientEegSummaryView.tsx#L107-L433), [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx), [`EEGHubPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L464-L589)
- **Backend API**: Consumes `/api/qeeg/analyze-case`, `/api/qeeg/analyze-csv`, `/api/qeeg/save-to-platform`, `/api/eeg-datasets/:id/consent`.
- **Database / Store**: `EegDataset`, `NeuralTrainingSample`, `ConsultationTicket`
- **Required Role / Permission**: Authenticated user (General) vs Verified Professional (Pro).
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `NOT_TESTED` *(UI logic)* | Runtime: `RUNTIME_VERIFIED` (Phase 5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Quick-share doctor buttons in `PatientEegSummaryView.tsx:107-123` hardcode `dr_minh`, `prof_lan`, `bs_noitru_khang`.

### Domain: EEG Data Storage & Permissions

#### `FEAT-EEG-VAULT-01` — Personal EEG Vault, CSV Upload, Truncation Guards & Consent Control
- **Description**: Personal EEG dataset registry, CSV upload (350,000-char client truncation, 30s server cap), explicit consent grant/revoke per verified professional, access audit history, and metadata CSV export.
- **Frontend**: [`EEGHubPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/EEGHubPage.tsx#L191-L417), [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx)
- **Backend API**: `GET/POST /api/eeg-datasets/my`, `GET /api/eeg-datasets/workspace`, `GET /api/eeg-datasets/:id`, `POST/DELETE /api/eeg-datasets/:id/consent`, `POST /api/qeeg/analyze-csv`, `POST /api/qeeg/save-to-platform` ([`eeg-access.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.routes.ts#L33-L99), [`eeg-access.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/eeg/eeg-access.service.ts#L162-L350))
- **Database / Store**: `EegDataset`, `ConsentPolicyVersion`, `EegConsentGrant`, `EegAccessAuditLog`, unimplemented `EegRawArtifact` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L1100-L1243)) or `eeg_datasets.json`.
- **Required Role / Permission**: Owner only for grant/revoke; Owner or Consented Verified Pro for read.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`phase3_eeg_integrity_and_consent.test.ts` & `phase5*`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(Default `json` store; `EegRawArtifact` has no upload/storage route; personal tab draws synthetic preview waves; no share links or QR sharing)*
- **Known Limitation**: Raw CSV/EDF/BDF artifacts are not stored; personal tab exports metadata+template CSV rather than original raw signals.

### Domain: EEG Workspace & Signal Analysis

#### `FEAT-QEEG-01` — qEEG Workstation 5-Step Reading Flow, Waveforms, Topomap & Filters
- **Description**: 5-step reading flow (Overview, EEG Waves, QEEG Analysis, AI Triage, Impression & Report), interactive multi-channel SVG waveform viewer, 19-channel 2D spherical-spline cortical topomap, PSD/BSI/DAR/TAR/PRI/wPLI metrics, and 50 Hz notch/time-window controls.
- **Frontend**: [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L92-L98), [`BrainWaveformViewer.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/BrainWaveformViewer.tsx#L136-L160), [`CorticalTopomap2D.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/CorticalTopomap2D.tsx), [`App.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/App.tsx#L121-L124)
- **Backend API**: `GET /api/qeeg/health`, `GET /api/qeeg/cases`, `POST /api/qeeg/analyze-case`, `POST /api/qeeg/analyze-csv`; Express also serves `GET /clinical-workstation` ([`app.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/app.ts#L119-L126))
- **Database / Store**: Transient; saves to `NeuralTrainingSample` + `EegDataset` via `/api/qeeg/save-to-platform`.
- **Required Role / Permission**: Authenticated user or device/Node-RED ingest; Pro UI gated by `ModeContext`.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`test_qeeg_service.py` 22/22 in DEP-1, `dep4c` unit tests) | Runtime: `RUNTIME_VERIFIED` (`DEP-4D` `2026-12-27`) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(5 of 6 curated cases in `qeeg_service/app.py:113-224` are `SYNTHETIC_DEMO`; 1 is a pre-recorded TI ADS1299 CSV; montage fixed to 6 channels -> 19)*
- **Known Limitation**: Montage re-referencing (bipolar vs CAR) cannot be switched interactively; direct Express `/clinical-workstation` serves an older standalone HTML file while SPA redirects to `/eeg-hub?view=workspace&fullscreen=1`.

#### `FEAT-QEEG-02` — Waveform Annotations, Physician Confirmation & PDF Report Export
- **Description**: System-detected artifact/abnormal markers + physician interval annotations, clinical sign-off, client A4 HTML print-to-PDF report, and Python ReportLab 1-page PDF summary for curated cases.
- **Frontend**: [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx#L1993-L2031), [`endpoints.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/api/endpoints.ts#L578-L579)
- **Backend API**: `GET /api/qeeg/export-pdf-summary` ([`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L2606-L2643))
- **Database / Store**: Browser `localStorage` (`neurolink_eeg_review_<caseId>`); summary text copied to `EegDataset.clinicalNote` on save.
- **Required Role / Permission**: Verified Pro for physician review; authenticated user for export.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (DEP-1 ReportLab 3 PDF cases on Windows) | Runtime: `PARTIALLY_RUNTIME_VERIFIED` *(Windows only; Linux font untested)* | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Physician annotations & confirmation (`confirmedAt`/`confirmedBy`) persist ONLY in browser `localStorage`, NOT PostgreSQL; ReportLab endpoint works only on curated caseIds and breaks Vietnamese accents on Linux (`C:/Windows/Fonts/arial.ttf`).

### Domain: Research Hub, Databank & Neural DB

#### `FEAT-RES-01` — Research Hub & Peer-Reviewed Scholarly Contributions
- **Description**: Verified professionals submit published posts as scholarly contributions across 5 categories, resubmit/withdraw, view publications; admins score on 5 criteria (1-5) and disburse Credit rewards.
- **Frontend**: [`ContributionsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ContributionsPage.tsx#L61-L120), [`ProfessionalDashboardPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/ProfessionalDashboardPage.tsx#L58-L75), [`AdminPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx#L1757-L1899)
- **Backend API**: `/api/contributions/*` & `/api/admin/rewards/contributions/*` ([`contributions.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/contributions/contributions.routes.ts#L20-L104))
- **Database / Store**: `Contribution`, `ContributionReview`, `CreditTransaction` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L647-L694))
- **Required Role / Permission**: Verified Pro for submit/resubmit/withdraw; `ADMIN` for claim & review.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`contributions_and_rewards.test.ts` 7/7, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: `ContributionsPage` 'projects' tab and `ProfessionalDashboardPage` `RESEARCH_PROJECTS_LEDGER` hold static demo project listings.

#### `FEAT-RES-02` — Data Bank Marketplace (Dataset Listings & Credit Purchases)
- **Description**: Verified pros publish de-identified EEG dataset CSV packages with credit pricing; buyers atomically unlock/download CSV payloads with royalty payout to author.
- **Frontend**: [`DataBankMarketplacePanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/DataBankMarketplacePanel.tsx#L40-L120) (`/eeg-hub?tab=databank`)
- **Backend API**: `GET /api/databank`, `GET /api/databank/:id`, `POST /api/databank`, `POST /api/databank/:id/purchase` ([`databank.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.routes.ts#L15-L41), [`databank.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/databank/databank.service.ts#L41-L120))
- **Database / Store**: `DataBankListing`, `DataBankPurchase`, `CreditWallet`, `CreditTransaction` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L878-L915))
- **Required Role / Permission**: Authenticated user to browse/purchase; Verified Pro + data owner (or consented) to publish.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`unified_eeg_and_startup_pillars.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: CSV payload stored in PostgreSQL `payloadCsvJson` text column rather than object storage.

#### `FEAT-RES-03` — Neural Training Database & Fail-Closed ML Eligibility Export
- **Description**: Repository of 80-feature EEG samples (`TRAIN`/`VALIDATION`/`TEST`/`EXTERNAL_HOLDOUT`), peer clinical verification (anti-self-verify), and gated JSON/CSV export enforcing `nl-training-eligibility-v1` and `AI_TRAINING` consent.
- **Frontend**: [`NeuralDatabasePanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/NeuralDatabasePanel.tsx#L82-L120) (`/eeg-hub?tab=neural-db`)
- **Backend API**: `GET /api/neural-db/stats`, `GET/POST /api/neural-db/samples`, `GET /api/neural-db/samples/:id`, `PATCH /api/neural-db/samples/:id/verify`, `GET /api/neural-db/export` ([`neural-db.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/neural-db/neural-db.routes.ts#L16-L73))
- **Database / Store**: `NeuralTrainingSample`, `EegConsentGrant` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L844-L876))
- **Required Role / Permission**: Verified Professional (or `ADMIN`) for stats, all samples, verification, and export.
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`phase5d_c21_training_eligibility.test.ts` 8/8, `*.spec.ts` 5/5, stale `2026-12-26`) | Runtime: `PARTIALLY_RUNTIME_VERIFIED` | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(Export fails closed with `CONSENT_METADATA_UNAVAILABLE` whenever `STATE_STORE_BACKEND != postgres`)*
- **Known Limitation**: Eligible exports yield 0 rows in default `json` mode; `F-001` blocks `postgres` in production.

### Domain: Credits, Wallet & Payments

#### `FEAT-PAY-01` — Credit Wallet, Immutable Hash-Chained Ledger, VietQR Top-Up, P2P & Payouts
- **Description**: Multi-bucket `CreditWallet` (`promo`, `purchased`, `earned`, `locked`), HMAC-SHA256 hash-chained `CreditTransaction` ledger with integrity verify, starter grant, VietQR top-up + HMAC bank webhook, sandbox `simulate-paid`, P2P transfers, bank payout requests, and reward catalog redemption.
- **Frontend**: [`RewardsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/RewardsPage.tsx#L45-L120) (`/rewards`), [`EmbeddedQrCode.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/wallet/EmbeddedQrCode.tsx), [`AdminPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx)
- **Backend API**: `/api/rewards/*`, `/api/payments/*`, `POST /api/payments/webhook/bank-transfer`, `/api/admin/rewards/*` ([`payments.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/payments/payments.routes.ts#L20-L119), [`rewards.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/rewards.routes.ts#L11-L46))
- **Database / Store**: `CreditWallet`, `CreditTransaction`, `PaymentOrder`, `PayoutRequest`, `RewardCatalog`, `RewardRedemption` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L696-L838))
- **Required Role / Permission**: Authenticated non-admin for user wallet/topup/P2P/payout/redeem; `ADMIN` for payout review, catalog, redemptions, adjustments.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`fintech_security_and_payments.test.ts` 10/10, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(Built-in `simulate-paid` sandbox endpoint; payouts generate QR for manual admin transfer without bank API disbursement; `payoutEnabled` false by default)*
- **Known Limitation**: No automated bank polling or outbound bank transfer API.

### Domain: Device Management & Telemetry

#### `FEAT-DEV-01` — Hardware Device Management, Telemetry, WS/Node-RED Gateway & Simulator
- **Description**: Device registration (one-time API key + SHA-256 hash), live 8-ch SSE waveform, RFC 6455 `/ws/hardware` + Node-RED 197B binary decoder, packet diagnostics, bidirectional command/ACK lifecycle, built-in simulator, session capture, and BLE field sync endpoint.
- **Frontend**: [`HardwareDevicePanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/HardwareDevicePanel.tsx#L713-L1082) (`/eeg-hub?tab=device`)
- **Backend API**: `/api/devices/*`, `/api/devices/ingest/*`, `WS /ws/hardware`, Node-RED (`/ws/hardware`, `POST /device/command`, `GET /gateway/status`) ([`devices.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/devices.routes.ts#L63-L278), [`hardware.ws.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/devices/hardware.ws.ts#L31-L250), [`flows.json`](file:///D:/Antigravity/Neurolink_V1.1/node_red/flows.json#L1-L277))
- **Database / Store**: `HardwareDevice`, `DeviceTelemetryLog`, `DeviceAlert`, `DeviceRecordingSession` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L999-L1094))
- **Required Role / Permission**: Device owner or `ADMIN` for management; `x-nodered-secret` or `x-device-key` for ingest.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`DEP-4C` 161/161 unit suite) | Runtime: `RUNTIME_VERIFIED` (`DEP-4D` `2026-12-27` w/ simulator; `PHYSICAL_HIL = NOT PERFORMED`) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false` *(Real gateway + simulator `POST /:id/simulate` + Node-RED Tab 4)*
- **Known Limitation**: `GAP-01`: `rotate-key` endpoint/UI is NOT implemented; `POST /api/devices/:id/ble-sync` is mobile-only.

### Domain: ECG Functionality

#### `FEAT-ECG-01` — ECG Signal Processing & ECG ML Inference
- **Description**: ECG waveform ingestion, DSP analysis, or ECG ML classification.
- **Frontend**: None *(only CSS animation name `ecg-flow` on SVG in `LandingPage.tsx:130` & `AppShell.tsx:119`)*
- **Backend API**: None *(`training-eligibility.policy.ts:8,42,141` defines `'ECG'` solely to reject as `UNSUPPORTED_MODALITY`)*
- **Database / Store**: None
- **Required Role / Permission**: N/A
- **Statuses**: Implementation: `NOT_IMPLEMENTED` | Test: `NOT_TESTED` *(fail-closed reject only)* | Runtime: `NOT_RUNTIME_VERIFIED` | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(Entirely absent / deferred)*
- **Known Limitation**: No ECG model, weights, endpoints, or UI exist.

### Domain: AI / ML Functionality

#### `FEAT-AI-01` — AI/ML Stroke Classification & Quantitative DSP Triage
- **Description**: FastAPI loads `stroke_3class_production_model.joblib` (7,591 B, `TwoStageHierarchicalStrokeClassifier`) for 3-class probabilities with 19-channel spline interpolation and 4-tier anti-tPA safety gate, feeding a 5-class rule/heuristic classifier (plus TS DSP fallback when Python is down and enabled).
- **Frontend**: [`QeegStudioPanel.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/QeegStudioPanel.tsx) (Step 4), [`CorticalTopomap2D.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/eeg/CorticalTopomap2D.tsx)
- **Backend API**: `POST /api/qeeg/analyze-case`, `POST /api/qeeg/analyze-csv` -> [`qeeg_service/app.py`](file:///D:/Antigravity/Neurolink_V1.1/qeeg_service/app.py#L1635-L1906)
- **Database / Store**: Transient (optional save to `NeuralTrainingSample`)
- **Required Role / Permission**: Authenticated user or device/Node-RED ingest.
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`test_qeeg_service.py` 22/22 in DEP-1) | Runtime: `RUNTIME_VERIFIED` (`DEP-4D` `2026-12-27`) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `true` *(Uncalibrated 5-class heuristic `UNVALIDATED_FOR_CLINICAL_TRIAGE`; 94 MB N=1 bundle missing; TS fallback has zero ML weights; zero LLM)*
- **Known Limitation**: Cannot be marketed or used as clinically calibrated triage; no LLM assistant.

### Domain: Admin & Moderation

#### `FEAT-ADMIN-01` — Admin Console, Moderation Reports & Rewards Operations
- **Description**: 5-tab Admin console: verification dossier queue, contribution review, reward catalog & redemptions, wallet adjustments & payouts, and content moderation reports.
- **Frontend**: [`AdminPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/AdminPage.tsx#L632-L749) (`/admin`)
- **Backend API**: `/api/admin/reports*`, `/api/admin/verifications/requests*`, `/api/admin/rewards/*`, `/api/payments/payout-requests/:id/review`, `GET /api/realtime/security-status` ([`moderation.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/moderation/moderation.routes.ts#L23-L37), [`admin-rewards.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/rewards/admin-rewards.routes.ts#L15-L74))
- **Database / Store**: `Report`, `VerificationRequest`, `Contribution`, `RewardCatalog`, `RewardRedemption`, `CreditWallet`, `PayoutRequest`
- **Required Role / Permission**: `Role.ADMIN`
- **Statuses**: Implementation: `PARTIALLY_IMPLEMENTED` | Test: `TESTED` (`discovery_and_moderation.test.ts` & `verification.test.ts`, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5D-A) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: No admin user search or suspension (`AccountStatus.SUSPENDED`) API/UI; `/api/realtime/security-status` has no UI panel.

### Domain: Notifications & Real-Time

#### `FEAT-RT-01` — Notifications & Real-Time SSE Event Bus
- **Description**: SSE `/api/realtime/stream` pushing `message:new`, `notification:new`, `payment:paid`, `wallet:updated`, and `device:*` events; `/notifications` page with unread badge & mark-read actions.
- **Frontend**: [`NotificationsPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/NotificationsPage.tsx#L53-L70), [`useRealtimeEvents.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/useRealtimeEvents.ts#L64-L120), [`realtimeLifecycle.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/features/realtime/realtimeLifecycle.ts)
- **Backend API**: `GET /api/realtime/stream`, `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all` ([`realtime.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/realtime/realtime.routes.ts#L7-L30), [`notifications.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/notifications/notifications.routes.ts#L10-L28))
- **Database / Store**: `Notification` ([`schema.prisma`](file:///D:/Antigravity/Neurolink_V1.1/server/prisma/schema.prisma#L592-L612)) + in-memory `realtimeBus`
- **Required Role / Permission**: Authenticated user (scoped to recipient `userId`).
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`DEP-4C` / `DEP-3` unit tests) | Runtime: `RUNTIME_VERIFIED` (`DEP-4D` `2026-12-27` SSE restart recovery) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Single-instance in-memory `realtimeBus` (not Redis pub/sub); `NotificationsPage.getIcon` handles 7 of 9 `NotificationType` values.

### Domain: Search

#### `FEAT-SEARCH-01` — Global Search (Users, Verified Professionals, Posts, Communities)
- **Description**: Search users, verified pros (filterable by type & specialty), published posts (ILIKE), and communities.
- **Frontend**: [`SearchPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/SearchPage.tsx#L50-L98), [`AppShell.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/components/layout/AppShell.tsx#L433-L456)
- **Backend API**: `GET /api/search` ([`search.routes.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/search/search.routes.ts#L7-L19), [`search.service.ts`](file:///D:/Antigravity/Neurolink_V1.1/server/src/modules/search/search.service.ts#L14-L120)), `GET /api/communities`
- **Database / Store**: `User`, `ProfessionalProfile`, `Post`, `Community`
- **Required Role / Permission**: Authenticated in SPA (`GET /api/search` readable on API).
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `TESTED` (`discovery_and_moderation.test.ts` 4/4, stale `2026-12-26`) | Runtime: `RUNTIME_VERIFIED` (Phase 5C) | Deployed: `NOT_DEPLOYED`
- **Mocked / Deferred**: `false`
- **Known Limitation**: Does not search DataBank listings or NeuralTrainingSample datasets.

### Domain: Public Landing Page

#### `FEAT-LAND-01` — Bilingual Public Landing Page & Static GitHub Pages Preview
- **Description**: Public bilingual (VI/EN) landing page at `/` with interactive experience tabs and EEG Alpha visual; CI deploys static showcase to GitHub Pages with `VITE_STATIC_HOST=true`.
- **Frontend**: [`LandingPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LandingPage.tsx#L186-L320), [`landingContent.ts`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/landingContent.ts), [`LoginPage.tsx`](file:///D:/Antigravity/Neurolink_V1.1/client/src/pages/LoginPage.tsx#L64-L92)
- **Backend API**: None *(CI via [`.github/workflows/deploy-pages.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/deploy-pages.yml#L33-L43))*
- **Database / Store**: None
- **Required Role / Permission**: Public
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `NOT_TESTED` | Runtime: `RUNTIME_VERIFIED` (static build) | Deployed: `DEPLOYED` *(GitHub Pages landing-page showcase ONLY)*
- **Mocked / Deferred**: `true` *(`VITE_STATIC_HOST=true` disables login/registration on GitHub Pages)*
- **Known Limitation**: GitHub Pages is static-only with zero live API/database.

### Domain: Mobile & Hardware Subprojects

#### `FEAT-MOB-01` — Companion Mobile App (Capacitor Android + BLE Field Sync) & Hardware Firmware
- **Description**: Preserved standalone `mobile/` workspace (BLE GATT field sync to `POST /api/devices/:id/ble-sync`, offline queue, Android APK CI) and `hardware/` ESP32-ADS1299 Arduino firmware + Python serial/WS bridge.
- **Frontend / Firmware**: [`mobile/src/App.tsx`](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/App.tsx#L103-L182), [`useBleFieldSync.ts`](file:///D:/Antigravity/Neurolink_V1.1/mobile/src/hooks/useBleFieldSync.ts#L106), [`.github/workflows/build-android-apk.yml`](file:///D:/Antigravity/Neurolink_V1.1/.github/workflows/build-android-apk.yml), [`esp32_ads1299_bringup.ino`](file:///D:/Antigravity/Neurolink_V1.1/hardware/firmware/esp32_ads1299_bringup/esp32_ads1299_bringup.ino)
- **Backend API**: Shares Express API (`/api/auth`, `/api/devices/:id/ble-sync`, `/ws/hardware`)
- **Database / Store**: `HardwareDevice`, `DeviceTelemetryLog`, `DeviceRecordingSession`
- **Required Role / Permission**: Authenticated user / device owner
- **Statuses**: Implementation: `IMPLEMENTED` | Test: `PARTIALLY_TESTED` *(0 mobile unit tests; 24/24 `test_v3_studio_and_bridge.py` passed, 3 other hardware pytest files not run in DEP-2D.1..4D; `arduino-cli` preprocess FAILED in DEP-4A)* | Runtime: `NOT_RUNTIME_VERIFIED` *(Nov 2026 screenshots stale; `PHYSICAL_HIL = NOT PERFORMED`)* | Deployed: `NOT_DEPLOYED` *(excluded from Docker web builds; APK CI separate)*
- **Mocked / Deferred**: `true` *(Preserved/deferred out of web demo scope; includes `simulateOutdoorBleCapture()` demo mode)*
- **Known Limitation**: BLE sync UI is only wired in `mobile/`, not in `client/`; firmware compilation (`DEP-4B`) deferred.
