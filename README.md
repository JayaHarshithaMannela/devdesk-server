# DevDesk Server

This folder contains the AWS Serverless backend for DevDesk.

## What is included

- AWS SAM template for Lambda + API Gateway + DynamoDB
- Three Lambda functions:
  - `workspaceCrud` for project and pane CRUD
  - `snapshot` for session snapshot save/retrieve
  - `briefing` for AI "welcome back" briefing generation
- DynamoDB tables for projects and snapshots

## Local development

1. Install dependencies:
   ```bash
   cd devdesk-server
   npm install
   ```

2. Build TypeScript:
   ```bash
   npm run build
   ```

3. Start the local API:
   ```bash
   npm run start
   ```

## Notes

The current backend is scaffolded for AWS SAM. The AI functions are integrated with Groq behind Secrets Manager and environment variables.
