import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { listProjects, addProject, findProject } from '../services/projectService';
import { jsonResponse } from '../libs/response';
import { getOwnerIdFromEvent } from '../libs/auth';

const getPathSegments = (path: string) => path.split('/').filter(Boolean);

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const method = event.httpMethod?.toUpperCase() || 'GET';
  const path = event.path || '/projects';
  const segments = getPathSegments(path);

  if (segments[0] !== 'projects') {
    return jsonResponse({ message: 'Not found' }, 404);
  }

  const ownerId = getOwnerIdFromEvent(event);
  if (!ownerId) {
    return jsonResponse({ message: 'Authentication required' }, 401);
  }

  if (segments.length === 1) {
    if (method === 'GET') {
      return jsonResponse({ projects: await listProjects(ownerId) });
    }

    if (method === 'POST') {
      const body = event.body ? JSON.parse(event.body) : {};
      if (!body.name) {
        return jsonResponse({ message: 'Project name is required' }, 400);
      }
      const project = await addProject({ ownerId, name: body.name, description: body.description });
      return jsonResponse({ project }, 201);
    }
  }

  if (segments.length === 2) {
    const projectId = segments[1];
    if (method === 'GET') {
      const project = await findProject(projectId, ownerId);
      if (!project) {
        return jsonResponse({ message: 'Project not found' }, 404);
      }
      return jsonResponse({ project });
    }
  }

  return jsonResponse({ message: 'Method not allowed' }, 405);
};
