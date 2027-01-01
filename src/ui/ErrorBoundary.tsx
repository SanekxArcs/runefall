import { Component, ReactNode } from 'react';
import { appReload } from '../reload';
import { t } from '../i18n';

interface State {
  error: boolean;
}

/** Catches a failed screen (e.g. the 3D board chunk missing after a deploy) instead of a blank page.
 *  `quiet`: for decoration only, a failure shows nothing. `fallback`: shown instead of the error. */
export class ErrorBoundary extends Component<{ children: ReactNode; quiet?: boolean; fallback?: ReactNode }, State> {
  state: State = { error: false };

  static getDerivedStateFromError(): State {
    return { error: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Screen failed to render', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.quiet) return null;
    if (this.props.fallback) return this.props.fallback;
    return (
      <div className="screen lobby" role="alert">
        <h2>{t('err.title')}</h2>
        <p className="muted">{t('err.text')}</p>
        <button className="btn primary big" onClick={appReload}>
          {t('err.reload')}
        </button>
      </div>
    );
  }
}
