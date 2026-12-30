import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { initApiBaseUrl } from './lib/apiConfig';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

void initApiBaseUrl().finally(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});
