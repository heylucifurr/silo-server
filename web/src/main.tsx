import { createRoot } from "react-dom/client";
// The stylesheets come first: the browser orders cascade layers by first
// appearance, so a layered stylesheet that App's imports pull in ahead of
// app.css (Tailwind's layers) would put `base` above `utilities`.
import "./fonts.css";
import "./app.css";
// After app.css: the WeFlix theme adds tokens and shell rules of its own, and
// the offset override at the end of it has to win against app.css.
import "./themes/weflix.css";
import App from "./App";
import { installPreloadErrorReload } from "./lib/reloadOnPreloadError";
import { initPointerCapability } from "./lib/pointerCapability";
import { installLinkTokenHandling } from "./lib/linkToken";
import { installSpatialNavigation } from "./lib/spatialNavigation";
import { installGamepadInput } from "./lib/gamepadInput";

// First, so nothing that reads the address sees a reset or invitation token.
installLinkTokenHandling();
installPreloadErrorReload();
// Before render, so the first paint already knows whether hover reveals apply.
initPointerCapability();
// Remotes and D-pads move focus with the arrow keys.
installSpatialNavigation();
installGamepadInput();

const root = document.getElementById("root");
if (root === null) throw new Error("Root element #root not found");
createRoot(root).render(<App />);
