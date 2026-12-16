import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./styles.css";
import App from "./App";

const root = createRootRoute({ component: App });
const routes = (["/", "/comments", "/settings", "/shortcuts"] as const).map(
  (path) => createRoute({ getParentRoute: () => root, path }),
);
const router = createRouter({
  routeTree: root.addChildren(routes),
  history: createHashHistory(),
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const container = document.getElementById("root");
if (!container) throw new Error("Missing root element");
createRoot(container).render(<RouterProvider router={router} />);
