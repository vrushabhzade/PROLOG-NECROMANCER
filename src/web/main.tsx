import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Fonts are bundled with the app (no font CDN), so no third-party request leaves the browser.
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-devanagari';
import { App } from './App.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
