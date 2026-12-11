# ImageProx — Full Specs & Build Plan (Local-First Voice & Media Studio)

> **Vision:** Pivot from direct AI API integrations (BYOK/OAuth/proxy) to a **100% client-side, privacy-first, $0-runtime-cost Media & Document Studio** that executes real actions via a **voice-enabled, deterministic workflow engine**—deployable on **Vercel Free (Hobby)**.

---

## 1. Core Principles & Architecture

1. **Zero Mandatory AI APIs at Runtime:**
   - All core features run locally in the browser (Canvas DSP, WebAssembly codecs, local workers, IndexedDB).
   - No API keys, no server-side database, no token costs, and full offline/PWA support.
2. **Deterministic "Agent-Like" Execution Engine (The Body):**
   - **Natural-Language & Slash-Command Parser** ([`src/lib/studioAgent.ts`](../src/lib/studioAgent.ts), [`src/lib/aiCommands.ts`](../src/lib/aiCommands.ts)): Expanded intent rules, synonyms, and multi-step chains (trained/authored with AI during development, executed deterministically at runtime).
   - **Goal-Checking Loop:** Instead of single-pass execution, the engine measures outputs (e.g., actual byte size, dimensions) and iteratively adjusts parameters (quality, scale, format) until user constraints (e.g., *"under 250 KB"*) are met.
   - **Saved Macros / "Skills":** Multi-step workflows stored as JSON recipes in `localStorage` / IndexedDB (`idb-keyval`) so users can replay complex pipelines in 1 click or 1 voice command.
3. **Honest UX for Generative Tasks:**
   - Local DSP ([`src/lib/restore.ts`](../src/lib/restore.ts)) is scoped honestly as **Local Enhance (Deblur, Denoise, Auto-Color)**—not physical tear/stain reconstruction.
   - For severe physical damage (tears, peeled emulsion, heavy water stains), offer a **smart pre-cropped handoff**: auto-crop/deskew the physical print first, copy an identity-locked restoration prompt, and let the user drop the restored image back in for compression/comparison/export.

---

## 2. Feature Specifications

### Phase 1: Voice Assistant, Cleanup & Goal-Checking Loop
- **Voice Command Input (`useVoiceCommand` hook):**
  - Uses browser-native Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with graceful fallback/hidden state on unsupported browsers.
  - Mic toggle button in [`StudioAssistant.tsx`](../src/components/ai/StudioAssistant.tsx) with live interim transcript, language sync (from `i18next`), and auto-submit or edit-before-run mode.
- **Goal-Checking Compression/Resize Loop:**
  - Supports target constraints: `maxSizeKB` / `maxSizeMB`, exact width/height, and minimum quality floor.
  - Loop (max 5 iterations): compress → inspect `blob.size` → step down quality or scale if over budget → return best match with summary stats.
- **AI Simplification & Honest `/restore`:**
  - Remove/archive unused BYOK/OAuth/proxy complexity if no longer needed (or keep only the lightweight external prompt handoff).
  - Rename `/restore` local action to **Enhance & Deblur**, and add a clear notice + pre-crop handoff when users ask to fix physical tears/stains.
- **Saved Multi-Step Recipes (Macros):**
  - Store user-created command chains in [`src/lib/customPresets.ts`](../src/lib/customPresets.ts) / `idb-keyval` with name, icon, steps, and optional voice trigger phrase.

---

### Phase 2: Privacy & Manual Cleanup Tools
- **Blur / Pixelate / Redact Brush:**
  - Canvas overlay tool in editor modal supporting **Gaussian Blur**, **Pixelate**, and **Solid Black Redact** brushes with adjustable brush size and undo/redo stack.
  - Primary use case: hiding faces, license plates, addresses, and sensitive document fields before sharing.
- **Spot-Heal / Clone Brush:**
  - Simple client-side patch/inpaint brush (samples surrounding ring or clone-stamp source) for removing small dust specks, scratches, and flash glare dots.
- **EXIF / Metadata Inspector & Selective Scrubber:**
  - Expand [`src/lib/exif.ts`](../src/lib/exif.ts) with a visual inspector modal showing camera model, GPS coordinates, timestamps, and orientation—with 1-click **"Strip GPS Only"** or **"Strip All Metadata"**.

