import { Component, createRef, Suspense } from "react";
import { editorForAttempt } from "./loadEditor.js";

export default class EditorBoundary extends Component {
  state = { failed: false, Editor: editorForAttempt() };
  recovery = createRef();

  static getDerivedStateFromError() {
    return { failed: true };
  }

  // CodeMirror also reports errors from extensions outside React's render cycle.
  onEditorError = (error) => {
    console.error("CodeMirror", error);
    this.setState({ failed: true });
  };

  render() {
    const { Editor, failed } = this.state;
    const { cancel } = this.props;
    if (failed) {
      return (
        <section className="editor-failure" role="alert">
          <strong>Не удалось открыть редактор</strong>
          <p>Попробуйте ещё раз или вернитесь к обычному сообщению.</p>
          <div className="button-row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => this.setState({ failed: false, Editor: editorForAttempt() })}
            >
              Повторить
            </button>
            <button type="button" className="btn btn-sm btn-outline" onClick={cancel}>
              Вернуться к тексту
            </button>
          </div>
        </section>
      );
    }
    return (
      <Suspense
        fallback={
          <div className="chat-status" role="status">
            Открываем редактор…
          </div>
        }
      >
        <Editor {...this.props} recovery={this.recovery} onEditorError={this.onEditorError} />
      </Suspense>
    );
  }
}
