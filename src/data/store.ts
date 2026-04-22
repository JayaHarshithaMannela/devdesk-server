import fs from 'fs/promises';
import path from 'path';
import { DynamoDBClient, CreateTableCommand, ListTablesCommand } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, ScanCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { Project } from '../types/project';
import { Snapshot } from '../types/snapshot';
import { User } from '../types/user';

const region = process.env.AWS_REGION || 'us-east-1';
const endpoint = process.env.DYNAMODB_ENDPOINT;
const projectsTable = process.env.PROJECTS_TABLE || 'DevDeskProjects';
const snapshotsTable = process.env.SNAPSHOTS_TABLE || 'DevDeskSnapshots';
const usersTable = process.env.USERS_TABLE || 'DevDeskUsers';
const aiConversationsTable = process.env.AI_CONVERSATIONS_TABLE || 'DevDeskAiConversations';
const workspaceFilesTable = process.env.WORKSPACE_FILES_TABLE || 'DevDeskWorkspaceFiles';

const useLocalFallback =
  process.env.USE_LOCAL_STORE === 'true' ||
  (!process.env.AWS_ACCESS_KEY_ID && !process.env.AWS_SECRET_ACCESS_KEY && !endpoint);
const ddbClient = useLocalFallback ? null : new DynamoDBClient({ region, endpoint });
const dynamoDb = useLocalFallback ? null : DynamoDBDocumentClient.from(ddbClient!);

const localStorePath = path.resolve(process.cwd(), '.devdesk-store.json');

type LocalStoreData = {
  projects: Project[];
  snapshots: Snapshot[];
  users: User[];
  aiConversations: AiConversation[];
};

export type AiConversationMessage = {
  id: string;
  role: 'user' | 'ai';
  content: string;
  mode: 'summary' | 'tasks' | 'ask' | 'explain';
  createdAt: number;
};

export type AiConversation = {
  projectId: string;
  ownerId: string;
  messages: AiConversationMessage[];
  updatedAt: string;
};

type WorkspaceFileItem = {
  workspaceId: string;
  path: string;
  content: string;
  ownerId?: string;
  updatedAt: string;
};

const defaultLocalStore: LocalStoreData = {
  projects: [],
  snapshots: [],
  users: [],
  aiConversations: []
};

const readLocalStore = async (): Promise<LocalStoreData> => {
  try {
    const file = await fs.readFile(localStorePath, 'utf8');
    const parsed = JSON.parse(file) as Partial<LocalStoreData> | null;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid local store');
    }
    return {
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      users: Array.isArray(parsed.users) ? parsed.users : [],
      aiConversations: Array.isArray(parsed.aiConversations) ? parsed.aiConversations : []
    };
  } catch {
    await fs.writeFile(localStorePath, JSON.stringify(defaultLocalStore, null, 2));
    return { ...defaultLocalStore };
  }
};

const writeLocalStore = async (data: LocalStoreData) => {
  await fs.writeFile(localStorePath, JSON.stringify(data, null, 2));
};

