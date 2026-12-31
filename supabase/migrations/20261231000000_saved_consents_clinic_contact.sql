-- =====================================================================
-- Quality review (Dec 2026): saved consent forms, clinic contact on forms
--
-- 1. The informed consent form is kept in the system, not only printed:
--    each one filled for a patient is a row here, and opens again in the
--    same sheet layout it prints in. Standard items (local anaesthesia,
--    X-rays, photos...) are ticked; the procedure is written by the doctor.
--    It can be in Arabic or English.
-- 2. The consultation and referral forms print the clinic's address and
--    phone, so the clinic needs somewhere to keep them.
-- =====================================================================

alter table public.clinics
  add column if not exists address text check (address is null or length(address) <= 160),
  add column if not exists phone   text check (phone   is null or length(phone)   <= 40);
grant update (address, phone) on public.clinics to authenticated;

create table public.consents (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references public.clinics(id),
  patient_id    uuid not null,
  created_at    timestamptz not null default now(),
  created_by    uuid default auth.uid(),
  doctor_id     uuid,
  lang          text not null default 'ar' check (lang in ('ar', 'en')),
  includes      text[] not null default '{}'
                check (includes <@ array['anesthesia', 'xray', 'photos', 'photos_teaching', 'extraction_risk', 'sedation']::text[]),
  diagnosis     text,
  procedure     text,
  tooth_area    text,
  alternatives  text,
  risks         text,
  updated_at    timestamptz not null default now(),
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade
);
create index consents_patient_idx on public.consents (patient_id, created_at desc);

alter table public.consents enable row level security;
create policy consents_select on public.consents for select to authenticated using (public.is_member(clinic_id));
create policy consents_insert on public.consents for insert to authenticated with check (public.is_member(clinic_id));
create policy consents_update on public.consents for update to authenticated
  using (public.is_member(clinic_id)) with check (public.is_member(clinic_id));
revoke delete on public.consents from anon, authenticated;

-- A saved form can be corrected (a typo, the doctor's name), but whose form
-- it is and when it was made never change.
create or replace function public.consents_touch() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  new.clinic_id  := old.clinic_id;
  new.patient_id := old.patient_id;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  return new;
end;
$$;
create trigger consents_touch before update on public.consents
  for each row execute function public.consents_touch();
