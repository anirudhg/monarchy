import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { listenForInstallPrompt } from './pwa/installPrompt';
import { installTrustedTypesPolicy } from './pwa/trustedTypes';
import './app/styles.css';

// Before anything else runs: the CSP requires Trusted Types.
installTrustedTypesPolicy();
// Chrome offers to install once, early: keep the offer for the Install button.
listenForInstallPrompt();

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing #root element');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
