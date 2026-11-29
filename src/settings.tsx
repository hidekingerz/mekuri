import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import SettingsApp from "./SettingsApp";
import "./styles/global.css";
import "./styles/settings.css";

// biome-ignore lint/style/noNonNullAssertion: root element always exists in settings.html
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SettingsApp />
  </StrictMode>,
);
