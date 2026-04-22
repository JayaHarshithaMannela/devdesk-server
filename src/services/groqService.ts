import { Project } from '../types/project';
import { Snapshot } from '../types/snapshot';

export type ProjectAiMode = 'summary' | 'tasks' | 'ask' | 'explain';

export type ProjectWorkspaceContent = {
  tasks?: Array<{ id: string; text: string; updatedAt: string; pinned: boolean }>;
  notes?: Array<{ id: string; text: string; updatedAt: string; pinned: boolean }>;
  links?: Array<{ id: string; text: string; updatedAt: string; pinned: boolean }>;
  snippets?: Array<{ id: string; text: string; updatedAt: string; pinned: boolean }>;
};

export type ProjectAiRequest = {
  mode: ProjectAiMode;
  question?: string;
  project: Project;
  snapshot?: Snapshot | null;
  workspaceContent?: ProjectWorkspaceContent;
  previousMessages?: Array<{ role: 'user' | 'ai'; content: string }>;
};

export type ProjectAiResponse = {
  response: string;
};

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

const truncate = (value: string, maxLength: number) => {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 3)}...`;
};

const sanitizeFiles = (files?: Array<{ path: string; content?: string }>) => {
  return (files || []).slice(0, 30).map((file) => ({
    path: file.path,
    content: truncate(file.content || '', 12000)
  }));
};

const normalizeText = (text: string) => {
  return text
    .replace(/^```(?:json|markdown|md)?\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
};

const parseAiResponse = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const normalized = normalizeText(trimmed);
  return normalized || trimmed;
};

const parseGroqErrorMessage = (errorText: string): string => {
  const text = errorText.trim();
  if (!text) {
    return 'Unknown provider error';
  }

  try {
    const parsed = JSON.parse(text) as {
      error?: {
        message?: string;
      };
      message?: string;
    };
    return parsed.error?.message || parsed.message || truncate(text, 500);
  } catch {
    return truncate(text, 500);
  }
};

const summarizeWorkspace = (workspaceContent?: ProjectWorkspaceContent) => {
  const content = workspaceContent || {};
  return {
    tasks: (content.tasks || []).map((item) => ({ id: item.id, text: truncate(item.text, 400), pinned: item.pinned })),
    notes: (content.notes || []).map((item) => ({ id: item.id, text: truncate(item.text, 400), pinned: item.pinned })),
    links: (content.links || []).map((item) => ({ id: item.id, text: truncate(item.text, 400), pinned: item.pinned })),
    snippets: (content.snippets || []).map((item) => ({ id: item.id, text: truncate(item.text, 1200), pinned: item.pinned }))
  };
};

/* 🔥 GLOBAL SYSTEM PROMPT (UPGRADED) */
const baseSystemPrompt = [
  'You are DevDesk AI, a senior software engineer assistant.',
  'Always give concise, structured, execution-focused responses.',
  'Use headings and bullet points only. No long paragraphs.',
  'STRICT: No generic advice.',
  'STRICT: No vague words like review, explore, analyze, research.',
  'Use ONLY given context (tasks, notes, snippets, files).',
  'Treat notes/snippets as already decided.',
  'Do NOT repeat existing tasks.',
  'If data missing → say "No confirmed data available".',
  'Return plain text only.'
].join(' ');

