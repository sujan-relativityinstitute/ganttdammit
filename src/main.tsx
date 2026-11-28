import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/roboto"; // bundled, so every platform shows the same font, offline too
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
