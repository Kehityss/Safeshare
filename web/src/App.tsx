import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import GuestUpload from './pages/GuestUpload';
import GuestView from './pages/GuestView';
import AdminLogin from './pages/AdminLogin';
import AdminLayout from './pages/AdminLayout';
import EventsPage from './pages/EventsPage';
import EventDetail from './pages/EventDetail';
import StoragePage from './pages/StoragePage';
import WallPage from './pages/WallPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/admin" replace />} />
        <Route path="/e/:slug" element={<GuestUpload />} />
        <Route path="/v/:viewToken" element={<GuestView />} />
        <Route path="/wall/:slug" element={<WallPage />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<EventsPage />} />
          <Route path="events/:id" element={<EventDetail />} />
          <Route path="storage" element={<StoragePage />} />
        </Route>
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
