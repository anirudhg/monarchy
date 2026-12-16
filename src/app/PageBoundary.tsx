import { Component, type ReactNode } from 'react';
import { BackButton } from './BackButton';

interface Props {
  /** Changes when the data does, to try the page again. */
  resetKey: number;
  /** Where Back goes, for a page opened over another. */
  back?: { label: string; onBack: () => void };
  children: ReactNode;
}

/**
 * One page failing shows that page's failure, not a blank app: the tab bar and Back keep working,
 * so whatever broke it can be undone elsewhere (audit F2).
 */
interface State {
  failed: boolean;
  resetKey: number;
}

export class PageBoundary extends Component<Props, State> {
  override state: State = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.resetKey ? null : { failed: false, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const { back } = this.props;
    return (
      <section role="alert">
        {back && <BackButton label={back.label} onBack={back.onBack} />}
        <h1>Something went wrong</h1>
        <p>Nothing was changed.</p>
      </section>
    );
  }
}
