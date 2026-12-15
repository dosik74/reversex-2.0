import music from "./api/music.js";
import wallpapers from "./api/wallpapers.js";
import { siteLogo } from "./src/brand";
import { defineConfig, loadEnv, type Plugin } from "vite";
import episodeRating from "./api/episode-rating.js";
import russianPlayers from "./api/russian-players.js";
import torrentsHandler from "./api/torrents.js";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    watch: {
      // OneDrive блокирует файлы в этих папках → вотчер падает с EBUSY
      ignored: ["**/dist/**", "**/button/**", "**/design-references/**"],
    },
  },
  plugins: [{
    name: "site-logo",
    transformIndexHtml: { order: "pre", handler(html) {
      return html.replaceAll("%SITE_LOGO%", siteLogo);
    } },
  }, {
    name: "episode-rating-api",
    configResolved(config) {
      // Only the local server middleware needs these provider credentials.
      if (config.command !== "serve") return;
      const providers = loadEnv(config.mode, config.envDir, ["MUSIXMATCH_", "ACRCLOUD_", "YOUTUBE_API_KEY"]);
      for (const [name, value] of Object.entries(providers)) process.env[name] ??= value;
    },
    configureServer(server) {
      server.middlewares.use("/api/music", music);
      server.middlewares.use("/api/wallpapers", wallpapers);
      server.middlewares.use("/api/episode-rating", episodeRating);
      server.middlewares.use("/api/russian-players", russianPlayers);
      server.middlewares.use("/api/torrents", torrentsHandler);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/music", music);
      server.middlewares.use("/api/wallpapers", wallpapers);
      server.middlewares.use("/api/episode-rating", episodeRating);
      server.middlewares.use("/api/russian-players", russianPlayers);
      server.middlewares.use("/api/torrents", torrentsHandler);
    },
  } satisfies Plugin, react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
