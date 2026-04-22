import { APIGatewayProxyEvent } from 'aws-lambda';

export const getAuthTokenFromEvent = (event: APIGatewayProxyEvent): string | undefined => {
  const raw = event.headers?.Authorization || event.headers?.authorization;
  if (!raw) {
    return undefined;
  }
  return raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw.trim();
};

export const getOwnerIdFromEvent = (event: APIGatewayProxyEvent): string | undefined => {
  // Production (AWS API Gateway Cognito Authorizer)
  if (event.requestContext?.authorizer?.claims?.sub) {
    return event.requestContext.authorizer.claims.sub as string;
  }

  // Local development fallback (decode JWT without signature verification, since localServer doesn't run the authorizer)
  const token = getAuthTokenFromEvent(event);
  if (!token) {
    return undefined;
  }

  try {
    const parts = token.split('.');
    if (parts.length !== 3) return undefined;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
    return typeof payload.sub === 'string' ? payload.sub : (typeof payload.userId === 'string' ? payload.userId : undefined);
  } catch {
    return undefined;
  }
};
