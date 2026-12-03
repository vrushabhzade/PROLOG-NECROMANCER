---
inclusion: always
---
# Privacy

- Do not persist personal data. No database, no files, no localStorage, sessionStorage, IndexedDB or cookies.
- Keep state in memory only, and in the browser for the session.
- Do not log user text, extracted facts, outcomes or proofs. Logs may contain error class and route only.
- Test fixtures use obviously fake data.
- The UI tells the user that their text is sent to a third-party LLM provider.
- Never put the API key in code, committed config or `.kiro/settings/mcp.json`. Read it from the environment.
