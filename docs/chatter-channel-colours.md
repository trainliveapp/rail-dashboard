# Chatter channel colour registry

The versioned registry is `src/data/chatChannelColors.js`, keyed by the existing Chatter channel IDs. Selector indicators and the active channel header both consume the resolved channel `themeColour`; no theme-specific colour override is used.

## Verification state

- TfL channels use the digital values in the [TfL Colour Standard](https://content.tfl.gov.uk/tfl-colour-standard.pdf), accessed 29 November 2026. `London Underground` is an aggregate Chatter channel using `#0019A8`; its named lines, including `Waterloo & City`, retain their individual colours. `London Overground` is an aggregate channel using `#FA7B05`; its named lines use their own values.
- All channels listed in the supplied TfL reference are selectable. The Waterloo & City channel uses the legacy ID `underground_waterloo_city` so it matches the existing database backfill; existing channel IDs and history are unchanged.
- The additive `20261201120000_chatter_tfl_line_broadcasts.sql` migration updates only the private realtime topic allowlist for the new aggregate and named Overground channels. It changes no message data or table schema.
- All 27 National Rail entries retain the Issue 03 candidate HEX values and are marked `approval-required`. The National Rail directory, accessed 29 November 2026, verifies the operator inventory only; it is not evidence for any HEX value. The verification date records the 1 December 2026 audit attempt, not approval.
- Checks of operator homepages and linked CSS did not establish the candidates as published brand values. Some operator sites/assets blocked automated access. Accessible official logo assets also showed differences from several candidates: [Chiltern's logo](https://www.chilternrailways.co.uk/themes/chiltern_atomic/assets/images/chiltern_railways_logo.svg) uses `#81C7ED`, `#0067B2`, `#0D9BD5`, `#1C2D47`, and `#119BD5`; [Hull Trains' logo](https://www.hulltrains.co.uk/-/media/hulltrainimages/logo.svg) uses `#06326E` and `#E50071`; [Southeastern's logo](https://static.southeasternrailway.co.uk/images/single/logo-0344685059.svg) uses `#00B5F0` and white; and [TransPennine Express' logo](https://www.tpexpress.co.uk/assets/img/logo.svg) uses `#00A6E6`. These asset observations do not constitute approved representative samples. No National Rail candidate is cleared for release.
- `Northern Line` and National Rail `Northern` remain separate channel IDs and colour entries.

**Release gate:** do not deploy until each National Rail candidate is checked against the operator's current official brand guidance or digital logo/CSS, and the source, date, and approval status are updated in the registry. Where a shade is sampled from an official asset rather than published as a HEX value, identify it as representative and obtain human approval. The supplied candidates are displayed in this development branch only; they are not approved release values.

The registry computes black or white header text from contrast, and selector swatches use the same contrasting colour as a keyline. No channel IDs, message data, Supabase configuration, deployment configuration, or dependencies were changed.
