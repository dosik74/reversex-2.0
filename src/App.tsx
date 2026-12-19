import { MusicAccessProvider, MusicGate } from "@/components/MusicAccess";
import { MusicProvider } from "./pages/Deck";
import { useAnalytics } from "@/hooks/useAnalytics";
import VisitHistory, { historyPath } from './pages/VisitHistory';
import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Gamepad, Book } from "lucide-react";

import { ThemeProvider } from "@/context/ThemeContext";
import { LanguageProvider } from "@/context/LanguageContext";
import { BetaProvider } from "@/context/BetaContext";
import BetaRouteGuard from "./components/BetaRouteGuard";

import RouteLoader from "./components/RouteLoader";
import Layout from "./components/Layout";
const Index = lazy(() => import("./pages/Index"));
import ScrollRestoration from "./components/ScrollRestoration";
import ErrorBoundary from "./components/ErrorBoundary";
import { AppProvider } from "@/context/AppContext";
import { BookmarkProvider } from "@/context/BookmarkContext";
import { PlaybackProgressProvider } from "@/context/PlaybackProgressContext";

import "./App.css";

const Auth = lazy(() => import("./pages/Auth"));
const QRAuthPage = lazy(() => import("./pages/QRAuthPage"));
const QrScanPage = lazy(() => import("./pages/QrScanPage"));
const QuickPick = lazy(() => import("./pages/QuickPick"));
const Movies = lazy(() => import("./pages/Movies"));
const ExploreMovies = lazy(() => import("./pages/ExploreMovies"));
const MovieDetail = lazy(() => import("./pages/MovieDetail"));
const SeriesPage = lazy(() => import("./pages/Series"));
const SeriesDetail = lazy(() => import("./pages/SeriesDetail"));
const Watch = lazy(() => import("./pages/Watch"));
const PlayerHub = lazy(() => import("./pages/PlayerHub"));
const PersonPage = lazy(() => import("./pages/PersonPage"));
const CompanyPage = lazy(() => import("./pages/CompanyPage"));
const StudioPage = lazy(() => import("./pages/StudioPage"));
const WSHome = lazy(() => import("./pages/ws/WSHome"));
const WSShowPage = lazy(() => import("./pages/ws/WSShowPage"));
const Games = lazy(() => import("./pages/Games"));
const GameDetail = lazy(() => import("./pages/GameDetail"));
const Profile = lazy(() => import("./pages/Profile"));
const ProfileEdit = lazy(() => import("./pages/ProfileEdit"));
const MusicPage = lazy(() => import("./pages/Music"));
const PlaceholderPage = lazy(() => import("./pages/PlaceholderPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Settings = lazy(() => import("./pages/Settings"));
const TierLists = lazy(() => import("./pages/TierLists"));
const BookmarksNew = lazy(() => import("./pages/BookmarksNew"));
const Rated = lazy(() => import("./pages/Rated"));
const Top50 = lazy(() => import("./pages/Top50"));
const FriendsPage = lazy(() => import("./pages/Friends"));
const Recommendations = lazy(() => import("./pages/Recommendations"));
const FileDownload = lazy(() => import("./pages/FileDownload"));
const FileDownload2 = lazy(() => import("./pages/FileDownload2"));
const FileDownload3 = lazy(() => import("./pages/FileDownload3"));
const FileBrowserDownload = lazy(() => import("./pages/FileBrowserDownload"));
const YouTubeDownloader = lazy(() => import("./pages/YouTubeDownloader"));
const ProfileCard = lazy(() => import("./pages/ProfileCard"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const Tusau = lazy(() => import("./pages/Tusau"));
const Task20 = lazy(() => import("./pages/Task20"));
const Task21 = lazy(() => import("./pages/Task21"));
const Task22 = lazy(() => import("./pages/Task22"));
const Task23 = lazy(() => import("./pages/Task23"));
const Task24 = lazy(() => import("./pages/Task24"));
const Task25 = lazy(() => import("./pages/Task25"));
const Workspace = lazy(() => import("./pages/Workspace"));
const WorkspaceAuth = lazy(() => import("./pages/WorkspaceAuth"));
const WorkspaceProject = lazy(() => import("./pages/WorkspaceProject"));
const WorkspaceSettings = lazy(() => import("./pages/WorkspaceSettings"));
const WorkspaceInvite = lazy(() => import("./pages/WorkspaceInvite"));
const PasswordRecovery = lazy(() => import("./pages/PasswordRecovery"));
const PinkGlassPage = lazy(() => import("./pages/PinkGlassPage"));
const BatrPage = lazy(() => import("./pages/BatrPage"));

const AnalyticsTracker = () => {
  useAnalytics();
  return null;
};

const queryClient = new QueryClient();
const Lists = lazy(() => import("./pages/lists/Lists"));

const App = () => {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <LanguageProvider>
            <BetaProvider>
              <AppProvider>
                <BookmarkProvider>
                <PlaybackProgressProvider>
                <TooltipProvider>
                  <Toaster />
                  <Sonner />
                <BrowserRouter>
                <MusicAccessProvider><MusicProvider>
                <ScrollRestoration />
                <AnalyticsTracker />
                <Suspense fallback={<RouteLoader />}>
                <Routes>
                  <Route path="/auth" element={<Auth />} />
                  <Route path="/auth/google" element={<Auth />} />
                  <Route path="/auth/recovery" element={<PasswordRecovery />} />
                  <Route path="/qr-auth" element={<QRAuthPage />} />
                  <Route path="/br" element={<PinkGlassPage />} />
                  <Route path="/br-batyrhan" element={<BatrPage />} />

                  {/* Task Pages Routes */}
                  <Route path="/tasks/20" element={<Task20 />} />
                  <Route path="/tasks/21" element={<Task21 />} />
                  <Route path="/tasks/22" element={<Task22 />} />
                  <Route path="/tasks/23" element={<Task23 />} />
                  <Route path="/tasks/24" element={<Task24 />} />
                  <Route path="/tasks/25" element={<Task25 />} />

                  {/* Workspace Routes - Hidden/Secret */}
                  <Route path="/workspace-auth" element={<WorkspaceAuth />} />
                  <Route path="/workspace" element={<Workspace />} />
                  <Route path="/workspace/project/:projectId" element={<WorkspaceProject />} />
                  <Route path="/workspace/settings" element={<WorkspaceSettings />} />
                  <Route path="/workspace/invite/:inviteCode" element={<WorkspaceInvite />} />

                  {/* File Download Routes - Hidden/Secret */}
                  <Route path="/download/file" element={<FileDownload />} />
                  <Route path="/download/file2" element={<FileDownload2 />} />
                  <Route path="/download/file3" element={<FileDownload3 />} />
                  <Route path="/download/file_browser" element={<FileBrowserDownload />} />
                  <Route path="/youtube-downloader" element={<YouTubeDownloader />} />
                  <Route path="/de" element={<ProfileCard />} />

                  <Route element={<Layout />}>
                    <Route path={historyPath} element={<VisitHistory />} />
                    <Route path="/" element={<Index />} />
                    <Route path="/admin" element={<AdminDashboard />} />
                    <Route path="/quick-pick" element={<QuickPick />} />
                    <Route path="/movies" element={<Movies />} />
                    <Route path="/explore-movies" element={<ExploreMovies />} />
                    <Route path="/movie/:id" element={<MovieDetail />} />
                    <Route path="/series" element={<SeriesPage />} />
                    <Route path="/series/:id" element={<SeriesDetail />} />
                    <Route path="/watch/movie/:id" element={<Watch mediaType="movie" />} />
                    <Route path="/watch/series/:id" element={<Watch mediaType="series" />} />
                    <Route path="/watch/series/:id/:season/:episode" element={<Watch mediaType="series" />} />
                    <Route path="/player" element={<PlayerHub />} />
                    <Route path="/person/:id" element={<PersonPage />} />
                    <Route path="/company/:id" element={<CompanyPage />} />
                    <Route path="/studio/:type/:id" element={<StudioPage />} />
                    
                    {/* Beta Test (ReverseX Labs) Features - Protected */}
                    <Route path="/ws" element={<BetaRouteGuard featureName="Watch"><WSHome /></BetaRouteGuard>} />
                    <Route path="/ws/show/:id" element={<BetaRouteGuard featureName="Watch"><WSShowPage /></BetaRouteGuard>} />
                    <Route path="/recommendations" element={<BetaRouteGuard featureName="Рекомендации"><Recommendations /></BetaRouteGuard>} />
                    <Route path="/tier-lists" element={<BetaRouteGuard featureName="Тир-листы"><TierLists /></BetaRouteGuard>} />
                    
                    <Route path="/profile/:userId" element={<Profile />} />
                    <Route path="/profile/:userId/edit" element={<ProfileEdit />} />
                    <Route path="/id/:slug" element={<Profile />} />
                    <Route path="/bookmarks" element={<BookmarksNew />} />
                    <Route path="/rated" element={<Rated />} />
                    <Route path="/rated/:targetUserId" element={<Rated />} />
                    <Route path="/top50" element={<Top50 />} />
                    <Route path="/top50/:targetUserId" element={<Top50 />} />
                    <Route path="/friends" element={<FriendsPage />} />
                    <Route path="/bookmarks/:targetUserId" element={<BookmarksNew />} />
                    <Route path="/qr-scan" element={<QrScanPage />} />
                    <Route path="/settings" element={<Settings />} />
                    <Route path="/games" element={<Games />} />
                    <Route path="/lists/*" element={<Suspense fallback={<div role="status" className="p-10">Загружаем списки…</div>}><Lists /></Suspense>} />
                    <Route path="/game/:id" element={<GameDetail />} />
                    <Route path="/music/*" element={<MusicGate><MusicPage /></MusicGate>} />
                    <Route path="/lists/music" element={<MusicGate><MusicPage /></MusicGate>} />
                    <Route path="/books" element={<PlaceholderPage title="Books" icon={Book} />} />
                    <Route path="/tusau" element={<Tusau />} />
                    <Route path="/:username" element={<Profile />} />
                    <Route path="/:username/edit" element={<ProfileEdit />} />
                  </Route>

                  <Route path="*" element={<NotFound />} />
                </Routes>
                </Suspense>
              </MusicProvider></MusicAccessProvider>
              </BrowserRouter>
            </TooltipProvider>
                </PlaybackProgressProvider>
                </BookmarkProvider>
              </AppProvider>
            </BetaProvider>
          </LanguageProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
};

export default App;