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

NaPTAN covers Great Britain, not Northern Ireland. The catalogue therefore
does not claim UK-wide coverage. Add a suitable Northern Ireland source before
claiming that scope.

## Release checks

Apply the migration to a staging Supabase project first. Verify duplicate-name
search selection, reports and ratings against canonical station IDs, and map
markers at rural and urban locations across England, Scotland, and Wales.
Confirm existing reports, reviews, and ratings remain unchanged, and verify
each unresolved source item above before treating the catalogue as exhaustive.
