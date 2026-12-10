import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

// The service worker answers every unknown navigation with this page, including ".../live"
// without its trailing slash; send that on to the camera wall's own page at live/
if (/\/live$/.test(window.location.pathname)) {
  const { pathname, search, hash } = window.location;
  window.location.replace(`${pathname}/${search}${hash}`);
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallbackTitle="MV Kaani hit a rendering error">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
