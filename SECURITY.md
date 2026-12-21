# Security policy

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Report them
through GitHub's private vulnerability reporting:
<https://github.com/Tctcl/ghosthands/security/advisories/new>
(Security tab, then "Report a vulnerability").

Include what you found, how to reproduce it and what an attacker could do with
it. I'll answer as soon as I can, and credit you in the advisory if you want.

## What matters most

Ghosthands gives AI agents access to phones: their screen, input, cameras and
microphone. Especially relevant:

- an agent acting, or using a camera or the microphone, **without it being
  shown** in the app,
- getting around permissions, read-only devices or the pause-all hotkey,
- reaching the MCP server from anywhere but `127.0.0.1`, or without a valid
  agent token,
- the renderer gaining Node or shell access (a break in context isolation,
  the sandbox or the CSP),
- command injection into adb through tool arguments.

## Supported versions

Ghosthands is pre-1.0. Only the latest release gets fixes.
