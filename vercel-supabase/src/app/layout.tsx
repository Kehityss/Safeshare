import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Safeshare — Private Event Photo Drop',
  description: 'Blind guest event photo dropbox with Google Drive, OneDrive, and Supabase storage.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased selection:bg-[#007AFF]/20">{children}</body>
    </html>
  );
}