const ensureTables = async () => {
  if (useLocalFallback) {
    await readLocalStore();
    return;
  }

  const existingTables = await ddbClient!.send(new ListTablesCommand({}));
  const tables = existingTables.TableNames || [];

  if (!tables.includes(projectsTable)) {
    await ddbClient!.send(
      new CreateTableCommand({
        TableName: projectsTable,
        AttributeDefinitions: [{ AttributeName: 'id', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'id', KeyType: 'HASH' }],
        BillingMode: 'PAY_PER_REQUEST'
      })
    );
  }

  if (!tables.includes(snapshotsTable)) {
    await ddbClient!.send(
      new CreateTableCommand({
        TableName: snapshotsTable,
        AttributeDefinitions: [
          { AttributeName: 'projectId', AttributeType: 'S' },
          { AttributeName: 'createdAt', AttributeType: 'S' }
        ],
        KeySchema: [
          { AttributeName: 'projectId', KeyType: 'HASH' },
          { AttributeName: 'createdAt', KeyType: 'RANGE' }
        ],
        BillingMode: 'PAY_PER_REQUEST'
      })
    );
  }

  if (!tables.includes(usersTable)) {
    await ddbClient!.send(
      new CreateTableCommand({
        TableName: usersTable,
        AttributeDefinitions: [{ AttributeName: 'email', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'email', KeyType: 'HASH' }],
        BillingMode: 'PAY_PER_REQUEST'
      })
    );
  }

  if (!tables.includes(aiConversationsTable)) {
    await ddbClient!.send(
      new CreateTableCommand({
        TableName: aiConversationsTable,
        AttributeDefinitions: [{ AttributeName: 'projectId', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'projectId', KeyType: 'HASH' }],
        BillingMode: 'PAY_PER_REQUEST'
      })
    );
  }

  if (!tables.includes(workspaceFilesTable)) {
    await ddbClient!.send(
      new CreateTableCommand({
        TableName: workspaceFilesTable,
        AttributeDefinitions: [
          { AttributeName: 'workspaceId', AttributeType: 'S' },
          { AttributeName: 'path', AttributeType: 'S' }
        ],
        KeySchema: [
          { AttributeName: 'workspaceId', KeyType: 'HASH' },
          { AttributeName: 'path', KeyType: 'RANGE' }
        ],
        BillingMode: 'PAY_PER_REQUEST'
      })
    );
  }
};

const getWorkspaceStorageId = (project: Project): string => project.workspaceId || project.id;

const deleteWorkspaceFilesByWorkspaceId = async (workspaceId: string): Promise<void> => {
  if (useLocalFallback) {
    return;
  }

  const existing = await dynamoDb!.send(
    new QueryCommand({
      TableName: workspaceFilesTable,
      KeyConditionExpression: 'workspaceId = :workspaceId',
      ExpressionAttributeValues: {
        ':workspaceId': workspaceId
      },
      ProjectionExpression: '#path',
      ExpressionAttributeNames: {
        '#path': 'path'
      }
    })
  );

  for (const item of existing.Items || []) {
    await dynamoDb!.send(
      new DeleteCommand({
        TableName: workspaceFilesTable,
        Key: { workspaceId, path: item.path }
      })
    );
  }
};

const saveWorkspaceFiles = async (project: Project): Promise<void> => {
  if (useLocalFallback) {
    return;
  }

  const workspaceId = getWorkspaceStorageId(project);
  await deleteWorkspaceFilesByWorkspaceId(workspaceId);

  for (const file of project.files || []) {
    const item: WorkspaceFileItem = {
      workspaceId,
      path: file.path,
      content: file.content,
      ownerId: project.ownerId,
      updatedAt: new Date().toISOString()
    };
    await dynamoDb!.send(new PutCommand({ TableName: workspaceFilesTable, Item: item }));
  }
};

const getWorkspaceFiles = async (workspaceId: string): Promise<Array<{ path: string; content: string }>> => {
  if (useLocalFallback) {
    return [];
  }

  const result = await dynamoDb!.send(
    new QueryCommand({
      TableName: workspaceFilesTable,
      KeyConditionExpression: 'workspaceId = :workspaceId',
      ExpressionAttributeValues: {
        ':workspaceId': workspaceId
      }
    })
  );

  return (result.Items || [])
    .map((item) => ({ path: item.path as string, content: (item.content || '') as string }))
    .sort((a, b) => a.path.localeCompare(b.path));
};

const hydrateProjectFiles = async (project: Project | undefined): Promise<Project | undefined> => {
  if (!project || useLocalFallback) {
    return project;
  }

  const files = await getWorkspaceFiles(getWorkspaceStorageId(project));
  if (!files.length) {
    return project;
  }

  return {
    ...project,
    files
  };
};

