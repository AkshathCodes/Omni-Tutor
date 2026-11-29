# Omni Tutor development instructions

- Build a Windows desktop tutor for undergraduate electrical engineering and computer science.
  Start from the student's specific confusion. Build intuition, trace the steps, and check units
  or edge cases. Preserve course terminology, starter-code names, and academic integrity rules.
- Keep the renderer sandboxed and context-isolated. Use named, validated main-process IPC. Keep
  credential handling and capture in trusted code. Render model or document content as data and
  keep arbitrary model-generated HTML, scripts, and computer control out of the application.
- Capture a selected study surface only after a user action. Show capture and microphone state,
  bound all capture and audio lifetimes, and avoid storing screenshots or raw audio.
- Keep history opt-in and local. Keep developer keys out of files, renderers, source, and diagnostics.
  Obtain explicit provider selection and permission before any external transfer. Do not add
  paid fallbacks, subscriptions, or additional local models without authorization.
- Validate annotations against the corresponding frame, confidence, geometry, and expiry.
  Prefer a preview mark if desktop alignment or screenshot freshness is uncertain.
- Maintain original branding and preserve upstream license and attribution notices. The
  vendored Sign in with ChatGPT DevKit is restricted to its noncommercial license.
- Ask before adding dependencies. Use synthetic materials and offline fixtures for tests.
  Run TypeScript and targeted checks, inspect changed UI, and distinguish mocked, local,
  and verified live integrations. Mark unfinished work in ROADMAP.md and TESTING.md.
- Keep changes scoped to the request. Review staged paths for credentials before committing.
  Push only with explicit permission.
