import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { ForYouProvider } from "./components/forYou";
import { NewIdeaProvider } from "./components/newIdeaContext";
import { ProjectFilterProvider } from "./components/projectFilterContext";
import { NotifySettingsProvider } from "./components/notifySettings";
import { UsageProvider } from "./components/usage";
import { Board } from "./pages/Board";
import { Card } from "./pages/Card";
import { ForYou } from "./pages/ForYou";
import { ProjectChat } from "./pages/ProjectChat";
import { Projects } from "./pages/Projects";
import { RolePrompts } from "./pages/RolePrompts";
import { Sessions } from "./pages/Sessions";
import { Tokens } from "./pages/Tokens";
import { Settings } from "./pages/Settings";
import { Usage } from "./pages/Usage";
import "./styles/tokens.css";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ProjectFilterProvider>
        <ForYouProvider>
          <UsageProvider>
            <NotifySettingsProvider>
            <NewIdeaProvider>
              <Routes>
                <Route path="/" element={<Board />} />
                <Route path="/cards/:id" element={<Card />} />
                <Route path="/cards/:id/sessions" element={<Sessions />} />
                <Route path="/cards/:id/sessions/:sessionId" element={<Sessions />} />
                <Route path="/cards/:id/tokens" element={<Tokens />} />
                <Route path="/projects/:projectId/chat" element={<ProjectChat />} />
                <Route path="/projects/:projectId/chat/:chatId" element={<ProjectChat />} />
                <Route path="/for-you" element={<ForYou />} />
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
  </StrictMode>,
);
