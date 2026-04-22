import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const region = process.env.AWS_REGION || 'us-east-1';
const endpoint = process.env.DYNAMODB_ENDPOINT;
const client = new DynamoDBClient({ region, endpoint });
const dynamo = DynamoDBDocumentClient.from(client);

export default dynamo;
