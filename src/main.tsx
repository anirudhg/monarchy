import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { installTrustedTypesPolicy } from './pwa/trustedTypes';
import './app/styles.css';

// Before anything else runs: the CSP requires Trusted Types.
installTrustedTypesPolicy();

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
