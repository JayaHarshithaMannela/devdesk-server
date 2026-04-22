import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { getSnapshotForProject } from '../services/snapshotService';
import { getProjectById } from '../data/store';
import { jsonResponse } from '../libs/response';
import { getOwnerIdFromEvent } from '../libs/auth';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const body = event.body ? JSON.parse(event.body) : {};
  const projectId = body.projectId;
  const ownerId = getOwnerIdFromEvent(event);

  if (!ownerId) {
    return jsonResponse({ message: 'Authentication required' }, 401);
  }

  if (!projectId) {
    return jsonResponse({ message: 'projectId is required' }, 400);
  }

  const project = await getProjectById(projectId);
  if (!project || project.ownerId !== ownerId) {
    return jsonResponse({ message: 'Project not found' }, 404);
  }

  const snapshot = await getSnapshotForProject(projectId);

  const briefing: string[] = [];
  briefing.push(`Project: ${project.name}`);
  if (project.description) {
    briefing.push(`Description: ${project.description}`);
  }

  if (project.metadata && Object.keys(project.metadata).length > 0) {
    briefing.push('Workspace metadata:');
    for (const [key, value] of Object.entries(project.metadata)) {
      briefing.push(`- ${key}: ${value}`);
    }
  }

  if (project.selectedPaths && project.selectedPaths.length > 0) {
    briefing.push(`Selected paths shared from the workspace: ${project.selectedPaths.join(', ')}`);
  }

  if (project.files && project.files.length > 0) {
    briefing.push(`Shared file summary: ${project.files.length} files uploaded.`);
    const fileNames = project.files.slice(0, 5).map((file) => file.path);
    briefing.push(`Example files: ${fileNames.join(', ')}${project.files.length > 5 ? ', ...' : ''}`);
  }

  if (snapshot) {
    briefing.push(`Last session summary: ${snapshot.summary}`);
    if (snapshot.details) {
      briefing.push(`Snapshot details: ${snapshot.details}`);
    }
    briefing.push('Next step: continue from the last saved session and resolve the blocked items.');
  } else {
    briefing.push('No snapshot found yet for this project.');
    briefing.push('Create a snapshot to capture what you are working on and what is blocked.');
    briefing.push('Then return for a contextual AI briefing based on your workspace state.');
  }

  return jsonResponse({ message: 'AI briefing generated', briefing, project });
};
