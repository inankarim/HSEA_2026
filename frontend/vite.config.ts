import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Serves admin.html for /123456789/admin* routes during local `vite dev`
 * and `vite preview`, matching production routing without mixing admin
 * code into index.html's bundle.
 */
function adminSpaFallback(): Plugin {
  const rewrite = (req: { url?: string }, _res: unknown, next: () => void) => {
    if (req.url && req.url.split("?")[0].startsWith("/123456789/admin")) {
      req.url = "/admin.html";
    }
    next();
  };
  return {
    name: "admin-spa-fallback",
    configureServer(server) {
      server.middlewares.use(rewrite);
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
    },
  };
}

export default defineConfig({
  plugins: [adminSpaFallback(), react(), tailwindcss()],
  build: {
    rollupOptions: {
      // Two independent entry points, two independent module graphs.
      // admin.html never imports anything from index.html's graph (and
      // vice versa), so the admin panel's routes/components never end up
      // in the public site's JS bundle — see src/AdminApp.tsx.
      input: {
        main: "index.html",
        admin: "admin.html",
      },
    },
  },
});
