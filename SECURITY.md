# Omni Tutor security

The public source contains application code, synthetic fixtures, and dependency notices. The public GitHub account handle is visible in the repository URL and attribution. The app stores its runtime profile outside the checkout. See [Privacy](PRIVACY.md) for the local storage and OpenAI request boundary.

Run `npm run audit:privacy` against the Git index and reachable history. It checks common credential patterns and private runtime filenames without logging matched values. The check also runs in CI. Pattern scans cannot detect every possible secret or personal identifier.

The security review traced the Windows confirmation through to the Responses API and checked which fields are visible to the renderer. It led to text-only ChatGPT requests, an outbound header allowlist, redacted renderer account state, and DPAPI encryption of optional history.

Please omit credentials, authorization URLs, study material, and personal screenshots from public bug reports. For verification limits, see [Testing](TESTING.md).
