import { useCallback, useEffect, useState } from "react";
import { DocumentList } from "./pages/DocumentList.tsx";
import { ReviewPage } from "./pages/ReviewPage.tsx";

const REVIEW_PATH = /^\/documents\/([^/]+)$/;

/** The shell: a header with the active provider, and two screens chosen by the path. */
export function App() {
  const [path, setPath] = useState(() => window.location.pathname);
  const [provider, setProvider] = useState<string | null>(null);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    fetch("/api/health")
      .then((response) => response.json() as Promise<{ provider: string }>)
      .then((body) => setProvider(body.provider))
      .catch(() => setProvider(null));
  }, []);

  const navigate = useCallback((next: string) => {
    window.history.pushState({}, "", next);
    setPath(next);
  }, []);

  const reviewId = REVIEW_PATH.exec(path)?.[1];

  return (
    <>
      <header className="app-header">
        <a
          href="/"
          className="brand"
          onClick={(event) => {
            event.preventDefault();
            navigate("/");
          }}
        >
          Document Extractor
        </a>
        {provider ? (
          <p className="provider">
            {provider === "claude"
              ? "Extracting with Claude"
              : "Offline rules: a stand-in, not a model"}
          </p>
        ) : null}
      </header>
      <main id="main" tabIndex={-1}>
        {reviewId ? (
          <ReviewPage key={reviewId} id={decodeURIComponent(reviewId)} onNavigate={navigate} />
        ) : (
          <DocumentList onOpen={(id) => navigate(`/documents/${id}`)} />
        )}
      </main>
    </>
  );
}
