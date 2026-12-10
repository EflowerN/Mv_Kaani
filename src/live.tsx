import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveCameraWall } from './components/LiveStreamsSection';
import type { LangMode } from './types/api';

// Same language as the main page last used
function readLang(): LangMode {
  try {
    return localStorage.getItem('mv-kaani-lang') === 'dv' ? 'dv' : 'en';
  } catch {
    return 'en';
  }
}

const lang = readLang();
document.documentElement.dir = lang === 'dv' ? 'rtl' : 'ltr';
document.documentElement.lang = lang;

// The cameras sit in the main page's weather section
const APP_URL = '../#weather';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary fallbackTitle="Live cameras hit a rendering error">
      <LiveCameraWall lang={lang} appUrl={APP_URL} />
    </ErrorBoundary>
  </StrictMode>,
);
