# Safeshare Design System (Apple iOS Glass Principles)

## 1. Visual Archetype & Philosophy
- **Archetype:** Apple iOS Liquid Glass / Human Interface Guidelines (translucent layered materials, optical depth, continuous squircle curves, clean system typography, effortless one-thumb mobile ergonomics).
- **Mood:** Crisp, calm, luminous, tactile—never cluttered, never neon-purple AI slop.

## 2. Color Tokens
### Light Mode (Default Guest & Daylight Admin)
- **Canvas Background:** `#F2F4F8` with subtle cool-pearl radial ambient gradient (`#EEF2FA` -> `#F7F8FA`)
- **Glass Surface (Primary):** `rgba(255, 255, 255, 0.72)` with `backdrop-filter: blur(24px) saturate(180%)`
- **Glass Surface (Elevated Modal/Pill):** `rgba(255, 255, 255, 0.86)`
- **Specular Border:** `1px solid rgba(255, 255, 255, 0.75)` + outer hairline `rgba(15, 23, 42, 0.08)`
- **Primary Ink:** `#0F172A` (high-contrast >= 12:1 on glass)
- **Secondary Ink:** `#475569`
- **Muted Label:** `#64748B`
- **System Accent (iOS Blue):** `#007AFF` (hover `#0062CC`)
- **Status Accents:** Emerald `#10B981` (Synced/Approved), Amber `#F59E0B` (Pending/Syncing), Rose `#EF4444` (Error/Rejected)

### Dark Mode (Slideshow Wall & Dark Admin Toggle)
- **Canvas Background:** `#0A0C10`
- **Glass Surface:** `rgba(28, 32, 40, 0.72)` with `backdrop-filter: blur(24px) saturate(180%)`
- **Specular Border:** `1px solid rgba(255, 255, 255, 0.14)`
- **Primary Ink:** `#F8FAFC`
- **Secondary Ink:** `#94A3B8`

## 3. Typography
- **Display & Body:** `-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Plus Jakarta Sans", "Inter", system-ui, sans-serif`
- **Monospace (Event codes, folder paths, SHA-256):** `"SF Mono", "JetBrains Mono", ui-monospace, monospace`
- **Headings:** `letter-spacing: -0.025em`, `font-weight: 600`–`700`; numeric counters use `font-variant-numeric: tabular-nums`.

## 4. Spacing, Radii & Interaction
- **Spacing Rhythm:** 4px / 8px base grid (`16px` mobile gutter, `24px` desktop card padding).
- **Corner Radii:** Continuous iOS-style curves (`24px` main glass cards, `16px` media tiles/inputs, `9999px` pill buttons & segmented controls).
- **Touch Targets:** Minimum `44px x 44px` on every interactive button, tab, and upload trigger (48px+ primary mobile actions).
- **Motion:** Tactile spring-like press (`active:scale-[0.98]`), smooth `180ms cubic-bezier(0.22, 1, 0.36, 1)` transitions.
- **States:** Every screen implements explicit loading skeletons, empty states, and inline recoverable error banners.