---

### Phase 3: Print & Document Studio (Beyond Image Resizing)
- **Physical Photo Auto-Crop & Perspective Deskew:**
  - Detect rectangular printed photo borders against dark or light backgrounds (extending [`src/lib/docScanner.ts`](../src/lib/docScanner.ts)), apply 4-point perspective warp, and trim cleanly before any enhancement or export.
- **Full Client-Side PDF Toolkit:**
  - Add `pdf-lib` (for creating/merging/splitting/rotating) and `pdfjs-dist` (for rendering PDF pages to canvas/images).
  - Capabilities:
    - **Merge PDFs** (drag-and-drop reorder).
    - **Split / Extract Pages** (by page range or individual pages).
    - **PDF → Images** (export pages as PNG/JPG/WebP).
    - **Compress / Flatten PDF** (re-encode embedded page images at target quality).

---

### Phase 4: Creator, Developer & Media Utilities
- **Magic-Wand / Chroma-Key Background Remover:**
  - Click any background color to flood-fill or globally key it out with adjustable **tolerance** and **edge feathering** (transparent PNG/WebP output).
- **App Icon & Social Asset Kit Generator:**
  - Upload 1 high-res logo/image → 1-click ZIP containing:
    - Web/PWA (`favicon.ico`, `16x16`, `32x32`, `180x180` apple-touch, `192x192`, `512x512` maskable).
    - Social/OG (`1200x630` OG, `1080x1080`, `1080x1350`, `1080x1920` Story, `1280x720` YouTube thumb).
- **Before/After & Collage Grid Exporter:**
  - Export side-by-side before/after comparison images (horizontal/vertical split with optional labels) and 2×2 / 3×3 / masonry grids.
- **QR Code Generator & Scanner:**
  - Decode QR codes from uploaded images (`jsqr` or browser `BarcodeDetector` API where supported) and generate/stamp custom QR codes onto images or PDFs.
- **Optional Video & GIF Utilities (Lazy-Loaded):**
  - Using WebCodecs or lazy-loaded `@ffmpeg/ffmpeg` (only downloaded when user opens the Video tab): Video → GIF/WebP, trim clip, extract frames, or compress short clips locally.

---

### Phase 5: Rebrand, Polish & Verification
- **Optional Rebrand:** Update app name/title/PWA manifest if expanding into PDFs & media (e.g., *MediaProx* / *StudioProx*).
- **i18n:** Sync new UI strings across `public/locales/{en,fr,es,de,zh-CN}` using `scripts/sync-locales.mjs`.
- **Testing & Quality:**
  - Unit tests in Vitest (`pnpm test`) for goal-checking compression loop, recipe serialization, PDF helpers, and NLU intent parsing.
  - Static checks: `pnpm lint` and `pnpm build` (`tsc -b && vite build`).

---

## 3. Recommended Build Order (Step-by-Step)

1. **Step 1 — Assistant & Voice Foundation:**
   - Add `src/hooks/useVoiceCommand.ts` + mic UI in `StudioAssistant.tsx`.
   - Implement goal-checking compression loop + saved recipes in `studioAgent.ts`.
   - Clean up unused AI provider/OAuth flows and scope `/restore` honestly.
2. **Step 2 — Privacy & Brush Tools:**
   - Build Blur/Pixelate/Redact + Spot-Heal brush canvas component + EXIF inspector modal.
3. **Step 3 — Physical Photo Auto-Crop + PDF Toolkit:**
   - Upgrade `docScanner.ts` for physical photo framing.
   - Integrate `pdf-lib` + `pdfjs-dist` for Merge/Split/PDF-to-Image.
4. **Step 4 — Creator Kits & Utilities:**
   - Magic-wand background remover, App Icon/Social Kit ZIP generator, Before/After collage exporter, QR tools.
5. **Step 5 — Video/GIF (Optional) & Final Polish:**
   - Lazy-loaded video frame/GIF tool, locale sync, full test + build pass, deploy to Vercel Free.
