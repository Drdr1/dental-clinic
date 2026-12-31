import { createBrowserRouter, Navigate } from 'react-router'
import { RequireAuth } from './features/auth/RequireAuth'
import { LoginPage } from './features/auth/LoginPage'
import { AppShell } from './components/AppShell'
import { PatientsPage } from './features/patients/PatientsPage'
import { PatientPage } from './features/patients/PatientPage'
import { ReceiptPage } from './features/payments/ReceiptPage'
import { PlanPage } from './features/plans/PlanPage'
import { TodayPage } from './features/today/TodayPage'
import { AppointmentsPage } from './features/appointments/AppointmentsPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { AssistantPage } from './features/assistant/AssistantPage'
import { LabsPage } from './features/labs/LabsPage'
import { LabPage } from './features/labs/LabPage'
import { MaterialsPage } from './features/materials/MaterialsPage'
import { FinancePage } from './features/finance/FinancePage'
import { CashPage } from './features/cash/CashPage'
import { DoctorsPage } from './features/doctors/DoctorsPage'
import { DoctorPage } from './features/doctors/DoctorPage'
import { PublicFormPage } from './features/forms/PublicFormPage'
import { BookingPage } from './features/booking/BookingPage'
import { AgreementPage } from './features/agreements/AgreementPage'
import { ReviewPage } from './features/reviews/ReviewPage'
import { ReportsPage } from './features/reports/ReportsPage'
import { PrescriptionPage } from './features/prescriptions/PrescriptionPage'
import { ConsentPage } from './features/consent/ConsentPage'
import { ReferralPrintPage } from './features/referrals/ReferralPrintPage'
import { ReferralsPage } from './features/referrals/ReferralsPage'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  // Public: the patient's form link, no login.
  { path: '/f/:token', element: <PublicFormPage /> },
  // Public: online booking, no login.
  { path: '/book/:slug', element: <BookingPage /> },
  // Public: the patient's post-visit review link, no login.
  { path: '/r/:token', element: <ReviewPage /> },
  {
    element: <RequireAuth />,
    children: [
      { path: 'receipts/:id', element: <ReceiptPage /> },
      { path: 'agreements/:planId', element: <AgreementPage /> },
      { path: 'prescriptions/:id', element: <PrescriptionPage /> },
      { path: 'consent/view/:consentId', element: <ConsentPage /> },
      { path: 'consent/:patientId', element: <ConsentPage /> },
      { path: 'referral/:id', element: <ReferralPrintPage /> },
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Navigate to="/today" replace /> },
          { path: 'today', element: <TodayPage /> },
          { path: 'appointments', element: <AppointmentsPage /> },
          { path: 'settings', element: <SettingsPage /> },
          { path: 'assistant', element: <AssistantPage /> },
          { path: 'labs', element: <LabsPage /> },
          { path: 'labs/:id', element: <LabPage /> },
          { path: 'materials', element: <MaterialsPage /> },
          { path: 'finance', element: <FinancePage /> },
          { path: 'cash', element: <CashPage /> },
          { path: 'reports', element: <ReportsPage /> },
          { path: 'doctors', element: <DoctorsPage /> },
          { path: 'doctors/:id', element: <DoctorPage /> },
          { path: 'patients', element: <PatientsPage /> },
          { path: 'patients/:id', element: <PatientPage /> },
          { path: 'plans/:planId', element: <PlanPage /> },
          { path: 'referrals', element: <ReferralsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])
