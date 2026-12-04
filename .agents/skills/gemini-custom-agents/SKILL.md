---
name: gemini-custom-agents
description: >-
  Build and extend custom AI agents in JavaScript/TypeScript using the Google Gen AI SDK
  (@google/genai) v1beta Interactions API, inline AGENTS.md/SKILL.md mounting, stateful
  previous_interaction_id chaining, and background execution. Use when integrating or
  upgrading Gemini custom/managed agents in Node.js or Next.js.
---

# Gemini Custom Agents (JavaScript / TypeScript)

Use `@google/genai` with the `v1beta` Interactions API to run managed or customized agents programmatically.

## Setup & Initialization

1. Ensure `@google/genai` is installed and `GEMINI_API_KEY` is configured via environment variables (never hardcode keys).
2. Initialize the client with `v1beta`:
   ```js
   import { GoogleGenAI } from "@google/genai";

   const client = new GoogleGenAI({
     httpOptions: { apiVersion: "v1beta" },
   });
   ```

## Core Pattern (`client.interactions.create`)

```js
const interaction = await client.interactions.create({
  agent: "antigravity-preview-09-2026",
  input: "Ringkas data kemiskinan terbaru dan susun tabel.",
  system_instruction: "Gunakan bahasa Indonesia yang ringkas dan sertakan tabel.",
  environment: {
    type: "remote",
    sources: [
      {
        type: "inline",
        target: ".agents/AGENTS.md",
        content: "Selalu sajikan ringkasan angka resmi beserta tautan konten spesifik.",
      },
      {
        type: "inline",
        target: ".agents/skills/bps-summary/SKILL.md",
        content: "---\nname: bps-summary\n---\n# BPS Summary\nFormat output as concise Markdown tables.",
      },
    ],
  },
});
```

## Multi-Turn & Long-Running Tasks

- **Stateful follow-ups:** Pass `previous_interaction_id: interaction.id` (and reuse `environment` with the prior `interaction.environment_id` when continuing in the same remote sandbox).
- **Async / heavy workflows:** Set `background: true` for long-running analysis or tool execution so the request does not block synchronously.
- **Security:** Keep API keys strictly in `.env.local` / server-side runtime and redact keys in any caught error logs.
