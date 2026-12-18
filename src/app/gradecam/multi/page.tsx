import type { Metadata } from 'next';
import { MultiCardCapture } from '@/components/gradecam/MultiCardCapture';

export const metadata: Metadata = {
  title: 'GradeCam Multi-Card — Angled Capture & Smart Flip Pairing',
  robots: { index: false, follow: false },
};

export default function GradeCamMultiPage() {
  return <MultiCardCapture />;
}
