-- Consultation requests and patient referrals (quality forms PCS.08-F01/F02),
-- and the clinic-wide register that follows them up (PCS.08-F03).
--
-- One row per request. It is created when the form is printed from the
-- patient's file and followed up later from the register: the reply or visit
-- date, the result, what the clinic did, and whether the case is closed.

create table public.referrals (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references public.clinics(id),
  patient_id    uuid not null,
  kind          text not null check (kind in ('consultation', 'referral')),
  requested_at  timestamptz not null default now(),
  requested_by  uuid default auth.uid(),
  doctor_id     uuid,                       -- the doctor asking or referring
  to_whom       text,                       -- doctor or place asked / referred to
  specialty     text,
  reason        text,
  urgency       text not null default 'routine' check (urgency in ('routine', 'urgent', 'emergency')),
  replied_on    date,
  result        text,
  action_taken  text,
  status        text not null default 'open' check (status in ('open', 'closed')),
  updated_at    timestamptz not null default now(),
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade
);
create index referrals_clinic_idx on public.referrals (clinic_id, requested_at desc);
create index referrals_patient_idx on public.referrals (patient_id);

alter table public.referrals enable row level security;
create policy referrals_select on public.referrals for select to authenticated using (public.is_member(clinic_id));
create policy referrals_insert on public.referrals for insert to authenticated with check (public.is_member(clinic_id));
create policy referrals_update on public.referrals for update to authenticated
  using (public.is_member(clinic_id)) with check (public.is_member(clinic_id));
revoke delete on public.referrals from anon, authenticated;

create or replace function public.referrals_touch() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  new.clinic_id := old.clinic_id;
  new.patient_id := old.patient_id;
  new.kind := old.kind;
  new.requested_at := old.requested_at;
  new.requested_by := old.requested_by;
  return new;
end;
$$;
create trigger referrals_touch before update on public.referrals
  for each row execute function public.referrals_touch();