let databaseInitialized = false;

const initDatabase = async () => {
  if (!databaseInitialized) {
    await ensureTables();
    databaseInitialized = true;
  }
};

export const getAllProjects = async (): Promise<Project[]> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.projects;
  }

  const result = await dynamoDb!.send(new ScanCommand({ TableName: projectsTable }));
  return (result.Items || []) as Project[];
};

export const createProject = async (project: Project): Promise<Project> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    data.projects.push(project);
    await writeLocalStore(data);
    return project;
  }

  await dynamoDb!.send(new PutCommand({ TableName: projectsTable, Item: project }));
  await saveWorkspaceFiles(project);
  return project;
};

export const getProjectById = async (projectId: string): Promise<Project | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.projects.find((project) => project.id === projectId);
  }

  const result = await dynamoDb!.send(new GetCommand({ TableName: projectsTable, Key: { id: projectId } }));
  return await hydrateProjectFiles(result.Item as Project | undefined);
};

export const getProjectByWorkspaceId = async (workspaceId: string): Promise<Project | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.projects.find((project) => project.workspaceId === workspaceId);
  }

  const result = await dynamoDb!.send(
    new ScanCommand({
      TableName: projectsTable,
      FilterExpression: 'workspaceId = :workspaceId',
      ExpressionAttributeValues: {
        ':workspaceId': workspaceId
      }
    })
  );
  return await hydrateProjectFiles((result.Items || [])[0] as Project | undefined);
};

export const getProjectByWorkspaceIdAndOwner = async (workspaceId: string, ownerId?: string): Promise<Project | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.projects.find((project) => project.workspaceId === workspaceId && project.ownerId === ownerId);
  }

  const filterExpression = ownerId
    ? 'workspaceId = :workspaceId AND ownerId = :ownerId'
    : 'workspaceId = :workspaceId';
  const expressionAttributeValues: any = { ':workspaceId': workspaceId };
  if (ownerId) {
    expressionAttributeValues[':ownerId'] = ownerId;
  }

  const result = await dynamoDb!.send(
    new ScanCommand({
      TableName: projectsTable,
      FilterExpression: filterExpression,
      ExpressionAttributeValues: expressionAttributeValues
    })
  );
  return await hydrateProjectFiles((result.Items || [])[0] as Project | undefined);
};

export const getProjectByName = async (name: string): Promise<Project | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.projects.find((project) => project.name === name);
  }

  const result = await dynamoDb!.send(
    new ScanCommand({
      TableName: projectsTable,
      FilterExpression: '#name = :name',
      ExpressionAttributeNames: {
        '#name': 'name'
      },
      ExpressionAttributeValues: {
        ':name': name
      }
    })
  );
  return await hydrateProjectFiles((result.Items || [])[0] as Project | undefined);
};

export const getProjectByNameAndOwner = async (name: string, ownerId?: string): Promise<Project | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.projects.find((project) => project.name === name && project.ownerId === ownerId);
  }

  const filterExpression = ownerId ? '#name = :name AND ownerId = :ownerId' : '#name = :name';
  const expressionAttributeValues: any = { ':name': name };
  if (ownerId) {
    expressionAttributeValues[':ownerId'] = ownerId;
  }

  const result = await dynamoDb!.send(
    new ScanCommand({
      TableName: projectsTable,
      FilterExpression: filterExpression,
      ExpressionAttributeNames: {
        '#name': 'name'
      },
      ExpressionAttributeValues: expressionAttributeValues
    })
  );
  return await hydrateProjectFiles((result.Items || [])[0] as Project | undefined);
};

export const deleteProjectById = async (projectId: string): Promise<void> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    data.projects = data.projects.filter((project) => project.id !== projectId);
    await writeLocalStore(data);
    return;
  }

  await dynamoDb!.send(
    new DeleteCommand({
      TableName: projectsTable,
      Key: { id: projectId }
    })
  );
  await deleteWorkspaceFilesByWorkspaceId(projectId);
};

