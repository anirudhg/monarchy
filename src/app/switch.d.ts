import 'react';

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- must match React's declaration to merge
  interface InputHTMLAttributes<T> {
    /** On a checkbox, Safari (iOS 17.4+) draws a native switch. Others ignore it. */
    switch?: '';
  }
}
