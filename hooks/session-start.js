#!/usr/bin/env node
// Claude Code SessionStart hook, wired for every signed-in install: inject the project rules, then the project brief, once per session
// from the Spookling cloud (nothing when the cloud is slow or offline: there is no local copy of the rules).
// Prints nothing when there is neither, or this session already has them. Never fails the session.
if (process.env.SPOOKLING_TAGGING) process.exit(0);
const cloud = require('./cloud.cjs');
const done = () => process.exit(0);
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c));
process.stdin.on('error', done);
process.stdin.on('end', async () => {
  let p = {};
  try { p = JSON.parse(Buffer.concat(chunks)) || {}; } catch { return done(); }
  const b = await cloud.brief(p);
  const paused = await cloud.paused(); // a lapsed plan: one line, once per session
  if (!b && !paused) return done();
  process.stdout.write(JSON.stringify({ ...(b && { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: b.context } }),
    systemMessage: [b && `👻 ${cloud.startMessage(b)} from Spookling memory`, paused && `👻 ${paused}`].filter(Boolean).join('\n') }), done);
});
