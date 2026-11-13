# AIKICHUN Hero & Trust Sections — Design Proposal

**Status:** Analysis and proposal only  
**Reviewed:** 13 November 2026  
**Scope:** Hero and Trust content only. No application source files have been changed.

## Executive finding: the local homepage and reference website are different

The Angular application in this repository does not contain the public marketing homepage shown at [aikichun.com](https://www.aikichun.com/). Its `/home` route is an authenticated member dashboard. It has a personalized welcome header and role-specific action cards, but no public-facing Hero or Trust section.

The current public website does have a marketing Hero and credibility content. Its rendered page and a text extraction showed different content in places, so it should be treated as a visual/content reference—not as proof that its source or assets are part of this repository. This distinction matters: redesigning the public site cannot be implemented from the checked-in Angular source, and adding a Trust section to the dashboard would exceed the request to redesign existing sections.

This proposal therefore documents both the local implementation and a design direction for the public-site sections. Implementation should remain paused until review confirms the intended target and the relevant source is available.

## 1. Existing implementation analysis

### Local Angular application

- The root route redirects to `/home`; that route is inside the authenticated `AppLayoutComponent` shell and protected by `authGuard` ([app.routes.ts](../../src/app/app.routes.ts)).
- The home feature is a single standalone [HomeComponent](../../src/app/features/home/home.component.ts), rendered from [home.component.html](../../src/app/features/home/home.component.html) and styled in [home.component.css](../../src/app/features/home/home.component.css).
- Its “Hero” is a personalized greeting: **“Welcome back, {{ user()?.fullName || 'Aikidoka' }}”**. The supporting paragraph changes for admin, moderator, and trainee roles. Role and account-status badges appear above it.
- The hero has no image or CTA. Existing role-specific actions appear below in the cards grid: **Open Builder**, **Manage Users**, or **View Full Roadmap**. An inactive-membership notice is also displayed when applicable.
- There is no Trust component or trust/credibility content anywhere in the local home template. The searched app content contains no institutional history, verified training statistics, international footprint, or testimonial suitable for a local Trust section.
- The page uses the existing dark-green app background. Its home CSS adds translucent card surfaces, rounded outlines, role-specific red/blue/green badges and icons, colored action buttons, hover lift, and a shadow. These treatments are more decorative than the personalized header itself and do not consistently follow the logo palette.
- The shared global conventions are in [styles.css](../../src/styles.css): a system sans-serif stack, `--aikido-green: #1a2f23`, white text, plus `--aikido-red: #d92027` and a brighter progress green `#22c55e`. `--font-heading: Inter` is declared, but no Inter font is loaded in the inspected entry point. The home action-button classes are feature-local, not a shared button component. No home-specific visible keyboard-focus or reduced-motion rules were found.

### Public reference website

The rendered page at [aikichun.com](https://www.aikichun.com/) presents the following Hero content:

- Eyebrow: **“QOWAT School · Egypt · Since 1999”**
- Headline: **“AIKICHUN TACTICAL COMBAT”** and **“When muscles fail — AIKICHUN prevails”**
- Supporting Arabic copy: **“النظام القتالي الأكثر منهجية — مصمم للشوارع والعمليات الأمنية والبقاء. يوم تدريب واحد في الأسبوع يبني مقاتلاً حقيقياً.”**
- Actions: **ابدأ رحلتك**, **شوف كيف تنضم**, and **للمؤسسات والشركات**.
- Three figures: **26+** years, **1500+** trainees, and **3** countries.

The same figures recur in the founder content. The page also describes Egypt, China, and Turkey, including three Egypt branches and training for crime-prevention forces in China. It includes founder material and a named testimonial. These are existing site claims, not independently verified facts.

In the narrow rendered-page capture, the Hero image was very dark under an overlay; two menu-control rows and floating social/WhatsApp controls appeared to intrude on the top of the composition. These observations should be checked against the public site's own responsive implementation. Navigation and floating controls are outside this redesign scope.

## 2. Problems identified

1. **Target mismatch:** The local application’s `/home` is a private dashboard, not the public marketing page. Treating its greeting as a public brand Hero—or adding a new Trust area—would change the product scope.
2. **No local Trust section:** There is no existing local section to redesign. No trust facts should be added to the app without an explicit source and scope.
3. **Brand inconsistency in the app:** The local logo is not used in the home content; the bright progress green, red, and blue accents are not all represented by the logo.
4. **Dashboard card styling:** The multiple saturated icon treatments, outlined translucent cards, pill labels, hover movement, and shadow make the member dashboard visually busier than its content requires. This is relevant context, but changing those cards is outside this Hero-and-Trust proposal.
5. **Public-site hierarchy and proof repetition:** The public reference repeats its three headline figures in the Hero and founder content. A single destination for those figures would make the proof clearer and less promotional.
6. **Public-site image treatment:** The captured Hero photograph is hard to read beneath its darkening layer. Any replacement or crop should prioritize a real training subject and keep faces/action legible.
7. **Claims need checking:** The reference page's figures and institutional statements are not present in the repository. The fetched text also surfaced older methodology copy not visible in the rendered Hero. Confirm the current approved wording and evidence before carrying any claim into a redesign.

## 3. Logo color analysis and proposed palette

The supplied logo artwork is also present as [aikichun-logo.png](../../src/assets/aikichun-logo.png) and [aikichun-logo.png](../../public/aikichun-logo.png). Its dominant identifying colors are a very deep olive green, muted camouflage greens, and pale sand/khaki, with off-white lettering and outlines. The logo’s black background is transparent artwork, not a recommendation for a black page background.

| Color | HEX | Source / role |
|---|---|---|
| Deep olive | `#20371B` | Dominant sampled logo green; primary brand surface or text. |
| Muted field green | `#89915E` | Sampled camouflage olive; restrained secondary detail, not small text on light backgrounds. |
| Sand / khaki | `#D6CC8F` | Sampled light camouflage tone; sparing accent, especially on deep olive. |
| Soft white | `#FBFFFA` | Sampled logo lettering/outline; primary text on dark surfaces or light neutral surface. |
| Charcoal | `#292E29` | Supporting neutral echoing the logo’s dark outline and uniform; body text on light surfaces. |
| Warm paper | `#F6F5EE` | Supporting neutral derived from the logo’s off-white and sand; optional light surface. |

Use deep olive and soft white as the primary pair; use sand for a small emphasis such as a rule or eyebrow. Keep muted olive for larger marks or subtle image framing. Do not spread camouflage motifs, khaki, or multiple logo colors across every control.

Contrast checks for sampled colors: deep olive `#20371B` with soft white `#FBFFFA` is approximately **12.8:1**; sand `#D6CC8F` with deep olive is approximately **7.9:1**. Sand against soft white is only **1.6:1**, so do not use it for text or controls on a light surface. Muted olive against soft white is approximately **3.3:1** and should not be used for small text.

The app's existing `--aikido-green: #1a2f23` is a close, usable dark surface. The logo does not support using the app's bright red or progress green as Hero/Trust accents; do not change global tokens as part of this scoped redesign.

## 4. Proposed Hero layout

### Direction

For the **public marketing page**, use a disciplined editorial split rather than a stack of badges and effects:

```text
Desktop, English (LTR)
┌──────────────────────────────────────────────────────────┐
│ QOWAT School · Egypt · Since 1999                         │
│ AIKICHUN TACTICAL COMBAT     │ Authentic training photo  │
│ When muscles fail — ...      │ one clear subject/focus   │
│ Existing supporting copy     │                           │
│ [ابدأ رحلتك]  secondary links│                           │
└──────────────────────────────────────────────────────────┘

Desktop, Arabic (RTL): mirror the content and image columns
without changing reading order or text direction.
```

- Keep the existing headline, supporting Arabic copy, and three current destinations; do not invent a new slogan. Use the main join link as the sole filled primary action. Keep the video action as a quieter text/outline action and the institutions link as a plain text link. Retain the current destinations.
- Establish hierarchy with the eyebrow, one strong headline, readable supporting copy, and a restrained action row. Avoid adding new role badges, decorative icons, floating labels, or a duplicate metrics row inside the Hero.
- Choose an authentic, rights-cleared training photograph from the official site's existing material if the source site team confirms it is appropriate. Keep the person or training action visible; use a natural crop rather than a heavy dark overlay. The project has no suitable training photo: its [logo](../../src/assets/aikichun-logo.png) is brand art, while [samer.JPG](../../public/samer.JPG) is not appropriate institutional training imagery. Do not use either as a substitute hero photograph.
- If the target is instead the **local member dashboard**, preserve its personalized welcome and role-specific explanatory text. A marketing tagline, public-site photo, and public join CTA would not fit this authenticated context; keep its existing role actions below and do not duplicate them in the welcome header.

## 5. Proposed Trust layout

### Public-site Trust content

Use one calm proof rail after the Hero, not a row of floating statistic cards:

```text
26+ years of experience     1500+ trainees     3 countries
                 one thin separator / shared baseline
```

- Preserve the site's existing figures and labels only after confirming them. Set them in clear type on a flat deep-olive or warm-paper surface, divided by whitespace or fine rules rather than cards, shadows, or icon badges.
- Keep detailed founder biography, country/program descriptions, and testimonial in their existing sections; do not restate them in this rail. Do not add a partner logo, certification, or institutional endorsement.
- Confirm what “26+ years” is measured from, the definition/date for “1500+ trainees,” and which activity qualifies for “3 countries.” Confirm the **Since 1999** eyebrow as well. The China security-training, three-branch, Turkey-program, and named-testimonial claims also need their original evidence and approval before any changes to their presentation.
- The extracted older website copy included a **95% of threats** claim that did not appear in the rendered Hero. Do not add or feature it unless the current owner verifies it and approves its exact context.

### Local application limitation

There is no Trust section in the local Angular home page. Under the requested “redesign only existing sections” boundary, the proposal is **not** to create one or populate the dashboard with public-site statistics. If the intended target is the public site, its source must be identified separately before implementation.

## 6. Typography recommendations

- Use the existing system sans-serif stack rather than introducing a font dependency. The declared Inter heading variable is not backed by a loaded font in the inspected app entry point.
- Keep one clear display size and weight for the main headline; use regular/medium weights for supporting text. Avoid all-caps styling for Arabic and excessive tracking.
- For Arabic, use a well-supported system Arabic face through the existing system stack (with `Tahoma, Arial, sans-serif` as sensible fallbacks), generous line-height, and natural wrapping. Keep Arabic copy as real text, not embedded in an image.
- Keep the Latin brand phrase explicitly LTR within Arabic layout as needed, while the section uses the page's actual `dir` value. Avoid hard-coded left/right alignment where logical alignment works.

## 7. Image and asset recommendations

- Use the supplied/logo-in-repo mark as a small identity asset only where it is not duplicating existing branding. It is not a photograph and should not be enlarged into a decorative Hero graphic.
- No local training photograph is available. The only other local public image, `samer.JPG` (464 × 286), is unsuitable for an institutional Hero or credibility section.
- Prefer a real, current AIKICHUN class or institutional-training photograph from the official website, subject to owner approval and image rights. Avoid artificial stock imagery and avoid implying an institutional relationship through a cropped image alone.
- For wide screens, use a landscape source with the subject placed toward the inner side of its column, leaving clear space around faces and movement. For narrow screens, choose a deliberate focal crop; do not let `object-position: center` cut off the subject by default.
- Provide concise, accurate alternative text for informative photos; use empty alternative text if an image is purely decorative.

## 8. Desktop and mobile behavior

- **Desktop:** Center content in a restrained max-width container. Use a two-column Hero, approximately 55/45 copy-to-image, with the three proof figures in one horizontal trust rail below. Give the headline and Arabic lead enough line length and whitespace without adding cards.
- **Tablet:** Reduce the gap and headline size before stacking. Keep the image and copy proportions stable until the text would become cramped; then stack with text and actions first.
- **Mobile:** Stack Hero copy, actions, then photo. Keep the main CTA full-width only if the existing site convention requires it; otherwise use a naturally sized button and avoid two competing filled buttons. Wrap the three trust facts into a simple two/one or single-column sequence with separators removed when they become awkward.
- **RTL/LTR:** Mirror the visual columns with logical layout properties, but preserve semantic reading order. Set the direction at the page/section level and isolate mixed-direction brand text or Latin numerals as necessary.
- **Accessibility:** Maintain WCAG AA text contrast; provide clearly visible `:focus-visible` styles; preserve a logical keyboard order; ensure links remain distinguishable without color alone; use meaningful alt text; respect `prefers-reduced-motion` and do not rely on animation for meaning. No element should cover Hero text or controls at narrow widths.

## 9. Components and existing styles to reuse

- In the local app, preserve the existing `HomeComponent` signals and role-based text, inactive-account condition, and route destinations. Avoid changing auth behavior or the global header.
- Keep the current role-action links and their routing; the action-card/button styling is local to `home.component.css`, not a reusable shared button API. There is no shared marketing Hero or Trust component in this repository.
- Reuse the global system font stack and the existing dark-green token if working on the app dashboard. Apply any proposal-specific adjustments locally; do not introduce a new design system, dependency, global palette, or changes to unrelated sections.
- Public-site components and styles cannot be confirmed from this Angular repository. Do not assume its current CMS/theme components map to local Angular components.

## 10. Implementation plan

1. Confirm whether the intended implementation target is the public `aikichun.com` marketing page or the authenticated Angular `/home` dashboard. The inspected repository contains only the latter.
2. If the public site is the target, locate its source project and confirm the current approved headline, destinations, photo rights, figures, founder/institutional claims, and testimonial evidence.
3. Implement only its Hero and existing Trust section: establish the restrained logo-derived palette; preserve copy and links; simplify hierarchy; use an approved authentic photo; consolidate verified proof once; and leave navigation and all other sections untouched.
4. If the Angular dashboard is the target, redesign only its existing personalized welcome Hero. Do not create a Trust section or import public marketing claims into the authenticated app.
5. Validate desktop/tablet/mobile layouts in both RTL and LTR, image focal crops, contrast, keyboard focus, and reduced-motion behavior. No code change or implementation validation was performed for this proposal-only phase.

**Approval gate:** This document is the complete Phase 1 deliverable. No source code, assets, dependencies, or other homepage sections were changed.
