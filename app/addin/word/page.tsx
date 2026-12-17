'use client';
// Nyaya Setu task pane for Microsoft Word. Loaded by the Office add-in
// manifest at /addins/word/manifest.xml. Outside Office (or with ?preview=1)
// it runs in Preview mode over a real matter document.
import { AddinHost } from '@/components/os/addin/host';

export default function WordAddinPage() {
  return <AddinHost host="word" />;
}
