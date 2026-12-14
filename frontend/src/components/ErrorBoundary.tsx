import React from "react";
import { ErrorState } from "./UiPrimitives";

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || "Unexpected rendering error." };
  }

  render() {
    if (this.state.hasError) {
      return (
        <ErrorState
          message={this.state.message}
          onRetry={() => this.setState({ hasError: false, message: "" })}
        />
      );
    }
    return this.props.children;
  }
}
