-- =====================================================================
-- The installment contract follows the patient's file
--
-- Nada: the printed contract leaves the national ID and the address
-- blank even though they are in the patient's file, and for one patient
-- it prints an old spelling of her name.
--
-- Why: a contract is a snapshot, taken when the installment plan is
-- made. Details typed into the patient's file afterwards never reached
-- it, and a snapshot is never edited (installment_agreements is
-- append-only on purpose: what a patient signed must stay what they
-- signed).
--
-- So, in the same spirit as reissue_installment_agreement: when the
-- name, phone, national ID or address in the patient's file change, each
-- active installment plan of that patient gets a NEW contract version
-- carrying the new details. Older versions, signed or not, stay as they
-- were. The page opens on the newest version, so the print is right.
--
-- And once, now: every active plan whose newest contract disagrees with
-- the patient's file today gets that new version.
-- =====================================================================

-- The patient block of a plan's newest contract still matches the file?
create or replace function public._agreement_patient_is_current(p_plan uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select a.terms->'patient' = jsonb_build_object(
             'name', p.full_name, 'phone', p.phone,
             'national_id', p.national_id, 'address', p.address)
    from public.installment_agreements a
    join public.installment_plans ip on ip.id = a.installment_plan_id
    join public.patients p on p.id = ip.patient_id
    where a.installment_plan_id = p_plan
    order by a.version desc
    limit 1), true);
$$;

revoke execute on function public._agreement_patient_is_current(uuid) from public, anon, authenticated;

create or replace function public._agreement_on_patient_change()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare r record;
begin
  for r in
    select ip.id from public.installment_plans ip
    where ip.patient_id = new.id and ip.status = 'active'
  loop
    if not public._agreement_patient_is_current(r.id) then
      perform public._snapshot_installment_agreement(r.id, 'تحديث بيانات المريض');
    end if;
  end loop;
  return null;
end;
$$;

revoke execute on function public._agreement_on_patient_change() from public, anon, authenticated;

drop trigger if exists patients_contract_details on public.patients;
create trigger patients_contract_details
  after update of full_name, phone, national_id, address on public.patients
  for each row
  when (old.full_name   is distinct from new.full_name
     or old.phone       is distinct from new.phone
     or old.national_id is distinct from new.national_id
     or old.address     is distinct from new.address)
  execute function public._agreement_on_patient_change();

-- Contracts already out of step with the patient's file.
do $$
declare r record;
begin
  for r in select ip.id from public.installment_plans ip where ip.status = 'active'
  loop
    if not public._agreement_patient_is_current(r.id) then
      perform public._snapshot_installment_agreement(r.id, 'تحديث بيانات المريض');
    end if;
  end loop;
end $$;
