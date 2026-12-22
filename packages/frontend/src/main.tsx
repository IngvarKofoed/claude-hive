import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { DeviceProvider } from "./components/device";
import { ForYouProvider } from "./components/forYou";
import { AddProjectProvider } from "./components/addProjectContext";
import { BackendNamesStartup } from "./components/backendNames";
import { HiveUpdatesStartup } from "./components/hiveUpdates";
import { NamedAddress, UnnamedAddress } from "./components/addressLookup";
import { NewIdeaProvider } from "./components/newIdeaContext";
import { ProjectFilterProvider } from "./components/projectFilterContext";
import { NotifySettingsProvider } from "./components/notifySettings";
import { VisibleScreen } from "./components/phone";
import { registerPageWorker } from "./components/pageWorker";
import { AppBadgeStartup } from "./components/appBadge";
import { DesktopStartup } from "./components/desktop";
import { PushStartup } from "./components/push";
import { ThemeProvider } from "./components/theme";
import { UsageProvider } from "./components/usage";
import { Bin } from "./pages/Bin";
import { Board } from "./pages/Board";
import { cardRoutes, projectRoutes } from "./pages/cardRoutes";
import { ForYou } from "./pages/ForYou";
import { Projects } from "./pages/Projects";
import { RolePrompts } from "./pages/RolePrompts";
import { Stats } from "./pages/Stats";
import { Settings } from "./pages/Settings";
import { Usage } from "./pages/Usage";
// The fonts ship with the page, so it looks the same with no network: the family names stay the ones --font-ui and
// --font-mono name. Italic is for the dark theme's thinking entries and chat emphasis, which are set in JetBrains Mono.
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/inter/400-italic.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "@fontsource/jetbrains-mono/700.css";
import "@fontsource/jetbrains-mono/400-italic.css";
import "./styles/tokens.css";
import "./styles/global.css";

registerPageWorker();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
    <DeviceProvider>
    <BrowserRouter>
      <ProjectFilterProvider>
        <ForYouProvider>
          <UsageProvider>
            <NotifySettingsProvider>
            <NewIdeaProvider>
            <AddProjectProvider>
              {/* First, so the visible screen is written on <html> before any page reads it or listens. */}
              <VisibleScreen />
              <BackendNamesStartup />
              <HiveUpdatesStartup />
              <PushStartup />
              <DesktopStartup />
              <AppBadgeStartup />
              <Routes>
                <Route path="/" element={<ForYou />} />
                <Route path="/board" element={<Board />} />
                <Route path="/bin" element={<Bin />} />
                {/* A card's, chat's and Ideas page's address, unnamed or naming its machine
                    (docs/specs/2026-12-19-several-backends-in-one-page.md, Addresses). */}
                <Route element={<UnnamedAddress />}>
                  {cardRoutes}
                  {projectRoutes}
                </Route>
                <Route path="/on/:machine" element={<NamedAddress />}>
                  {cardRoutes}
                  {projectRoutes}
                </Route>
                <Route path="/for-you" element={<Navigate to="/" replace />} />
                <Route path="/projects" element={<Projects />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/usage" element={<Usage />} />
                <Route path="/roles" element={<RolePrompts />} />
                <Route path="/roles/:name" element={<RolePrompts />} />
                <Route path="/stats" element={<Stats />} />
              </Routes>
            </AddProjectProvider>
            </NewIdeaProvider>
            </NotifySettingsProvider>
          </UsageProvider>
        </ForYouProvider>
      </ProjectFilterProvider>
    </BrowserRouter>
    </DeviceProvider>
    </ThemeProvider>
  </StrictMode>,
);
