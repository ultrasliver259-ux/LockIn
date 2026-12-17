import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.tsx";
import { loadPreferences } from "./model/preferences.ts";
import { applyAppearance } from "./model/theme.ts";
import "./style.css";

applyAppearance(loadPreferences());

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
