import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { ForYouProvider } from "./components/forYou";
import { NewIdeaProvider } from "./components/newIdeaContext";
import { ProjectFilterProvider } from "./components/projectFilterContext";
import { UsageProvider } from "./components/usage";
import { Board } from "./pages/Board";
import { Card } from "./pages/Card";
import { ForYou } from "./pages/ForYou";
import { ProjectChat } from "./pages/ProjectChat";
import { Projects } from "./pages/Projects";
import { RolePrompts } from "./pages/RolePrompts";
import { Usage } from "./pages/Usage";
import "./styles/tokens.css";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ProjectFilterProvider>
        <ForYouProvider>
          <UsageProvider>
            <NewIdeaProvider>
              <Routes>
                <Route path="/" element={<Board />} />
                <Route path="/cards/:id" element={<Card />} />
                <Route path="/projects/:projectId/chat" element={<ProjectChat />} />
                <Route path="/projects/:projectId/chat/:chatId" element={<ProjectChat />} />
                <Route path="/for-you" element={<ForYou />} />
                <Route path="/projects" element={<Projects />} />
                <Route path="/usage" element={<Usage />} />
                <Route path="/roles" element={<RolePrompts />} />
                <Route path="/roles/:name" element={<RolePrompts />} />
              </Routes>
            </NewIdeaProvider>
          </UsageProvider>
        </ForYouProvider>
      </ProjectFilterProvider>
    </BrowserRouter>
  </StrictMode>,
);
