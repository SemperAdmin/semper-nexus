# Security

Please report suspected vulnerabilities privately through GitHub's
**Report a vulnerability** button on this repository's **Security** tab,
not in a public issue. Include what you found, where, and how to reproduce
it. You will get an acknowledgement, and a fix or an explanation, as soon as
practical.

This is a static site: it has no accounts and stores no user data on a
server. See the README for what, if anything, leaves the browser.

GunnyBot (GenAI.mil) is a planned capability, disabled and absent from every
deployed build until this app is approved for official use (POA&M 05). The
deployed sites hold no GenAI client code and no helper download, and send
nothing to GenAI. It can only be built in with `GENAI_ENABLED=true` (see the
README), and CI fails any production build that contains a GenAI host, a
loopback address or a helper port (`scripts/check-genai-strings.mjs`).
