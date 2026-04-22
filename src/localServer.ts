import dotenv from 'dotenv';
import express from 'express';
import { handler as workspaceHandler } from './functions/workspaceCrud';
import { handler as workspaceImportHandler } from './functions/workspaceImport';
import { handler as snapshotHandler } from './functions/snapshot';
import { handler as briefingHandler } from './functions/briefing';
import { handler as aiHandler } from './functions/ai';
import { APIGatewayProxyEvent, Context } from 'aws-lambda';

dotenv.config();

const app = express();
const handlerTimeoutMs = Number(process.env.API_HANDLER_TIMEOUT_MS || 45000);

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});
app.use(express.json({ limit: '1mb' }));

app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ message: 'Invalid JSON body' });
    return;
  }
  next(err);
});

const makeEvent = (req: express.Request): APIGatewayProxyEvent => {
  const path = req.path;
  const queryStringParameters = Object.keys(req.query).length > 0 ? req.query as { [key: string]: string } : null;

  return {
    body: req.body ? JSON.stringify(req.body) : null,
    headers: req.headers as { [name: string]: string },
    multiValueHeaders: {} as any,
    httpMethod: req.method,
    isBase64Encoded: false,
    path,
    pathParameters: null,
    queryStringParameters,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: {} as any,
    resource: '',
  };
};

const executeHandler = async (handler: any, event: APIGatewayProxyEvent, req: express.Request, res: express.Response) => {
  const startedAt = Date.now();

  try {
    const handlerPromise = handler(event, {} as Context, () => undefined);
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`Handler timeout after ${handlerTimeoutMs}ms`)), handlerTimeoutMs);
    });

    const response = await Promise.race([handlerPromise, timeoutPromise]) as {
      statusCode: number;
      body: string;
    };

    let body: unknown = {};
    try {
      body = response?.body ? JSON.parse(response.body) : {};
    } catch {
      body = { message: response?.body || 'Non-JSON response body' };
    }

    const durationMs = Date.now() - startedAt;
    console.info(`${req.method} ${req.path} -> ${response.statusCode} (${durationMs}ms)`);
    res.status(response.statusCode).json(body);
  } catch (error: any) {
    const durationMs = Date.now() - startedAt;
    console.error(`${req.method} ${req.path} -> 500 (${durationMs}ms): ${error?.message || 'Unhandled handler error'}`);
    res.status(500).json({ message: error?.message || 'Internal server error' });
  }
};

app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/projects', async (req, res) => {
  await executeHandler(workspaceHandler, makeEvent(req), req, res);
});

app.post('/projects', async (req, res) => {
  await executeHandler(workspaceHandler, makeEvent(req), req, res);
});

app.get('/snapshots', async (req, res) => {
  await executeHandler(snapshotHandler, makeEvent(req), req, res);
});

app.post('/snapshots', async (req, res) => {
  await executeHandler(snapshotHandler, makeEvent(req), req, res);
});

app.post('/briefing', async (req, res) => {
  await executeHandler(briefingHandler, makeEvent(req), req, res);
});

app.post('/ai', async (req, res) => {
  await executeHandler(aiHandler, makeEvent(req), req, res);
});

app.get('/ai', async (req, res) => {
  await executeHandler(aiHandler, makeEvent(req), req, res);
});

app.delete('/ai', async (req, res) => {
  await executeHandler(aiHandler, makeEvent(req), req, res);
});


app.get('/workspaces', async (req, res) => {
  await executeHandler(workspaceImportHandler, makeEvent(req), req, res);
});

app.post('/workspaces/import', async (req, res) => {
  await executeHandler(workspaceImportHandler, makeEvent(req), req, res);
});

app.get('/workspaces/:id', async (req, res) => {
  await executeHandler(workspaceImportHandler, makeEvent(req), req, res);
});

app.patch('/workspaces/:id/files', async (req, res) => {
  await executeHandler(workspaceImportHandler, makeEvent(req), req, res);
});

app.delete('/workspaces/:id', async (req, res) => {
  await executeHandler(workspaceImportHandler, makeEvent(req), req, res);
});

const port = Number(process.env.PORT || 3001);
const usingLocalStore = process.env.USE_LOCAL_STORE === 'true' || !!process.env.DYNAMODB_ENDPOINT || (!process.env.AWS_ACCESS_KEY_ID && !process.env.AWS_SECRET_ACCESS_KEY);
if (process.env.USE_LOCAL_STORE !== 'true' && !process.env.DYNAMODB_ENDPOINT && !process.env.AWS_ACCESS_KEY_ID && !process.env.AWS_SECRET_ACCESS_KEY) {
  console.warn('Warning: AWS credentials are not configured. Falling back to local JSON store. Set USE_LOCAL_STORE=true to make this explicit.');
}
console.log(`DynamoDB endpoint: ${process.env.DYNAMODB_ENDPOINT || 'none'}, region: ${process.env.AWS_REGION || 'us-east-1'}`);
const server = app.listen(port, () => {
  console.log(`DevDesk local API server running on http://localhost:${port}`);
});

server.on('error', (error: any) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Either stop the other process or set PORT to another free port.`);
    process.exit(1);
  }
  throw error;
});