const modeInstruction = (mode: ProjectAiMode) => {

  /* ===================== ASK MODE FIX ===================== */
  if (mode === 'ask') {
    return [
      'Mode: ask (context-aware answer).',

      'Output format exactly:',
      '💡 Answer:',
      '- Direct, clear answer (no fluff)',

      '📌 Context Insight:',
      '- Only relevant extracted info from context',
      '- If none: No confirmed data available',

      '🚀 Suggested Actions:',
      '- Concrete next steps (not generic)',

      'Rules:',
      '- Infer intent intelligently',
      '- Do NOT give generic explanations',
      '- Do NOT repeat tasks blindly',
      '- Focus on solving the user question',
      '- Keep answers precise and useful'
    ].join('\n');
  }

  /* ===================== TASK MODE (ALREADY FIXED) ===================== */
 if (mode === 'tasks') {
  return [
    'Mode: tasks (STRICT EXECUTION MODE).',

    '📋 Progress Overview:',
    '✅ Likely Completed:',
    '- only strongly implied items',
    '- else: No confirmed completed tasks',

    '📌 Current Tasks:',
    '- List existing tasks from workspace clearly',
    '- If no tasks exist → say "No tasks provided"',
    '- Do NOT invent tasks',
    '- Do NOT repeat tasks unnecessarily',

    '🚀 Next Steps:',
    '1. ONLY implementation steps',
    '2. step-by-step technical execution',
    '3. include code-level or file-level hints',
    '4. MUST build on current tasks',
    '5. If no tasks → guide user to create tasks first',
    '6. NO generic ML steps',
    '7. NO planning/research steps',

    '⚠️ Gaps Identified:',
    '- ONLY real missing pieces (based on context)',

    '💡 Suggestions:',
    '- advanced improvements only (optional)',

    'STRICT RULES:',
    '- NO generic steps',
    '- NO "review/explore"',
    '- NO hallucinated tasks',
    '- ALWAYS use workspace context',
    '- behave like senior engineer'
  ].join('\n');
}

  /* ===================== SUMMARY MODE FIX ===================== */
  if (mode === 'summary') {
    return [
      'Mode: summary (precise project snapshot).',

      '📌 Project Goal:',
      '- One clear line (no guessing)',

      '📊 Current Progress:',
      '- Based ONLY on tasks/notes/snippets',
      '- No assumptions',

      '⚠️ Missing Components:',
      '- Only actual missing parts',
      '- No generic statements',

      '🚀 Next Direction:',
      '- Clear actionable direction (not vague)',

      'Rules:',
      '- Be concise',
      '- Do NOT repeat same idea in multiple sections',
      '- Do NOT say "no data" if context exists',
      '- No generic summaries'
    ].join('\n');
  }

  /* ===================== EXPLAIN MODE FIX ===================== */
  return [
    'Mode: explain (teaching + practical).',

    '🧠 Code Explanation:',
    '- What the code does clearly',

    '⚙️ How it Works:',
    '- Step-by-step logic',

    '⚠️ Issues / Risks:',
    '- Real potential problems (not generic)',

    '💡 Improvements:',
    '- Practical fixes or enhancements',

    'Rules:',
    '- Explain like teaching a junior dev',
    '- Avoid unnecessary theory',
    '- Focus on real understanding'
  ].join('\n');
};

const buildPrompt = (
  mode: ProjectAiMode,
  question: string,
  workspaceContent?: ProjectWorkspaceContent,
  project?: Project,
  snapshot?: Snapshot | null
) => {
  const projectContext = project
    ? {
        id: project.id,
        name: project.name,
        description: project.description || '',
        files: sanitizeFiles(project.files)
      }
    : {};

  const snapshotContext = snapshot
    ? {
        summary: snapshot.summary,
        details: snapshot.details || ''
      }
    : null;

  return [
    'User Question:',
    question || '(none)',
    '',
    '--- CONTEXT ---',
    JSON.stringify(
      {
        mode,
        project: projectContext,
        snapshot: snapshotContext,
        workspace: summarizeWorkspace(workspaceContent)
      },
      null,
      2
    ),
    '--- END ---'
  ].join('\n');
};

const getModelTuning = (mode: ProjectAiMode) => {
  if (mode === 'tasks') return { temperature: 0.2, maxTokens: 1100 };
  if (mode === 'summary') return { temperature: 0.3, maxTokens: 900 };
  if (mode === 'explain') return { temperature: 0.4, maxTokens: 1200 };
  return { temperature: 0.5, maxTokens: 1000 };
};

export const generateGroqProjectAiResponse = async (request: ProjectAiRequest): Promise<ProjectAiResponse> => {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error('Missing GROQ_API_KEY');

  const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  const tuning = getModelTuning(request.mode);

  const systemPrompt = [
    baseSystemPrompt,
    modeInstruction(request.mode)
  ].join('\n\n');

  const userPrompt = buildPrompt(
    request.mode,
    request.question || '',
    request.workspaceContent,
    request.project,
    request.snapshot
  );

  const previousHistory = (request.previousMessages || []).map((msg) => ({
    role: msg.role === 'ai' ? 'assistant' : 'user',
    content: msg.content
  }));

  const messages = [
    { role: 'system', content: systemPrompt },
    ...previousHistory,
    { role: 'user', content: userPrompt }
  ];

  const response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      temperature: tuning.temperature,
      max_tokens: tuning.maxTokens,
      messages
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    const providerMessage = parseGroqErrorMessage(errorText);
    throw new Error(`Groq request failed (${response.status}): ${providerMessage}`);
  }

type GroqResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
};

let data: GroqResponse;
try {
  data = (await response.json()) as GroqResponse;
} catch {
  throw new Error('Groq returned a non-JSON response.');
}

if (data.error?.message) {
  throw new Error(`Groq error: ${data.error.message}`);
}

const content = data.choices?.[0]?.message?.content || '';
  const parsed = parseAiResponse(content);

  return { response: parsed || 'No response generated' };
};