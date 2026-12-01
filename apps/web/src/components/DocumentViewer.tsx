import { useEffect, useState } from "react";

interface DocumentViewerProps {
  fileUrl: string;
  mediaType: string;
  fileName: string;
}

/** The original document as it was uploaded: a PDF or image viewer, or the text itself. */
export function DocumentViewer({ fileUrl, mediaType, fileName }: DocumentViewerProps) {
  const isText = mediaType.startsWith("text/");
  const [text, setText] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!isText) return;
    let cancelled = false;
    fetch(fileUrl)
      .then((response) => response.text())
      .then((body) => {
        if (!cancelled) setText(body);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [fileUrl, isText]);

  let content;
  if (mediaType === "application/pdf") {
    content = (
      <iframe className="viewer-frame" src={fileUrl} title={`Original document: ${fileName}`} />
    );
  } else if (mediaType.startsWith("image/")) {
    content = <img className="viewer-image" src={fileUrl} alt={`Original document: ${fileName}`} />;
  } else if (loadError) {
    content = <p role="alert">The original text could not be loaded.</p>;
  } else {
    content = (
      <pre className="viewer-text" aria-label={`Original text: ${fileName}`}>
        {text ?? "Loading…"}
      </pre>
    );
  }

  return (
    <section className="viewer" aria-label="Original document">
      {content}
    </section>
  );
}
