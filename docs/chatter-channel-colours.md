# Chatter channel colour registry

The versioned registry is `src/data/chatChannelColors.js`, keyed by the existing Chatter channel IDs. Selector indicators and the active channel header both consume the resolved channel `themeColour`; no theme-specific colour override is used.

## Verification state

- TfL channels use the digital values in the [TfL Colour Standard](https://content.tfl.gov.uk/tfl-colour-standard.pdf), checked 30 November 2026. `London Overground` is the aggregate channel and uses the mode colour. No named Overground line channels are present in the existing selector, so this change does not add them.
- Inventory gaps against the supplied TfL reference: `Waterloo & City` and named Overground lines `Liberty`, `Lioness`, `Mildmay`, `Suffragette`, `Weaver`, and `Windrush` are not selectable channels today. They are intentionally flagged, not added under this colour-only change.
- All 27 National Rail entries currently have the candidate HEX values provided in Issue 03. They are marked `approval-required`, with the National Rail operator directory recorded for inventory context. The directory is not evidence for the HEX values, and the candidates have not been verified against current operator digital assets.
- A web search returned third-party rail colour references that disagree with several Issue 03 candidates. Those references were not used to promote or replace candidate values.
- `Northern Line` and National Rail `Northern` remain separate channel IDs and colour entries.

**Release gate:** do not deploy until each National Rail candidate is checked against the operator's current official brand guidance or digital logo/CSS, and the source, date, and approval status are updated in the registry. Where a shade is sampled from an official asset rather than published as a HEX value, identify it as representative and obtain human approval. The supplied candidates are displayed in this development branch only; they are not approved release values.

The registry computes black or white header text from contrast, and selector swatches use the same contrasting colour as a keyline. No channel IDs, message data, Supabase configuration, deployment configuration, or dependencies were changed.
