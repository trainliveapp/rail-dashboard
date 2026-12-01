# Issue 06: five-minute report cooldown

The active server RPC previously set report-icon cooldowns to 30 minutes while
the frontend already expected five minutes. The additive migration
`20261201154700_station_report_five_minute_cooldown.sql` updates the server
deadline and preserves the existing report/statistics data.

## Migration and release order

1. Review the migration and frontend diff on the Issue 06 branch.
2. Apply the migration to a development Supabase project and verify that
   anonymous Auth users can load, submit, and undo reports. Supabase anonymous
   users have the `authenticated` database role; unauthenticated `anon` calls
   to the report RPCs are intentionally denied.
3. Deploy the reviewed frontend only after the migration succeeds. Do not run
   this migration against production until the founder/developer approves it.
4. Verify the 04:59/05:00 UI boundary, refresh/reopen restoration, separate
   station/category/user tuples, retry idempotency, and counts before and after
   expiry. A new report after expiry must have a new ID; the previous report
   must remain present.

The migration adds a nullable request UUID and a partial unique index to
`reports`. It adjusts only `station_report_icon_submissions.next_allowed_at`
for existing rows. It does not delete or update reports, report-line
associations, aggregate counts, or the existing 24-hour retention behavior.
Cooldown expiry is represented by the server timestamp; the UI timer does not
write to report tables.

## Rollback

- For a frontend-only issue, redeploy the previous frontend bundle. The RPC
  signatures and optional request/station fields remain compatible, and the
  new schema additions can safely remain in place.
- To restore the old 30-minute policy, use a reviewed **forward corrective
  migration** based on the previous active RPC in
  `supabase/migrations/20261103000000_canonical_station_reporting.sql`.
  Restore the 30-minute submit/undo deadline and adjust only active cooldown
  markers from their associated report timestamps. Keep the authenticated-only
  execute grants and the idempotency column/index.
- Do not drop `reports.client_request_id`, its unique index, reports, report
  lines, or historical statistics during rollback. The migration is not
  automatically reversed, and nothing is deployed by this branch.

## Validation

Run the focused checks from the repository root:

```powershell
node --test tests\reportCooldown.test.js tests\reportStations.test.js tests\reportCooldownDatabase.test.js
npm run lint
npm run build
```

The database integration tests run when `REVIEW_TEST_PGLITE_MODULE` points to a
PGlite module. Otherwise they are skipped; a real Supabase development project
is still required for final RLS, auth, and concurrency verification.
