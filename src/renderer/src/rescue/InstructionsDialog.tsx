import { useState } from "react";
import type { Macro } from "../../../shared/macros.js";
import { macroStepInstruction, macroToHtml, macroToMarkdown } from "../../../shared/rescue.js";

function downloadText(fileName: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function safeFileName(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned === "" ? "rescue-instructions" : cleaned;
}

/** Printable instructions for a keyboard-only rescue macro. */
export function InstructionsDialog({ macro, onClose }: { readonly macro: Macro; readonly onClose: () => void }) {
  const markdown = macroToMarkdown(macro);
  const html = macroToHtml(macro);
  const [copied, setCopied] = useState<string>();
  const copy = async (): Promise<void> => {
    try {
      await window.ghosthands.copyText(markdown);
      setCopied("Copied the Markdown instructions.");
    } catch {
      setCopied("Couldn't copy. Save the file instead.");
    }
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="rescue-instructions-title">
        <h2 id="rescue-instructions-title" className="heading">
          Instructions for {macro.name}
        </h2>
        <p className="body">
          These are the steps to type on the dead phone with an OTG keyboard. Print them, copy them or save them as a
          Markdown or HTML file.
        </p>
        <div className="rescue-instructions-print">
          <h3>{macro.name}</h3>
          <p>Keyboard-only steps for a phone with a dead screen. Use an OTG keyboard on the phone and type the keys exactly.</p>
          <ol>
            {macro.steps.map((step, index) => (
              <li key={`${index}-${step.kind}`}>{macroStepInstruction(step)}</li>
            ))}
          </ol>
        </div>
        <pre className="snippet rescue-markdown">{markdown}</pre>
        {copied !== undefined && (
          <p className="small rescue-status" role="status">
            {copied}
          </p>
        )}
        <div className="dialog-actions rescue-dialog-actions">
          <button type="button" className="btn sm" onClick={() => void copy()}>
            Copy Markdown
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => downloadText(`${safeFileName(macro.name)}.md`, markdown, "text/markdown")}
          >
            Save Markdown
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => downloadText(`${safeFileName(macro.name)}.html`, html, "text/html")}
          >
            Save HTML
          </button>
          <button type="button" className="btn sm" onClick={() => window.print()}>
            Print
          </button>
          <button type="button" className="btn sm primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
