import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
});

// jsdom doesn't scroll; the app calls this to bring content into view.
Element.prototype.scrollIntoView = () => {};
