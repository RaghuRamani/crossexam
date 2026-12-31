import "./style/base.css";
import "./style/frame.css";
import "./style/controls.css";
import "./style/overlay.css";
import "./style/conversations.css";
import "./style/rules.css";
import "./style/agents.css";
import "./style/results.css";
import "./style/guide.css";
import "./style/responsive.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { brand } from "../shared/brand";
import { Frame, Home } from "./app/Frame";
import { Guide } from "./app/Guide";
import { Welcome } from "./app/Welcome";
import { signInFromLink } from "./lib/start";
import { SuiteProvider } from "./lib/suite";
import { Overlays } from "./ui/overlay";
import { Safety } from "./ui/safety";

/*
 * After a new version is published, a tab from before it asks for files that are gone. Load the
 * new version instead, but only once a minute, so a real outage cannot turn into a reload loop.
 */
addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("reloaded") ?? 0);
  if (Date.now() - last < 60_000) return;
  event.preventDefault();
  sessionStorage.setItem("reloaded", String(Date.now()));
  location.reload();
});

await signInFromLink();

const failed = (why: string) => (
  <div className="hello">
    <h2>{brand.name} did not load</h2>
    <p>{why}</p>
    <button type="button" className="btn go" onClick={() => location.reload()}>Try again</button>
  </div>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Safety>
      <BrowserRouter>
        <SuiteProvider waiting={<div className="empty">Loading...</div>} failed={failed}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/guide" element={<Guide />} />
            <Route path="/:agent/*" element={<Frame />} />
          </Routes>
          <Welcome />
        </SuiteProvider>
        <Overlays />
      </BrowserRouter>
    </Safety>
  </StrictMode>,
);
