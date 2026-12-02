import React from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.js";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root not found");
}

async function start() {
  if (import.meta.env.VITE_PUBLIC_DEMO === '1') {
    const { default: keyring } = await import('../../demo/keyring.json');
    for (const [name, seed] of Object.entries(keyring)) {
      if (localStorage.getItem(name) === null) localStorage.setItem(name, seed);
    }
  }
  createRoot(container!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
void start();
