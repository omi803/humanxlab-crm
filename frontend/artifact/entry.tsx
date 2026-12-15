// Entry for the claude.ai artifact build: same UI, data kept in the artifact's shared database.
import { createRoot } from "react-dom/client";
import App from "../src/components/App";
import { artifactBackend } from "../src/lib/artifactBackend";

createRoot(document.getElementById("root")!).render(<App backend={artifactBackend()} />);
