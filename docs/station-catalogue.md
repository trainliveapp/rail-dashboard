# Shared station catalogue

The report search and Leaflet map use the Supabase `stations` catalogue. It is
generated from DfT NaPTAN active `RLY`, `TMU`, and `MET` records, National Rail
station data, NPTG localities, and the app's existing station IDs. Bus and
replacement-bus stops, entrances/platform records, and non-station NaPTAN
types are not imported as separate stations. NaPTAN stop-area references are
the primary grouping key; fallback grouping uses name, locality, network, and
location rather than name alone.

## Rebuild

Download current NaPTAN XML, National Rail station XML, and NPTG locality CSV
snapshots from the DfT/NaPTAN and National Rail sources. Then run from the
repository root:

```powershell
python scripts\import_station_catalogue.py `
  --naptan-xml tmp\naptan-national-complete.xml `
  --nationalrail-xml tmp\nationalrail-stations.xml `
  --localities-csv tmp\nptg-localities.csv
```

This repeatably generates
`supabase/migrations/20261210120000_import_shared_station_catalogue.sql` and
`docs/station-catalogue-reconciliation.json`. Existing station IDs are
reconciled by source identity and matching name/location; the migration
upserts by ID, preserves report/review rows, and marks source-absent imported
stations inactive instead of deleting historical records. Review the
reconciliation report before applying the migration with the project's
Supabase migration workflow.

## Snapshot reconciliation

The source snapshot used for this migration contains 2,671 active `RLY`, 1,425
`TMU`, and 954 `MET` NaPTAN points; 2,615 National Rail stations; and 3,591
consolidated catalogue records. All final catalogue records have coordinates.
The full machine-readable report records unresolved source crosswalks and
ATCO codes.

Source references:

- [DfT NaPTAN download](https://beta-naptan.dft.gov.uk/download)
- [NaPTAN dataset licence](https://www.data.gov.uk/dataset/ff93ffc1-6656-47d8-9155-85ea0b8f2251/naptan)
- [NPTG localities API](https://naptan.api.dft.gov.uk/v1/nptg/localities)
- National Rail XML endpoint used by the importer:
  `https://internal.nationalrail.co.uk/xml/4.0/stations.xml`

Items that still need manual/source-owner confirmation:

- 31 active NaPTAN `RLY` points do not cross-match the National Rail XML. This
  list includes heritage railway points and urban-network records as well as
  possible name/coordinate mismatches; it is not evidence that all 31 are
  missing operational stations.
- 14 National Rail records do not have a matched NaPTAN stop-area association.
- 528 urban NaPTAN points lack a stop-area reference. The importer groups
  these into 34 fallback groups using locality, network, name, and proximity;
  verify these groups against operator/network station lists before release.
- 31 existing map station IDs have no confident source match within the
  importer name-and-coordinate thresholds. They are retained as legacy
  catalogue records; the report lists their IDs.
- 11 active NaPTAN `RLY` points have no point coordinates. Their grouped
  catalogue records currently obtain coordinates from another grouped/source
  record, so there are no coordinate-less final catalogue entries.
- No separate operator/network station-list audit has been completed. The
  DfT and National Rail feed comparison is not by itself proof of exhaustive
  operational coverage.
- The 31 legacy IDs above have not been reconciled individually against
  operator station lists. A nearest-coordinate candidate is not sufficient
  evidence to merge or remap a station, particularly at interchanges.

NaPTAN covers Great Britain, not Northern Ireland. The catalogue therefore
does not claim UK-wide coverage. Add a suitable Northern Ireland source before
claiming that scope.

## Acceptance checks completed

The catalogue migration and report compatibility migration were applied to the
linked production Supabase project with explicit authorization after no staging
project was available. The live catalogue contained 3,591 active stations and
the map-bounds RPC returned station markers.

As at 12 December 2026, direct live RPC verification found ISL, MTL, SYL, NSH,
KWB, BNI and RMD searchable and returned by map-bounds queries. The generated
`docs/station-catalogue-live-regression.csv` records those exact results.
However, a fresh browser pass did not show Mortlake or Isleworth in the
`Seen Something?` station search dropdown, so the browser/UI blocker remains
open even though direct RPC searches succeed.

On 11 December 2026, live smoke checks passed for 16 locations/networks,
including rural stations in England, Scotland, and Wales; London Underground,
Overground, Elizabeth line, and DLR; Manchester Metrolink; Tyne and Wear Metro;
Glasgow Subway; Edinburgh Trams; Nottingham Express Transit; Blackpool
Tramway; South Yorkshire Supertram; West Midlands Metro; and London Tramlink.
The app's 375-by-420 mobile viewport search simulation selected a previously
missing station using the keyboard, and selecting a station marker opened its
review panel.

A report and review were submitted for Abraham Moss, a newly catalogued
station. Search and map bounds returned the same canonical ID; the report
summary updated, and the review appeared with a 4.0 average. The test report,
review, cooldown row, station update, and anonymous test account were removed;
the test-specific cleanup checks returned zero rows. Seven focused report
tests passed.

These are functional smoke checks, not proof of exhaustive coverage or a
before/after integrity audit of every existing report and review. A real-device
keyboard test and a user-location-marker overlap test have not been confirmed.

## Remaining release gates

- Supply an approved Rail Data Marketplace station/TOC snapshot or credentials
  through the server-side secret mechanism. The live official station-operator
  pairing feed was unavailable, so no nationwide per-operator count or missing
  CRS list can be claimed. `docs/operator-coverage-audit.csv` is a blocker
  report, not a measured operator audit.
- Apply and review `20261212000000_station_operator_audit_catalogue.sql`
  only after staging/backup review. It adds operator and station-operator
  tables and a paginated search RPC; it has not been deployed.
- Resolve the live `Seen Something?` browser search regression. Direct RPC
  evidence and unit fallback evidence are not sufficient release proof.
- Cross-check the catalogue against operator/network station lists and resolve
  or document the source gaps, fallback groups, coordinate exceptions, and
  legacy IDs listed above. Do not treat nearest-name/coordinate candidates as
  confirmed identity matches.
- Establish and record a safe before/after integrity baseline for existing
  reports, reviews, and ratings; verify there are no duplicate reviewable
  stations.
- The linked production database has 26 older local migrations not recorded
  in its migration history. Reconcile each migration against the deployed
  schema and data before any `supabase db push`; do not mark them applied or
  replay them without that verification.
- Test the keyboard on a physical mobile device and verify that a station
  marker remains tappable when it overlaps the real user-location marker.
- Repeat the release checks on staging before any future production changes.
  NaPTAN covers Great Britain only; a Northern Ireland source is required for
  UK-wide coverage.
