# Attributions

- [tekram/clicky-windows](https://github.com/tekram/clicky-windows/tree/c935b10887f2d4018380e199c309f7ec337ff8c7),
  MIT. The repository retains its license and original revision. The release uses its
  WAV serializer, Electron Forge/Squirrel build approach, and adaptations of its window,
  shortcut, and transparent overlay patterns.
- [farzaa/clicky](https://github.com/farzaa/clicky) and
  [mesomya/clicky-windows](https://github.com/mesomya/clicky-windows), MIT per repository
  license. Both informed evaluation of the interaction. Neither supplied shipped artwork.
- [odzorp/Heyclicky-windows](https://github.com/odzorp/Heyclicky-windows), MIT. Reviewed as
  a Windows/Ollama alternative. Its code and assets are absent from the product.
- [OpenAI Sign in with ChatGPT DevKit](https://github.com/openai/sign-in-with-chatgpt-devkit/tree/0a36fefeb913055c8c7a1a29b63d82b96b2e841a),
  vendored local SDK from revision `0a36fef` under the
  [DevKit Noncommercial License](vendor/siwc-local/LICENSE). Changes are marked in the vendored source and add explicit reasoning effort, restrict outbound headers, and omit the stored account email from the sign-in link. The vendored copy retains the [upstream third-party notices](vendor/siwc-local/THIRD_PARTY_NOTICES.md).
  Root dependencies are the locked SDK versions of OpenAI Node SDK (Apache-2.0), jose (MIT)
  and proper-lockfile (MIT). Their package notices are retained with the packaged dependencies.
- [Electron](https://www.electronjs.org/), MIT, and Chromium components under their shipped
  notices. The Windows distribution retains `LICENSE` and `LICENSES.chromium.html`.
- [Ollama](https://github.com/ollama/ollama) is called through its local API. The app bundles no
  Ollama binary or model weights. Windows System.Speech is used through the installed system API.
- [HeyClicky](https://www.heyclicky.com/) is an external commercial reference. The app artwork
  and synthetic force-vector diagram were created for Omni Tutor.

- [Clicky is Special](https://www.youtube.com/watch?v=rud77rtAOJ8) and the supplied notch
  references informed quick entry, activity feedback, and local appearance settings.
