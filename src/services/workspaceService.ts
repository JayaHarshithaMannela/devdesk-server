import { Project, ProjectInput } from '../types/project';
import {
  createProject,
  getAllProjects,
  getProjectById,
  getProjectByWorkspaceIdAndOwner,
  getProjectByNameAndOwner,
  deleteProjectById,
  updateProject
} from '../data/store';

export const listWorkspaces = async (ownerId?: string): Promise<Project[]> => {
  const all = await getAllProjects();
  if (!ownerId) {
    return [];
  }
  return all.filter((project) => project.ownerId === ownerId);
};

export const addImportedWorkspace = async (input: ProjectInput & { ownerId?: string; workspaceId?: string; repoUrl?: string; packageManager?: string; metadata?: Record<string, string>; selectedPaths?: string[]; files?: Array<{ path: string; content: string }> }): Promise<Project> => {
  const now = new Date().toISOString();
  const existingByWorkspaceId = input.workspaceId ? await getProjectByWorkspaceIdAndOwner(input.workspaceId, input.ownerId) : undefined;
  const existingByName = existingByWorkspaceId ? undefined : await getProjectByNameAndOwner(input.name, input.ownerId);

  if (existingByWorkspaceId || existingByName) {
    const existing = existingByWorkspaceId || existingByName!;
    const updatedWorkspace: Project = {
      ...existing,
      workspaceId: input.workspaceId || existing.workspaceId,
      name: input.name,
      description: input.description,
      repoUrl: input.repoUrl,
      packageManager: input.packageManager,
      metadata: input.metadata,
      selectedPaths: input.selectedPaths,
      files: input.files,
      updatedAt: now
    };
    return await updateProject(updatedWorkspace);
  }

  const project: Project = {
    id: input.workspaceId || `proj-${Date.now()}`,
    ownerId: input.ownerId,
    workspaceId: input.workspaceId,
    name: input.name,
    description: input.description,
    repoUrl: input.repoUrl,
    packageManager: input.packageManager,
    metadata: input.metadata,
    selectedPaths: input.selectedPaths,
    files: input.files,
    createdAt: now,
    updatedAt: now
  };

  return await createProject(project);
};

export const findWorkspace = async (workspaceId: string, ownerId?: string): Promise<Project | undefined> => {
  if (!ownerId) {
    return undefined;
  }
  const workspace = await getProjectById(workspaceId);
  return workspace?.ownerId === ownerId ? workspace : undefined;
};

export const removeWorkspace = async (workspaceId: string, ownerId?: string): Promise<void> => {
  const workspace = await findWorkspace(workspaceId, ownerId);
  if (!workspace) return;
  await deleteProjectById(workspaceId);
};

export const removeWorkspaceFiles = async (workspaceId: string, filePaths: string[], ownerId?: string): Promise<Project | undefined> => {
  const workspace = await findWorkspace(workspaceId, ownerId);
  if (!workspace) return undefined;

  const updatedFiles = workspace.files?.filter((file) => !filePaths.includes(file.path)) || [];
  const updatedSelectedPaths = workspace.selectedPaths?.filter((path) => !filePaths.includes(path));

  const updatedWorkspace: Project = {
    ...workspace,
    files: updatedFiles,
    selectedPaths: updatedSelectedPaths,
    updatedAt: new Date().toISOString()
  };

  return await updateProject(updatedWorkspace);
};
