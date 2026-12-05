# Bug Detective AI — VS Code Extension

Groq-powered coding assistant using `openai/gpt-oss-20b`.

## Features
- Chat with project context and VS Code diagnostics.
- Debug, explain, review, generate and refactor code.
- Propose multiple file creations/edits in one prompt.
- Review proposed file contents, apply one change or apply all.
- Workspace path protection and VS Code SecretStorage for API key.
- Optional terminal command proposals; terminal execution is disabled by default and requires confirmation.

## Install
1. Extract ZIP and open the folder in VS Code.
2. Install Node.js 18+.
3. Run `npm install`, then `npm run compile`.
4. Press F5 to launch Extension Development Host.
5. Run **Bug Detective AI: Set Groq API Key** and enter a key from https://console.groq.com/keys.
6. Open the Bug Detective AI icon in the Activity Bar.

To build a VSIX: `npm install -g @vscode/vsce` then `vsce package`.

## Safety
The model only proposes changes; nothing is written until you approve. File operations are restricted to the open workspace. Review changes and run tests yourself. AI output can be incorrect.
