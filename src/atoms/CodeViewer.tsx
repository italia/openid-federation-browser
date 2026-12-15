import React, { useEffect, useRef } from "react";
import Prism from "prismjs";
import "prismjs/themes/prism-coy.css";
import "prismjs/components/prism-json";

export interface CodeViewerProps {
  code: string;
  language: string;
}

export const CodeViewer = ({ code, language }: CodeViewerProps) => {
  const codeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (codeRef.current) Prism.highlightElement(codeRef.current);
  }, [code, language]);

  return (
    <div className="Code">
      <pre>
        <code ref={codeRef} className={`language-${language}`}>
          {code}
        </code>
      </pre>
    </div>
  );
};
