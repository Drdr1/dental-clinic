import { supabase } from '../../lib/supabase'

export type ReferralKind = 'consultation' | 'referral'
export type Urgency = 'routine' | 'urgent' | 'emergency'

export type Referral = {
  id: string
  clinic_id: string
  patient_id: string
  kind: ReferralKind
  requested_at: string
  doctor_id: string | null
  to_whom: string | null
  specialty: string | null
  reason: string | null
  urgency: Urgency
  replied_on: string | null
  result: string | null
  action_taken: string | null
  status: 'open' | 'closed'
}

/** A short code that stands for the patient on printed registers instead of the full name. */
export const patientCode = (id: string) => id.replace(/-/g, '').slice(0, 6).toUpperCase()

const table = () => supabase.from('referrals')

export async function createReferral(r: {
  clinicId: string; patientId: string; kind: ReferralKind; doctorId: string | null
  toWhom: string; specialty: string; reason: string; urgency: Urgency
}): Promise<string> {
  const { data, error } = await table().insert({
    clinic_id: r.clinicId, patient_id: r.patientId, kind: r.kind, doctor_id: r.doctorId,
    to_whom: r.toWhom.trim() || null, specialty: r.specialty.trim() || null, reason: r.reason.trim() || null, urgency: r.urgency,
  }).select('id').single()
  if (error) throw error
  return (data as { id: string }).id
}

export async function getReferral(id: string) {
  const { data, error } = await table().select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const r = data as unknown as Referral
  const [patient, clinic] = await Promise.all([
    supabase.from('patients').select('id, full_name, date_of_birth, phone, medical_alerts').eq('id', r.patient_id).single(),
    supabase.from('clinics').select('name, address, phone').eq('id', r.clinic_id).single(),
  ])
  if (patient.error) throw patient.error
  return { referral: r, patient: patient.data, clinicName: clinic.data?.name ?? '', clinicAddress: clinic.data?.address ?? '', clinicPhone: clinic.data?.phone ?? '' }
}

export type RegisterRow = Referral & { patientName: string }

export async function listReferrals(clinicId: string, from: string, to: string): Promise<RegisterRow[]> {
  const { data, error } = await table().select('*, patients(full_name)')
    .eq('clinic_id', clinicId).gte('requested_at', `${from}T00:00:00`).lte('requested_at', `${to}T23:59:59`)
    .order('requested_at', { ascending: true })
  if (error) throw error
  return ((data ?? []) as unknown as (Referral & { patients: { full_name: string } | null })[])
    .map((r) => ({ ...r, patientName: r.patients?.full_name ?? '' }))
}

export async function listPatientReferrals(patientId: string): Promise<Referral[]> {
  const { data, error } = await table().select('*').eq('patient_id', patientId).order('requested_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as unknown as Referral[]
}

export async function updateReferral(id: string, patch: Partial<Pick<Referral, 'replied_on' | 'result' | 'action_taken' | 'status' | 'to_whom' | 'reason' | 'urgency'>>) {
  const { error } = await table().update(patch).eq('id', id)
  if (error) throw error
}
