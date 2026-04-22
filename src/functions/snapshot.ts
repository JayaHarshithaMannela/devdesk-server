import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { createSnapshot, getSnapshotForProject } from '../services/snapshotService';
import { jsonResponse } from '../libs/response';

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  if (event.httpMethod === 'POST') {
    const body = event.body ? JSON.parse(event.body) : {};
    if (!body.projectId || !body.summary) {
      return jsonResponse({ message: 'projectId and summary are required' }, 400);
    }
    const snapshot = await createSnapshot({
      id: `snap-${Date.now()}`,
      projectId: body.projectId,
      summary: body.summary,
      details: body.details || '',
      createdAt: new Date().toISOString()
    });
    return jsonResponse({ snapshot }, 201);
  }

  if (event.httpMethod === 'GET') {
    const projectId = event.queryStringParameters?.projectId;
    if (!projectId) {
      return jsonResponse({ message: 'projectId query parameter is required' }, 400);
    }
    const snapshot = getSnapshotForProject(projectId);
    return jsonResponse({ snapshot: snapshot || null });
  }

  return jsonResponse({ message: 'Method not allowed' }, 405);
};
