import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { listWorkspaces, addImportedWorkspace, findWorkspace, removeWorkspace, removeWorkspaceFiles } from '../services/workspaceService';
import { jsonResponse } from '../libs/response';
import { getOwnerIdFromEvent } from '../libs/auth';

const getPathSegments = (path: string) => path.split('/').filter(Boolean);

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const method = event.httpMethod?.toUpperCase() || 'GET';
  const path = event.path || '/workspaces';
  const segments = getPathSegments(path);

  if (segments[0] !== 'workspaces') {
    return jsonResponse({ message: 'Not found' }, 404);
  }

  const ownerId = getOwnerIdFromEvent(event);
  if (!ownerId) {
    return jsonResponse({ message: 'Authentication required' }, 401);
  }

  if (segments.length === 1) {
    if (method === 'GET') {
      return jsonResponse({ workspaces: await listWorkspaces(ownerId) });
    }
    return jsonResponse({ message: 'Method not allowed' }, 405);
  }

  if (segments.length === 2 && segments[1] === 'import' && method === 'POST') {
    const body = event.body ? JSON.parse(event.body) : {};
    const workspaceName = body.workspaceName || body.metadata?.projectName || body.metadata?.workspaceName;
    if (!body.metadata || !workspaceName) {
      return jsonResponse({ message: 'workspace metadata is required' }, 400);
    }

    const workspace = await addImportedWorkspace({
      ownerId,
      workspaceId: body.workspaceId || body.metadata.workspaceId,
      name: workspaceName,
      description: body.metadata.description || '',
      repoUrl: body.metadata.repoUrl,
      packageManager: body.metadata.packageManager,
      metadata: body.metadata,
      selectedPaths: body.selectedPaths,
      files: body.files
    });

    return jsonResponse({ success: true, workspace }, 201);
  }

  if (segments.length === 2 && method === 'GET') {
    const workspaceId = segments[1];
    const workspace = await findWorkspace(workspaceId, ownerId);
    if (!workspace) {
      return jsonResponse({ message: 'Workspace not found' }, 404);
    }
    return jsonResponse({ workspace });
  }

  if (segments.length === 3 && segments[2] === 'files' && method === 'PATCH') {
    const workspaceId = segments[1];
    const body = event.body ? JSON.parse(event.body) : {};
    if (!Array.isArray(body.removeFiles)) {
      return jsonResponse({ message: 'removeFiles array is required' }, 400);
    }
    const workspace = await removeWorkspaceFiles(workspaceId, body.removeFiles, ownerId);
    if (!workspace) {
      return jsonResponse({ message: 'Workspace not found' }, 404);
    }
    return jsonResponse({ success: true, workspace });
  }

  if (segments.length === 2 && method === 'DELETE') {
    const workspaceId = segments[1];
    await removeWorkspace(workspaceId, ownerId);
    return jsonResponse({ success: true });
  }

  return jsonResponse({ message: 'Not found' }, 404);
};
