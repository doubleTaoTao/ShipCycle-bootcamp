import { Navigate, Route, Routes } from 'react-router-dom';

import { AssistantPage } from './pages/Assistant';
import { PortalPage } from './pages/Portal';
import { ProjectDetail, ProjectList } from './pages/Projects';
import { RequirementDetail, RequirementList } from './pages/Requirements';
import { RoadmapPage } from './pages/Roadmap';
import { RunDetail } from './pages/RunDetail';
import { RunList } from './pages/Runs';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<PortalPage />} />
      <Route path="/assistant" element={<AssistantPage />} />
      <Route path="/assistant/:sid" element={<AssistantPage />} />
      <Route path="/projects" element={<ProjectList />} />
      <Route path="/projects/:key" element={<ProjectDetail />} />
      <Route path="/requirements" element={<RequirementList />} />
      <Route path="/requirements/:id" element={<RequirementDetail />} />
      <Route path="/runs" element={<RunList />} />
      <Route path="/runs/:id" element={<RunDetail />} />
      <Route path="/roadmap" element={<RoadmapPage />} />
      <Route path="*" element={<Navigate to="/assistant" replace />} />
    </Routes>
  );
}
