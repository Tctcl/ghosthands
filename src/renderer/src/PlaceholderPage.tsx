import mark from "./assets/mark.svg";

const CAMERA_DOCS_URL = "https://tctcl.de/apps/ghosthands/docs/camera-and-audio/";

/** Placeholder page for a mode whose features are planned but not built yet. */
export function PlaceholderPage({ mode }: { mode: "camera" | "games" }) {
  if (mode === "camera") {
    return (
      <section className="placeholder" aria-labelledby="placeholder-title">
        <img src={mark} alt="" />
        <span className="chip label">Coming later</span>
        <h1 id="placeholder-title" className="title">
          Camera and audio
        </h1>
        <p className="body">
          Use your phone's cameras as a Windows virtual camera, its microphone as a PC microphone, and route audio
          between the PC and the phone.
        </p>
        <p className="body">
          This mode needs Windows 11 and its built-in virtual camera API. Audio routing uses VB-Cable, which you
          install yourself; Ghosthands does not install drivers.
        </p>
        <p className="body">It is coming later. Agents, screens and permissions work in every mode in the meantime.</p>
        <a className="button placeholder-link" href={CAMERA_DOCS_URL} target="_blank" rel="noreferrer">
          Read about camera and audio
        </a>
      </section>
    );
  }
  return (
    <section className="placeholder" aria-labelledby="placeholder-title">
      <img src={mark} alt="" />
      <span className="chip label">Coming later</span>
      <h1 id="placeholder-title" className="title">
        Games
      </h1>
      <p className="body">
        Play phone games from your PC with key and gamepad mapping, macros, and MCP tools for game-playing agents.
      </p>
      <p className="body">It is coming later, after macros and the game tools are built.</p>
      <p className="body">Agents, screens and permissions work in every mode in the meantime.</p>
    </section>
  );
}
