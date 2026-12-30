# ai-pi-kit

Docker Sandboxes kit for the Pi coding agent ([pi.dev](https://pi.dev)), which
is not one of the agents `sbx` runs out of the box. The kit is a
`kind: sandbox` that boots Docker's published Pi image and adds the provider
credentials, the network allowlist and the Pi configuration used in the course.

Docker publishes a different kit, `docker.io/sbx/pi-kit`, which only wires
Anthropic credentials. [pi-sandbox](https://github.com/carderne/pi-sandbox) is
unrelated too: it is a Pi extension that wraps bash commands with
`bwrap` or `sandbox-exec` on the host.

This kit was cloned from the
[AI-for-dev](https://github.com/AI-for-dev/ai4dev-pi-kit) project, which was
originally set up for a training session on harnesses. It has been adapted to
use the Albert API (DINUM) and the ILaaS API (through Aristote, Université
Paris-Saclay), for I2BC staff.

```
ai-pi-kit
├── spec.yaml
└── files/home/.pi/agent/
    ├── settings.json
    └── extensions/empty-stop-guard.ts
```

## Setup

Follow the setps below to set up on your machine (only do this once).

### 1. Install sbx

Follow https://docs.docker.com/ai/sandboxes/install/ (you can install sbx without docker engine).
Then login with:

```bash
sbx login
```

Or try the new no-login feature in recent versions of `sbx` (experimental) with:

```bash
sbx settings set feature.optional-login "{\"enabled\":true,\"variant\":\"\",\"variantPayload\":\"\"}"
```

### 2. Register the provider keys

Each secret name matches a `service:` id declared by the kit, and the kit
names each one after the provider it feeds. This project was set up to use 
Albert API (DINUM) and Aristote's ILaaS API (Univ. Paris-Saclay). Add the 
API keys to sbx secrets with the following commands:

```bash
sbx secret set ilaas-aristote # required
sbx secret set albert         # optional
```

This should generate `~/.config/sbx/credentials.yaml`, which should look like
this:

```yaml
bindings:
  ilaas-aristote:
    apiKey:
      domains: [llm.aristote.education]
  albert:
    apiKey:
      domains: [albert.api.etalab.gouv.fr]
```

### 3. Set the network policy

Required once, before the first sandbox, and applies to all of them:

```bash
sbx policy init deny-all
```

### 4. Clone this repo somewhere convenient

```bash
git clone https://github.com/ChloeQuignot/ai-pi-kit.git $HOME/ai-pi-kit
sbx kit validate $HOME/ai-pi-kit
```

## Running a sandbox

Move to your project dir and run:

```bash
sbx run $HOME/ai-pi-kit [--name <myname>]
```

This will open a Pi window. NB: the Warning message "No models available" is
normal. The model list will be refreshed once you surf the model list with
`/model`.

To exit Pi, Ctrl+C twice or `/quit`. 

Anytime you want to go back into the sandbox, you can run 
`sbx run $HOME/ai-pi-kit` in your project dir again. However, the conversation
history will be reset.

Useful sandbox commands:

```bash
sbx list                   # lists all sandboxes
sbx purge                  # remove sandboxes that aren't running
sbx rm <name>              # remove sandbox named <name> (see sbx list)
sbx exec -it <name> bash   # to run a shell within sandbox named <name>
sbx --help                 # for more commands
```

## Initial project description

## 1. Sbx

Last checked against sbx 0.45.1. The kit needs 0.42.1 or later: older
releases accept `scheme: bearer` in `sbx kit validate` but the proxy then
injects nothing, and every model call fails with a `401`.

## 2. The image

`spec.yaml` boots `docker.io/sbx/pi-image:latest`, which Docker builds from
[docker/sbx-kits-contrib](https://github.com/docker/sbx-kits-contrib/tree/main/pi):
the `shell-docker` sandbox template (Node 22.22.1, git, ripgrep, python3, uv)
plus `fd` and Pi. Docker rebuilds it every night against Pi's latest npm
release, so there is nothing to build here and `sbx` pulls it from Docker Hub
on the first run.

`latest` therefore moves: two sandboxes created a week apart can run two
different Pi versions. When runs must be comparable, as in a measurement
campaign, pin the image by digest in `spec.yaml`:

```bash
docker buildx imagetools inspect docker.io/sbx/pi-image:latest   # prints the digest
```

```yaml
sandbox:
  image: docker.io/sbx/pi-image@sha256:<digest>
```

## 3. Albert and ILaaS models

`settings.json` declares one Pi package:

```json
"packages": ["git:github.com/ChloeQuignot/ai-providers@main"]
```

Pi clones it from GitHub the first time it starts, then runs a
dependency-free `npm install` in the clone.
[ai-providers](https://github.com/ChloeQuignot/ai-providers) registers the
two providers available for I2BC staff:

| Provider | Server | Key |
| --- | --- | --- |
| `ilaas-aristote` | `https://llm.aristote.education` | `ILAAS_API_KEY` |
| `albert` | `https://albert.api.etalab.gouv.fr/v1` | `ALBERT_API_KEY` |

The package asks each server for its model list at startup, when you open
`/model` and after `/login`. It also holds the context window, the vision flag
and the reasoning settings measured for each model. A model the package does
not know stays usable and takes the context window the server reports.

Pi opens on `gemma-4-31b` from `ilaas-aristote`, thinking level high.
`/model` switches to anything else your key reaches.

`@main` follows the fork's default branch, so two sandboxes a week apart can
run two different versions of the package. Pin a branch or a release tag to
make them comparable:

```json
"packages": ["git:github.com/ChloeQuignot/ai-providers@v0.5.0"]
```

The tags that exist today (`v0.4.1` and earlier) predate the fork and still
carry the old `devllm.ilaas.fr`/GRICAD providers: do not pin them.

The kit's one `setup.install` command writes the sandbox proxy into
`~/.npmrc` when the sandbox is created. The git clone and the npm install Pi
spawns inherit `HTTP_PROXY` from the environment, but a shell opened with
`sbx exec` does not, so `pi install npm:...` would fail there without it.

## 4. Provider keys

Each secret name matches a `service:` id declared by the kit, and the kit
names each one after the provider it feeds:

```bash
sbx secret set ilaas-aristote
sbx secret set albert
```

Only `ilaas-aristote` is `required: true`. A sandbox starts with the ILaaS
key alone, and `albert` then lists no model.

On the first interactive run, `sbx` asks you to approve the credential binding
(required for third-party kits on `schemaVersion: "2"`). `sbx create` and
scripts get no prompt: the sandbox starts anyway, the proxy never swaps the
sentinel, and the first model call fails with a `401`. Write the bindings in
`~/.config/sbx/credentials.yaml` beforehand:

```yaml
bindings:
  ilaas-aristote:
    apiKey:
      domains: [llm.aristote.education]
  albert:
    apiKey:
      domains: [albert.api.etalab.gouv.fr]
```

## 5. Set the network policy

Required once, before the first sandbox, and applies to all of them:

```bash
sbx policy init deny-all
```

The kit's own `permissions.network.allow` list layers on top, for its
sandboxes only. It must include every domain a credential is injected into:
`sbx` does not allow those implicitly, so without `llm.aristote.education` and
`albert.api.etalab.gouv.fr` in the list every model call is refused.
`github.com` is where Pi clones the ai-providers package on first start, and
`registry.npmjs.org` serves the npm install Pi runs in the clone and any
later `pi install npm:...`.

## 6. Run

```bash
sbx kit validate ~/path/to/ai4dev-pi-kit
cd ~/your-project
sbx run ~/path/to/ai4dev-pi-kit
```

## 7. Copy & paste

Text **paste** into Pi works everywhere: your terminal sends the text to the
sandbox as plain input, no clipboard is involved.

**Copy** from inside Pi (`/copy` or the copy keybinding) has to get text out
of the microVM, and the route depends on the host:

- **GUI host** (Wayland or X11): enable the host clipboard bridge once, from
  a terminal inside the graphical session:

  ```bash
  sbx settings set clipboard.textCopy true
  ```

  Add `sbx settings set clipboard.imagePaste true` as well if you want
  screenshot paste with Ctrl+V. If the sbx daemon was first started without a
  display session (an SSH shell, a service at boot), it has no access to the
  host clipboard and every copy fails with `failed to write host clipboard
  (HTTP 500)`; restart it from the GUI terminal: `sbx daemon restart`. Before
  the bridge is enabled the write is refused with a 403 and Pi reports the
  misleading `Clipboard unavailable: install wl-clipboard ...`.

- **Headless host** (SSH, console): there is no host clipboard, so the bridge
  can never work there. `spec.yaml` sets `PI_CLIPBOARD_OSC52=1`, which makes
  Pi emit the copy as OSC 52 after its bridge attempt: your *client*
  terminal writes it to your local clipboard (the shim's error line may flash
  first — cosmetic). That terminal must accept OSC 52 clipboard writes (kitty,
  Ghostty, WezTerm, foot, iTerm2, Windows Terminal — not GNOME Terminal),
  which over SSH usually requires explicitly allowing *remote* clipboard
  access. Limit: roughly 75 KiB of text per copy.

## What else the kit sets

`spec.yaml` puts four variables in the sandbox: `PI_SKIP_VERSION_CHECK=1`,
`PI_TELEMETRY=0`, `NODE_OPTIONS=--disable-warning=UNDICI-EHPA` and
`PI_CLIPBOARD_OSC52=1` (see section 7).

It also appends a note to `AGENTS.md`, so the agent knows it is working in a
microVM where `sudo` needs no password, Docker runs inside the VM, outbound
traffic is filtered by an allowlist rather than broken, and the provider key
is a sentinel rather than the real thing.
