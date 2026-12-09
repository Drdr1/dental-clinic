import { supabase } from '../../lib/supabase'

export type ConsentItem = { id: string; description: string; tooth: number | null; plan: string; status: string }

/** What the consent form needs: the patient, the clinic, and open treatment to pick from. */
export async function getConsentData(patientId: string) {
  const { data: patient, error } = await supabase.from('patients')
    .select('id, clinic_id, full_name, date_of_birth, phone, primary_doctor_id').eq('id', patientId).maybeSingle()
  if (error) throw error
  if (!patient) return null
  const [clinic, plans] = await Promise.all([
    supabase.from('clinics').select('name').eq('id', patient.clinic_id).single(),
    supabase.from('treatment_plans')
      .select('title, status, treatment_plan_items(id, description, tooth_number, status, procedures(name))')
      .eq('patient_id', patientId).in('status', ['draft', 'presented', 'active']).order('created_at', { ascending: false }),
  ])
  if (clinic.error) throw clinic.error
  if (plans.error) throw plans.error
  type Row = { id: string; description: string | null; tooth_number: number | null; status: string; procedures: { name: string } | null }
  const items: ConsentItem[] = (plans.data ?? []).flatMap((p) =>
    ((p.treatment_plan_items ?? []) as unknown as Row[])
      .filter((i) => i.status === 'planned')
      .map((i) => ({ id: i.id, description: i.procedures?.name ?? i.description ?? '', tooth: i.tooth_number, plan: p.title, status: i.status })))
  return { patient, clinicName: clinic.data?.name ?? '', items }
}
