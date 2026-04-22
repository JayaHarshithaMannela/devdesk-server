import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  appendAiConversationMessages,
  clearAiConversation,
  getAiConversation,
  getProjectById
} from '../data/store';
import { getSnapshotForProject } from '../services/snapshotService';
import { getOwnerIdFromEvent } from '../libs/auth';
import { jsonResponse } from '../libs/response';
import { generateGroqProjectAiResponse, ProjectAiMode, ProjectWorkspaceContent } from '../services/groqService';

type AiGenerationSuccessResponse = {
  message: string;
  mode: ProjectAiMode;
  response: string;
  projectId: string;
  projectName: string;
};

type AiConversationSuccessResponse = {
  message: string;
  projectId: string;
  messages: Array<{
    id: string;
    role: 'user' | 'ai';
    content: string;
    mode: ProjectAiMode;
    createdAt: number;
  }>;
};

type AiErrorResponse = {
  message: string;
};

type AiRequestBody = {
  projectId?: string;
  mode?: ProjectAiMode;
  question?: string;
  workspaceContent?: ProjectWorkspaceContent;
};

const parseBody = (body: string | null): AiRequestBody => {
  if (!body) {
    return {};
  }

  try {
    return JSON.parse(body) as AiRequestBody;
  } catch {
    return {};
  }
};

const defaultPromptForMode = (mode: ProjectAiMode) => {
  if (mode === 'summary') return 'Summarize this project status.';
  if (mode === 'tasks') return 'Generate structured next tasks for this project.';
  if (mode === 'explain') return 'Explain this code/snippet context.';
  return 'Ask AI';
};

const isAiMode = (value: unknown): value is ProjectAiMode => {
  return value === 'summary' || value === 'tasks' || value === 'ask' || value === 'explain';
};

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return !!value && typeof value === 'object' && !Array.isArray(value);
};

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const startedAt = Date.now();
  const method = event.httpMethod?.toUpperCase() || 'POST';
  const ownerId = getOwnerIdFromEvent(event);
  if (!ownerId) {
    return jsonResponse({ message: 'Authentication required' }, 401);
  }

  const body = parseBody(event.body);
  const projectIdFromQuery = event.queryStringParameters?.projectId;
  const projectId = body.projectId || projectIdFromQuery;

  if (!projectId) {
    return jsonResponse({ message: 'projectId is required' }, 400);
  }

  if (body.question !== undefined && typeof body.question !== 'string') {
    return jsonResponse({ message: 'question must be a string' }, 400);
  }

  if (body.workspaceContent !== undefined && !isPlainObject(body.workspaceContent)) {
    return jsonResponse({ message: 'workspaceContent must be an object' }, 400);
  }

  const project = await getProjectById(projectId);
  if (!project || project.ownerId !== ownerId) {
    return jsonResponse({ message: 'Project not found' }, 404);
  }

  if (method === 'GET') {
    const conversation = await getAiConversation(projectId);
    const response: AiConversationSuccessResponse = {
      message: 'AI conversation loaded',
      projectId,
      messages: conversation?.messages || []
    };
    return jsonResponse(response);
  }

  if (method === 'DELETE') {
    await clearAiConversation(projectId);
    return jsonResponse({ message: 'AI conversation cleared', projectId });
  }

  const mode = isAiMode(body.mode) ? body.mode : 'ask';
  const question = body.question || '';
  const workspaceContent = body.workspaceContent || {};

  const snapshot = await getSnapshotForProject(projectId);
  const conversation = await getAiConversation(projectId);
  const previousMessages = (conversation?.messages || []).slice(-10).map((m) => ({
    role: m.role,
    content: m.content
  }));

  try {
    const result = await generateGroqProjectAiResponse({
      mode,
      question,
      project,
      snapshot,
      workspaceContent,
      previousMessages
    });

    const timestamp = Date.now();
    const normalizedUserMessage = question.trim() || defaultPromptForMode(mode);
    await appendAiConversationMessages(projectId, ownerId, [
      {
        id: `user-${timestamp}`,
        role: 'user',
        content: normalizedUserMessage,
        mode,
        createdAt: timestamp
      },
      {
        id: `ai-${timestamp}`,
        role: 'ai',
        content: result.response,
        mode,
        createdAt: Date.now()
      }
    ]);

    const durationMs = Date.now() - startedAt;
    console.info(`AI request succeeded for project ${projectId} in ${durationMs}ms (mode=${mode}).`);

    const response: AiGenerationSuccessResponse = {
      message: 'AI response generated',
      mode,
      response: result.response,
      projectId,
      projectName: project.name
    };

    return jsonResponse(response);
  } catch (error: any) {
    const durationMs = Date.now() - startedAt;
    console.error(`AI request failed for project ${projectId} in ${durationMs}ms (mode=${mode}): ${error?.message || 'Unknown error'}`);
    return jsonResponse({
      message: error?.message || 'Unable to generate AI response'
    }, 500);
  }
};