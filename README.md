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
└── files/home/.pi/agent/settings.json
```

## 1. Install sbx

Follow https://docs.docker.com/ai/sandboxes/install/, then:

```bash
sbx login
```

NB: on recent `sbx` versions, the login is not required - it is an experimental
feature, enabled with:

```bash
sbx settings set feature.optional-login "{\"enabled\":true,\"variant\":\"\",\"variantPayload\":\"\"}"
```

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

## 3. The course models

`settings.json` declares one Pi package:

```json
"packages": ["git:github.com/ChloeQuignot/ai-providers@main"]
```

Pi clones it from GitHub the first time it starts, then runs a
dependency-free `npm install` in the clone.
[ai-providers](https://github.com/ChloeQuignot/ai-providers) registers the
two providers used in the course:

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

## 4. Register the provider keys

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

## What else the kit sets

`spec.yaml` puts three variables in the sandbox: `PI_SKIP_VERSION_CHECK=1`,
`PI_TELEMETRY=0` and `NODE_OPTIONS=--disable-warning=UNDICI-EHPA`.

It also appends a note to `AGENTS.md`, so the agent knows it is working in a
microVM where `sudo` needs no password, Docker runs inside the VM, outbound
traffic is filtered by an allowlist rather than broken, and the provider key
is a sentinel rather than the real thing.
