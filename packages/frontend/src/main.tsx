import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { ForYouProvider } from "./components/forYou";
import { NewIdeaProvider } from "./components/newIdeaContext";
import { ProjectFilterProvider } from "./components/projectFilterContext";
import { NotifySettingsProvider } from "./components/notifySettings";
import { ThemeProvider } from "./components/theme";
import { UsageProvider } from "./components/usage";
import { Board } from "./pages/Board";
import { Card } from "./pages/Card";
import { ForYou } from "./pages/ForYou";
import { Ideas } from "./pages/Ideas";
import { ProjectChat } from "./pages/ProjectChat";
import { Projects } from "./pages/Projects";
import { RolePrompts } from "./pages/RolePrompts";
import { Sessions } from "./pages/Sessions";
import { Tokens } from "./pages/Tokens";
import { History } from "./pages/History";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
    <BrowserRouter>
      <ProjectFilterProvider>
        <ForYouProvider>
          <UsageProvider>
            <NotifySettingsProvider>
            <NewIdeaProvider>
              <Routes>
                <Route path="/" element={<ForYou />} />
                <Route path="/board" element={<Board />} />
                <Route path="/cards/:id" element={<Card />} />
                <Route path="/cards/:id/sessions" element={<Sessions />} />
                <Route path="/cards/:id/sessions/:sessionId" element={<Sessions />} />
                <Route path="/cards/:id/tokens" element={<Tokens />} />
                <Route path="/cards/:id/history" element={<History />} />
                <Route path="/cards/:id/history/:visitId" element={<History />} />
                <Route path="/projects/:projectId/chat" element={<ProjectChat />} />
                <Route path="/projects/:projectId/chat/:chatId" element={<ProjectChat />} />
                <Route path="/projects/:projectId/ideas" element={<Ideas />} />
                <Route path="/for-you" element={<Navigate to="/" replace />} />
                <Route path="/projects" element={<Projects />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/usage" element={<Usage />} />
                <Route path="/roles" element={<RolePrompts />} />
                <Route path="/roles/:name" element={<RolePrompts />} />
              </Routes>
            </NewIdeaProvider>
            </NotifySettingsProvider>
          </UsageProvider>
        </ForYouProvider>
      </ProjectFilterProvider>
    </BrowserRouter>
    </ThemeProvider>
  </StrictMode>,
);
