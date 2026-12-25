import { Component, type ReactNode } from "react";

/** Without this, one mistake in any component would leave an empty page. */
export class Safety extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="hello" role="alert">
        <h2>This page stopped working</h2>
        <p>Nothing is lost. Everything you saved is still there.</p>
        <button type="button" className="btn go" onClick={() => location.assign("/")}>Load it again</button>
      </div>
    );
  }
}
