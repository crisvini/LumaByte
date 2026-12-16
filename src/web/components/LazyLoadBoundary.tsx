import { Button } from 'antd';
import { Component, type ReactNode } from 'react';

export class LazyLoadBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { readonly failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (this.state.failed) {
      return <div role="alert">This control could not be loaded. <Button onClick={() => window.location.reload()}>Reload LumaByte</Button></div>;
    }
    return this.props.children;
  }
}
