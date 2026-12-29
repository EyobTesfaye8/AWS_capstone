import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { SpecialistLayout } from './components/SpecialistLayout';
import { AuthProvider } from './context/AuthContext';
import { SettingsProvider } from './context/SettingsContext';
import { ToastProvider } from './context/ToastContext';
import { AdminUsersPage } from './pages/AdminUsersPage';
import { CropCategoriesPage } from './pages/CropCategoriesPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentDetailPage } from './pages/DocumentDetailPage';
import { DocumentLibraryPage } from './pages/DocumentLibraryPage';
import { LoginPage } from './pages/LoginPage';
import { OutbreakAnalyticsPage } from './pages/OutbreakAnalyticsPage';
import { ProcessingPipelinePage } from './pages/ProcessingPipelinePage';
import { RagTestingPage } from './pages/RagTestingPage';
import { SettingsPage } from './pages/SettingsPage';
import { SpecialistAssistantPage } from './pages/SpecialistAssistantPage';
import { TriagePage } from './pages/TriagePage';
import { UploadDocumentsPage } from './pages/UploadDocumentsPage';
import { VectorDatabasePage } from './pages/VectorDatabasePage';

export function App() {
  return (
    <SettingsProvider>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              {/* Standalone Agricultural Specialist Portal (single login gate unlocks BOTH tabs) */}
              <Route path="/specialist" element={<SpecialistLayout />}>
                <Route index element={<Navigate to="/specialist/cases" replace />} />
                <Route path="cases" element={<TriagePage />} />
                <Route path="triage" element={<Navigate to="/specialist/cases" replace />} />
                <Route path="assistant" element={<SpecialistAssistantPage />} />
              </Route>

              {/* Admin Portal */}
              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<DashboardPage />} />
                <Route path="/outbreaks" element={<OutbreakAnalyticsPage />} />
                <Route path="/users" element={<AdminUsersPage />} />
                <Route path="/upload" element={<UploadDocumentsPage />} />
                <Route path="/documents" element={<DocumentLibraryPage />} />
                <Route path="/documents/:documentId" element={<DocumentDetailPage />} />
                <Route path="/crops" element={<CropCategoriesPage />} />
                <Route path="/pipeline" element={<ProcessingPipelinePage />} />
                <Route path="/vector-db" element={<VectorDatabasePage />} />
                <Route path="/rag-testing" element={<RagTestingPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </SettingsProvider>
  );
}

export default App;
