const base = process.env.BASE_URL || "https://se2xbnsix6.execute-api.ap-south-1.amazonaws.com/Prod";
const fetch = global.fetch;

const headers = (token) => ({
  "Content-Type": "application/json",
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

async function jsonSafe(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function registerAndLogin(tag) {
  const email = `${tag}_${Date.now()}@example.com`;
  const password = "Passw0rd!";

  await fetch(`${base}/auth/register`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email, password }),
  });

  const loginRes = await fetch(`${base}/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email, password }),
  });
  const loginJson = await jsonSafe(loginRes);
  if (!loginRes.ok || !loginJson.token) {
    throw new Error(`login failed for ${tag}: ${JSON.stringify(loginJson)}`);
  }

  return { email, password, token: loginJson.token };
}

async function login(email, password) {
  const res = await fetch(`${base}/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email, password }),
  });
  const json = await jsonSafe(res);
  if (!res.ok || !json.token) throw new Error(`re-login failed: ${JSON.stringify(json)}`);
  return json.token;
}

async function createProject(token, name) {
  const res = await fetch(`${base}/projects`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ name, description: "2.4 persistence validation" }),
  });
  const json = await jsonSafe(res);
  if (!res.ok || !json.project?.id) throw new Error(`create project failed: ${JSON.stringify(json)}`);
  return json.project.id;
}

async function ask(token, projectId, question) {
  const res = await fetch(`${base}/ai`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({
      projectId,
      mode: "ask",
      question,
      workspaceContent: { tasks: [], notes: [], links: [], snippets: [] },
    }),
  });
  const json = await jsonSafe(res);
  return { status: res.status, json };
}

async function history(token, projectId) {
  const res = await fetch(`${base}/ai?projectId=${encodeURIComponent(projectId)}`, {
    method: "GET",
    headers: headers(token),
  });
  const json = await jsonSafe(res);
  return { status: res.status, json };
}

async function clearHistory(token, projectId) {
  const res = await fetch(`${base}/ai`, {
    method: "DELETE",
    headers: headers(token),
    body: JSON.stringify({ projectId }),
  });
  const json = await jsonSafe(res);
  return { status: res.status, json };
}

(async () => {
  const owner = await registerAndLogin("persist_owner");
  const other = await registerAndLogin("persist_other");

  const project1 = await createProject(owner.token, `persist-owner-p1-${Date.now()}`);
  const project2 = await createProject(owner.token, `persist-owner-p2-${Date.now()}`);

  const gen = await ask(owner.token, project1, "Reply with OK only");
  if (gen.status !== 200) throw new Error(`initial generation failed: ${JSON.stringify(gen)}`);

  const reopenToken1 = await login(owner.email, owner.password);
  const hAfterReopen = await history(reopenToken1, project1);
  if (hAfterReopen.status !== 200 || !Array.isArray(hAfterReopen.json.messages) || hAfterReopen.json.messages.length < 2) {
    throw new Error(`reopen history load failed: ${JSON.stringify(hAfterReopen)}`);
  }

  const gen2 = await ask(reopenToken1, project1, "Reply with STILL SAVED only");
  if (gen2.status !== 200) throw new Error(`second generation failed: ${JSON.stringify(gen2)}`);

  const reopenToken2 = await login(owner.email, owner.password);
  const hAfterRefresh = await history(reopenToken2, project1);
  if (hAfterRefresh.status !== 200 || !Array.isArray(hAfterRefresh.json.messages) || hAfterRefresh.json.messages.length < 4) {
    throw new Error(`refresh persistence check failed: ${JSON.stringify(hAfterRefresh)}`);
  }

  const clear = await clearHistory(reopenToken2, project1);
  if (clear.status !== 200) throw new Error(`clear failed: ${JSON.stringify(clear)}`);

  const reopenToken3 = await login(owner.email, owner.password);
  const hAfterClearRefresh = await history(reopenToken3, project1);
  if (hAfterClearRefresh.status !== 200 || !Array.isArray(hAfterClearRefresh.json.messages) || hAfterClearRefresh.json.messages.length !== 0) {
    throw new Error(`clear persistence check failed: ${JSON.stringify(hAfterClearRefresh)}`);
  }

  const p2History = await history(reopenToken3, project2);
  if (p2History.status !== 200 || !Array.isArray(p2History.json.messages) || p2History.json.messages.length !== 0) {
    throw new Error(`project scoping failed for owner second project: ${JSON.stringify(p2History)}`);
  }

  const crossOwner = await history(other.token, project1);
  if (crossOwner.status === 200) {
    throw new Error(`owner isolation failed: ${JSON.stringify(crossOwner)}`);
  }

  console.log(JSON.stringify({
    baseUrl: base,
    step1_reopen_history_count: hAfterReopen.json.messages.length,
    step2_after_refresh_history_count: hAfterRefresh.json.messages.length,
    step3_after_clear_refresh_count: hAfterClearRefresh.json.messages.length,
    project2_history_count: p2History.json.messages.length,
    cross_owner_status: crossOwner.status,
    cross_owner_message: crossOwner.json.message || null,
  }, null, 2));
})().catch((err) => {
  console.error("VALIDATION_FAILED", err.stack || err.message || String(err));
  process.exit(1);
});
