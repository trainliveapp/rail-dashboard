begin;

alter table public.reports
  add column if not exists client_request_id uuid;

create unique index if not exists reports_reporter_client_request_uidx
  on public.reports (reporter_key, client_request_id)
  where client_request_id is not null;

update public.station_report_icon_submissions submission
set next_allowed_at = report.created_at + interval '5 minutes'
from public.reports report
where report.id = submission.report_id
  and submission.next_allowed_at > report.created_at + interval '5 minutes';

notify pgrst, 'reload schema';
commit;
