# Lucas Agents

[Español](#español) | [English](#english)

![Lucas, chat con Claude y Codex en un hilo](docs/lucas-demo.png)

## Español

Lucas es una extensión de VS Code. Es un chat donde Claude Code y Codex comparten el mismo hilo. Claude planea y habla contigo. Si hay que implementar algo grande, le pasa la tarea a Codex. Un revisor mira el diff. Todo se ve en el hilo, con quién le habla a quién.

Qué trae:

- **Un hilo, dos motores.** Escribe `@codex` para hablarle directo a Codex, o deja que Claude le pase el trabajo.
- **Squads.** Le das una misión a un Manager. El Manager propone a su gente, tú apruebas cada contratación, y te deja reportes en el Inbox del squad.
- **Beats.** Cada agente puede despertarse solo: cada cierto tiempo, a una hora del día, después de otro agente o a mano. Hay un tope de beats por día.
- **Herramientas y hooks en código.** Un agente puede tener herramientas propias (código local en la carpeta del proyecto) y hooks `PreToolUse` que bloquean acciones. Tú apruebas el código antes de que se active.
- **Cambios revisables.** Los archivos cambiados salen en una tarjeta con Ver diff, Aceptar y Rechazar.
- **Acceso desde el celular.** Abres el mismo chat desde el teléfono, con un PIN y Tailscale.

![Agentes con beats](docs/lucas-agentes.png)

### Requisitos

- VS Code 1.95 o más nuevo.
- Node.js, solo si vas a compilar la extensión tú mismo.
- Para usar Claude: Claude Code CLI instalado y con sesión iniciada (el comando `claude` en tu PATH), o una API key de Anthropic.
- Para usar Codex: Codex CLI instalado y con sesión iniciada (el comando `codex` en tu PATH), o una API key.

### Instalación desde .vsix

1. Descarga `lucas-agents-0.0.1.vsix` (o compílalo, abajo).
2. Instálalo:

```
code --install-extension lucas-agents-0.0.1.vsix
```

Para compilarlo:

```
npm install
npm run build
npx vsce package --no-dependencies
```

### Primeros pasos

1. Abre una carpeta (mejor si es un repo de git) en VS Code.
2. Abre el ícono de Lucas en la barra lateral, o el comando **Lucas: Abrir chat**.
3. Corre **Lucas: Configurar cuentas** y elige, por motor, usar tu suscripción o una API key. Sin elegir, Lucas usa API key. Las keys se guardan en el almacén de secretos de VS Code.
4. Escríbele a Claude. Usa `@` para nombrar a otro agente y `/` para los comandos.
5. Abre **Lucas: Squads** para crear un squad o un agente suelto con beat.

Comandos: Abrir chat, Abrir en una pestaña, Nuevo agente, Configurar cuentas, Acceso desde el celular, Squads.

Ajustes: `lucas.topeVueltas` (máximo de pedidos entre agentes por cada mensaje tuyo, 10 por defecto) y `lucas.remoto.puerto` (7777 por defecto).

Idioma: elige Español, English o Português arriba en la pantalla de cuentas (engranaje) o con el ajuste `lucas.idioma`; sin elegir, Lucas sigue el idioma de VS Code.

### La carpeta `.lucas/`

Lucas guarda todo dentro de tu proyecto, en `.lucas/`:

```
.lucas/
  lucas/<agente>/AGENTS.md            agentes principales (rol, motor, permisos)
  squads/<squad>/SQUAD.md             misión del squad
  squads/<squad>/inbox.jsonl          reportes del Manager
  squads/<squad>/<agente>/            AGENTS.md, HEARTBEAT.md, SOUL.md, memory/
  squads/_sueltos/<agente>/           agentes con beat y sin squad
  hilos/                              historial de conversaciones
  beats.json                          estado de los beats
  archivados/                         lo que quitas no se borra, se archiva
```

Decide si quieres subir `.lucas/` a git: ahí quedan los hilos y la memoria de los agentes.

### Seguridad

Los agentes ejecutan código en tu máquina: pueden leer y escribir archivos y correr comandos. Trátalos como a alguien con acceso a tu terminal.

- **Tarjetas de permiso.** Las acciones sensibles piden permiso en el chat (Permitir o Denegar). Crear agentes, hooks y herramientas también pasa por tu aprobación.
- **Los hooks son una red, no un muro.** Un hook atrapa lo que sabe reconocer. No reemplaza que leas lo que aprobaste ni que uses un repo con git para poder deshacer.
- **Acceso remoto solo por Tailscale.** El servidor escucha solo en `127.0.0.1`. Para verlo en el celular lo publicas en tu tailnet con `tailscale serve`. Pide un PIN de 6 dígitos que muestra VS Code y bloquea tras varios intentos malos. No lo abras a internet.
- Las API keys van al almacén de secretos de VS Code. Lucas no lee ni guarda tokens de inicio de sesión: eso lo hacen Claude Code y Codex.

### Aviso sobre términos de uso

Lucas usa los programas oficiales (Claude Code y Codex CLI). Con una suscripción de Claude (Pro, Max), el uso debe ser personal y normal, en tu propia máquina y con tu propia cuenta. Si lo vas a usar dentro de un producto, o si lo van a usar terceros, usa una API key.

Según los términos de Anthropic, los desarrolladores que construyen productos o servicios sobre Claude, incluido el Agent SDK, deben usar autenticación con API key. Anthropic no permite ofrecer el login de Claude.ai en aplicaciones de terceros ni enrutar solicitudes con credenciales de planes Free, Pro, Max o Ultra en nombre de otros usuarios. Texto completo: https://code.claude.com/docs/en/legal-and-compliance

Revisa también los términos de OpenAI para Codex. Esto no es asesoría legal: los términos pueden cambiar, lee la fuente.

### Licencia

MIT. Autor: Andrés Jiménez. Ver [LICENSE](LICENSE).

---

## English

Lucas is a VS Code extension: a chat where Claude Code and Codex share one thread. Claude plans and talks to you. For big implementation work it hands the task to Codex. A reviewer reads the diff. Everything shows up in the thread, including who is talking to whom.

What it has:

- **One thread, two engines.** Type `@codex` to talk to Codex directly, or let Claude hand work over.
- **Squads.** Give a Manager a mission. The Manager proposes its team, you approve each hire, and it leaves reports in the squad Inbox.
- **Beats.** Each agent can wake itself up: on an interval, at a time of day, after another agent, or by hand. There is a daily cap on beats.
- **Tools and hooks in code.** An agent can have its own tools (local code in the project folder) and `PreToolUse` hooks that block actions. You approve the code before it goes live.
- **Reviewable changes.** Changed files appear in a card with View diff, Accept and Reject.
- **Phone access.** Open the same chat from your phone, with a PIN and Tailscale.

The interface text is in Spanish for now.

### Requirements

- VS Code 1.95 or newer.
- Node.js, only if you build the extension yourself.
- To use Claude: Claude Code CLI installed and signed in (the `claude` command on your PATH), or an Anthropic API key.
- To use Codex: Codex CLI installed and signed in (the `codex` command on your PATH), or an API key.

### Install from .vsix

1. Download `lucas-agents-0.0.1.vsix` (or build it, below).
2. Install it:

```
code --install-extension lucas-agents-0.0.1.vsix
```

To build it:

```
npm install
npm run build
npx vsce package --no-dependencies
```

### Getting started

1. Open a folder (ideally a git repo) in VS Code.
2. Open the Lucas icon in the activity bar, or run **Lucas: Abrir chat**.
3. Run **Lucas: Configurar cuentas** and pick, per engine, your subscription or an API key. If you pick nothing, Lucas uses an API key. Keys are stored in VS Code's secret storage.
4. Write to Claude. Use `@` to name another agent and `/` for commands.
5. Open **Lucas: Squads** to create a squad or a loose agent with a beat.

Settings: `lucas.topeVueltas` (max requests between agents per message you send, default 10) and `lucas.remoto.puerto` (default 7777).

Language: pick Español, English or Português at the top of the accounts screen (gear) or with the `lucas.idioma` setting; if unset, Lucas follows VS Code's language.

### The `.lucas/` folder

Lucas keeps everything inside your project, under `.lucas/`: `lucas/` (main agents), `squads/` (one folder per squad, with `SQUAD.md`, `inbox.jsonl` and one folder per agent holding `AGENTS.md`, `HEARTBEAT.md`, `SOUL.md` and `memory/`), `squads/_sueltos/` (agents with a beat and no squad), `hilos/` (conversation history), `beats.json` and `archivados/` (removed things are archived, not deleted). Decide whether to commit `.lucas/`: it holds threads and agent memory.

### Security

Agents run code on your machine: they can read and write files and run commands. Treat them like someone with access to your terminal.

- **Permission cards.** Sensitive actions ask in the chat (Allow or Deny). Creating agents, hooks and tools also needs your approval.
- **Hooks are a net, not a wall.** A hook catches what it knows how to recognize. It does not replace reading what you approve, or working in a git repo so you can undo.
- **Remote access only through Tailscale.** The server listens only on `127.0.0.1`. To see it on your phone, publish it to your tailnet with `tailscale serve`. It asks for a 6-digit PIN shown by VS Code and locks after several wrong tries. Do not expose it to the internet.
- API keys go to VS Code's secret storage. Lucas does not read or store login tokens: Claude Code and Codex handle sign-in.

### Terms of use notice

Lucas uses the official programs (Claude Code and Codex CLI). With a Claude subscription (Pro, Max), use must be personal and ordinary, on your own machine with your own account. If you will use it inside a product, or third parties will use it, use an API key.

Per Anthropic's terms, developers building products or services on Claude, including the Agent SDK, should use API key authentication. Anthropic does not allow offering Claude.ai login in third-party apps, or routing requests through Free, Pro, Max or Ultra plan credentials on behalf of other users. Full text: https://code.claude.com/docs/en/legal-and-compliance

Also check OpenAI's terms for Codex. This is not legal advice: terms can change, read the source.

### License

MIT. Author: Andrés Jiménez. See [LICENSE](LICENSE).
