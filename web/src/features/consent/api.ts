import { supabase } from '../../lib/supabase'

/** Standard items on the consent form, ticked per patient. Order is the printed order. */
export const CONSENT_ITEMS = ['anesthesia', 'xray', 'photos', 'photos_teaching'] as const
export type ConsentItemKey = typeof CONSENT_ITEMS[number]
export type ConsentLang = 'ar' | 'en'

export type Consent = {
  id: string
  patient_id: string
  created_at: string
  doctor_id: string | null
  lang: ConsentLang
  includes: string[]
  diagnosis: string | null
  procedure: string | null
  tooth_area: string | null
  alternatives: string | null
  risks: string | null
}

export type ConsentFields = Pick<Consent, 'doctor_id' | 'lang' | 'includes' | 'diagnosis' | 'procedure' | 'tooth_area' | 'alternatives' | 'risks'>

async function patientAndClinic(patientId: string) {
  const { data: patient, error } = await supabase.from('patients')
    .select('id, clinic_id, full_name, date_of_birth, phone, primary_doctor_id').eq('id', patientId).maybeSingle()
  if (error) throw error
  if (!patient) return null
  const clinic = await supabase.from('clinics').select('name, address, phone').eq('id', patient.clinic_id).single()
  if (clinic.error) throw clinic.error
  return { patient, clinic: clinic.data }
}

/** A blank form for a patient. */
export async function getConsentData(patientId: string) {
  const base = await patientAndClinic(patientId)
  return base && { ...base, consent: null as Consent | null }
}

/** A saved form, with the patient and clinic it belongs to. */
export async function getSavedConsent(id: string) {
  const { data, error } = await supabase.from('consents').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) return null
  const base = await patientAndClinic(data.patient_id)
  return base && { ...base, consent: data as unknown as Consent }
}

export async function saveConsent(clinicId: string, patientId: string, f: ConsentFields, id?: string): Promise<string> {
  const clean = (v: string | null) => (v?.trim() ? v.trim() : null)
  const row = {
    doctor_id: f.doctor_id, lang: f.lang, includes: f.includes,
    diagnosis: clean(f.diagnosis), procedure: clean(f.procedure), tooth_area: clean(f.tooth_area),
    alternatives: clean(f.alternatives), risks: clean(f.risks),
  }
  if (id) {
    const { error } = await supabase.from('consents').update(row).eq('id', id)
    if (error) throw error
    return id
  }
  const { data, error } = await supabase.from('consents').insert({ ...row, clinic_id: clinicId, patient_id: patientId }).select('id').single()
  if (error) throw error
  return data.id
}

export async function listPatientConsents(patientId: string) {
  const { data, error } = await supabase.from('consents')
    .select('id, created_at, procedure, lang, doctor_id').eq('patient_id', patientId).order('created_at', { ascending: false })
  if (error) throw error
  return data
}
