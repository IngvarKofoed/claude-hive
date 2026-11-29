import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { ForYouProvider } from "./components/forYou";
import { NewIdeaProvider } from "./components/newIdeaContext";
import { ProjectFilterProvider } from "./components/projectFilterContext";
import { Board } from "./pages/Board";
import { Card } from "./pages/Card";
import { ForYou } from "./pages/ForYou";
import { ProjectChat } from "./pages/ProjectChat";
import { Projects } from "./pages/Projects";
import { RolePrompts } from "./pages/RolePrompts";
import "./styles/tokens.css";
import "./styles/global.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ProjectFilterProvider>
        <ForYouProvider>
          <NewIdeaProvider>
            <Routes>
              <Route path="/" element={<Board />} />
              <Route path="/cards/:id" element={<Card />} />
              <Route path="/projects/:projectId/chat" element={<ProjectChat />} />
              <Route path="/projects/:projectId/chat/:chatId" element={<ProjectChat />} />
              <Route path="/for-you" element={<ForYou />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/roles" element={<RolePrompts />} />
              <Route path="/roles/:name" element={<RolePrompts />} />
            </Routes>
          </NewIdeaProvider>
        </ForYouProvider>
      </ProjectFilterProvider>
    </BrowserRouter>
  </StrictMode>,
);