export const updateProject = async (project: Project): Promise<Project> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    data.projects = data.projects.map((existing) => (existing.id === project.id ? project : existing));
    await writeLocalStore(data);
    return project;
  }

  await dynamoDb!.send(new PutCommand({ TableName: projectsTable, Item: project }));
  await saveWorkspaceFiles(project);
  return project;
};

export const saveSnapshot = async (snapshot: Snapshot): Promise<Snapshot> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    data.snapshots.push(snapshot);
    await writeLocalStore(data);
    return snapshot;
  }

  await dynamoDb!.send(new PutCommand({ TableName: snapshotsTable, Item: snapshot }));
  return snapshot;
};

export const getSnapshotsForProject = async (projectId: string): Promise<Snapshot[]> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.snapshots
      .filter((snapshot) => snapshot.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  const result = await dynamoDb!.send(
    new QueryCommand({
      TableName: snapshotsTable,
      KeyConditionExpression: 'projectId = :projectId',
      ExpressionAttributeValues: {
        ':projectId': projectId
      },
      ScanIndexForward: false
    })
  );
  return (result.Items || []) as Snapshot[];
};

export const getLatestSnapshot = async (projectId: string): Promise<Snapshot | undefined> => {
  const snapshots = await getSnapshotsForProject(projectId);
  return snapshots[0];
};

export const createUser = async (user: User): Promise<User> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    if (data.users.some((existing) => existing.email === user.email)) {
      const error = new Error('Email already in use');
      // mimic DynamoDB conditional failure code for compatibility
      ;(error as any).code = 'ConditionalCheckFailedException';
      throw error;
    }
    data.users.push(user);
    await writeLocalStore(data);
    return user;
  }

  await dynamoDb!.send(
    new PutCommand({
      TableName: usersTable,
      Item: user,
      ConditionExpression: 'attribute_not_exists(email)'
    })
  );
  return user;
};

export const getUserByEmail = async (email: string): Promise<User | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.users.find((user) => user.email === email);
  }

  const result = await dynamoDb!.send(new GetCommand({ TableName: usersTable, Key: { email } }));
  return result.Item as User | undefined;
};

export const getAiConversation = async (projectId: string): Promise<AiConversation | undefined> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    return data.aiConversations.find((conversation) => conversation.projectId === projectId);
  }

  const result = await dynamoDb!.send(new GetCommand({ TableName: aiConversationsTable, Key: { projectId } }));
  return result.Item as AiConversation | undefined;
};

export const saveAiConversation = async (conversation: AiConversation): Promise<AiConversation> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    const nextConversations = data.aiConversations.filter((item) => item.projectId !== conversation.projectId);
    nextConversations.push(conversation);
    data.aiConversations = nextConversations;
    await writeLocalStore(data);
    return conversation;
  }

  await dynamoDb!.send(new PutCommand({ TableName: aiConversationsTable, Item: conversation }));
  return conversation;
};

export const appendAiConversationMessages = async (
  projectId: string,
  ownerId: string,
  messages: AiConversationMessage[]
): Promise<AiConversation> => {
  const existing = await getAiConversation(projectId);
  const mergedMessages = [...(existing?.messages || []), ...messages].slice(-200);
  const conversation: AiConversation = {
    projectId,
    ownerId,
    messages: mergedMessages,
    updatedAt: new Date().toISOString()
  };
  return saveAiConversation(conversation);
};

export const clearAiConversation = async (projectId: string): Promise<void> => {
  await initDatabase();
  if (useLocalFallback) {
    const data = await readLocalStore();
    data.aiConversations = data.aiConversations.filter((conversation) => conversation.projectId !== projectId);
    await writeLocalStore(data);
    return;
  }

  await dynamoDb!.send(new DeleteCommand({ TableName: aiConversationsTable, Key: { projectId } }));
};
