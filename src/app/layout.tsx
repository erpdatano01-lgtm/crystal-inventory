import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ShopProvider } from '@/components/ShopProvider';

export const metadata: Metadata = {
  title: 'Crystal Inventory | ระบบบริหารจัดการสต็อกหินและบัญชี',
  description: 'ระบบจัดการสต็อกร้านหินมงคล คริสตัล แร่ธรรมชาติ บันทึกค่าใช้จ่าย เปิดบิลขาย และพิมพ์ป้ายบาร์โค้ด/QR',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="th">
      <body className="bg-slate-50 text-slate-900 antialiased selection:bg-purple-200 selection:text-purple-900">
        <ShopProvider>{children}</ShopProvider>
      </body>
    </html>
  );
}
