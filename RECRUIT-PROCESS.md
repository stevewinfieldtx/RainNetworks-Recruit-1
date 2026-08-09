# Where this repo fits in the generic partner-recruitment process

The end-to-end, vendor-agnostic recruitment process lives in
**DRiX-Recruit** (`PLAYBOOK.md` there): vendor research → solution research →
partner list → TDE research → fit gate → strategy → drip campaign → voice agent
→ three question blocks → automation export → QC agents → dashboard.

DRiX-Recruit now has a **built-in, vendor-neutral landing-page engine**
(`POST /api/recruit-pages` → `/p/<slug>`), so the generic process runs entirely
in that one app. **This repo remains the Rain-branded implementation** of Stage
6 — richer visuals (Sora type, hero imagery, og:image preview cards) for
Rain Networks campaigns specifically:

- one pre-generated page per partner at a unique slug (`/p/<slug>`)
- a personalized `og:image` preview card (`/p/og/<slug>.png`) so the link
  unfurls with the partner's name on it
- server-side tracking: `page_view` (ground truth), optional open pixel,
  `cta_click`, and lead-form submissions with email notification

## Plugging pages into a DRiX campaign

1. Run partners through DRiX-Recruit first (triage → score → strategy →
   outreach). Its research can also feed `partners.enriched.json` here so the
   pages are grounded in the same facts as the emails.
2. Generate pages: `node generate.js partners.csv` → each partner gets a URL,
   emitted in `campaign.csv` (`company,contact_email,first_name,url,
   email_subject,email_body` — name, subject, and body each in their own
   column, ready for mail merge).
3. Hand each partner's `url` to the DRiX campaign build:
   `POST /api/recruit-campaign` with `landing_pages: { <run_id>: <url> }` —
   this **overrides** DRiX's built-in page for that partner. DRiX's
   personalization QC agent then verifies every emailed link matches the
   assigned URL character-for-character — a wrong slug (someone else's page)
   fails QC and never ships.
4. Page-level engagement (views, CTA clicks, leads) stays visible at
   `GET /admin/stats`; campaign-level state (funnel, QC, scores) lives on the
   DRiX `/dashboard`.

## Making this repo serve a NEW vendor

The copy pipeline is content-driven: `partners.content.json` entries are used
verbatim when present, so a new vendor campaign can be run by authoring content
objects (or adapting `llm.js` prompts) around the new vendor/solution — the
slug, rendering, og:image, tracking, and campaign.csv plumbing are already
vendor-neutral.
