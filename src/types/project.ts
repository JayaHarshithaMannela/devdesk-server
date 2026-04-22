export interface Project {
  id: string;
  ownerId?: string;
  workspaceId?: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  repoUrl?: string;
  packageManager?: string;
  metadata?: Record<string, string>;
  selectedPaths?: string[];
  files?: Array<{ path: string; content: string }>;
}

export interface ProjectInput {
  ownerId?: string;
  workspaceId?: string;
  name: string;
  description?: string;
  repoUrl?: string;
  packageManager?: string;
  metadata?: Record<string, string>;
  selectedPaths?: string[];
  files?: Array<{ path: string; content: string }>;
}
