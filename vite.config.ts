import steam from "./api/steam.js";
import { RESERVED_SLUGS } from "./src/lib/profileSlugs";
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
    name: "initial-route-preload",
    apply: "build",
    transformIndexHtml(html, { bundle }) {
      const routes: Record<string, string> = {};
      for (const file of Object.values(bundle ?? {})) {
        if (file.type !== "chunk" || !file.isDynamicEntry) continue;
        const page = file.facadeModuleId?.split("/pages/")[1]?.replace(/\.tsx$/, "");
        if (page && ["Index","Profile","Movies","Series","Games","BookmarksNew","Rated","MovieDetail","SeriesDetail"].includes(page))
          routes[page] = "/" + file.fileName;
      }
      return html.replace("</head>", `<script>
        (() => {
          const [,root,id,action] = location.pathname.split("/");
          const page = ({"":"Index",movies:"Movies",movie:"MovieDetail",series:id?"SeriesDetail":"Series",
            games:"Games",bookmarks:"BookmarksNew",rated:"Rated",profile:action?"":"Profile",id:"Profile"})[root] ?? (!id && !${JSON.stringify([...RESERVED_SLUGS,"top50","friends","lists","player","history","quick-pick"])}.includes(root.toLowerCase()) ? "Profile" : "");
          const href = ${JSON.stringify(routes)}[page];
          if (!href) return;
          const link = document.createElement("link");
          link.rel = "modulepreload";
          link.crossOrigin = "";
          link.href = href;
          document.head.append(link);
        })();
      </script></head>`);
    },
  }, {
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
      server.middlewares.use("/api/steam", steam);
      server.middlewares.use("/api/music", music);
      server.middlewares.use("/api/wallpapers", wallpapers);
      server.middlewares.use("/api/episode-rating", episodeRating);
      server.middlewares.use("/api/russian-players", russianPlayers);
      server.middlewares.use("/api/torrents", torrentsHandler);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/steam", steam);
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
