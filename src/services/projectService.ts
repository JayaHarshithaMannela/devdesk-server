import { Project, ProjectInput } from '../types/project';
import { createProject, getAllProjects, getProjectById } from '../data/store';

export const listProjects = async (ownerId?: string): Promise<Project[]> => {
  if (!ownerId) {
    return [];
  }
  const all = await getAllProjects();
  return all.filter((project) => project.ownerId === ownerId);
};

export const addProject = async (input: ProjectInput): Promise<Project> => {
  const now = new Date().toISOString();
  const project: Project = {
    id: `proj-${Date.now()}`,
    ownerId: input.ownerId,
    name: input.name,
    description: input.description,
    createdAt: now,
    updatedAt: now
  };
  return await createProject(project);
};

export const findProject = async (projectId: string, ownerId?: string): Promise<Project | undefined> => {
  const project = await getProjectById(projectId);
  if (!project || !ownerId) {
    return project;
  }
  return project.ownerId === ownerId ? project : undefined;
};
