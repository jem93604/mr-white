# Mr. White Online — Backend (Phase 1) + React/Capacitor client (Phase 2)

The online multiplayer backend: a .NET 10 ASP.NET Core server with JSON REST commands, a SignalR
hub for server→client state pushes, and an in-memory room store. The offline pass-and-play game
remains separate; the Phase 2 React/Capacitor online client lives in `src/online/` and
`src/screens/Online*.tsx` (see "Phase 2 status" below). The client contract lives in
[`docs/online-protocol.md`](../docs/online-protocol.md).

## Prerequisites

- **Fresh .NET 10 SDK** (this repo was built with 10.0.405). Install per-user without root:

  ```bash
  curl -fsSL https://dot.net/v1/dotnet-install.sh | bash -s -- --channel 10.0 --install-dir "$HOME/.dotnet"
  ```

  `dotnet` is not on PATH by default after that. Every new shell needs:

  ```bash
  export DOTNET_ROOT="$HOME/.dotnet"
  export PATH="$HOME/.dotnet:$PATH"
  ```

- **Node 26+** for the test page tooling and smoke test (`playwright-core` is already in the root
  `node_modules`). The smoke test uses Chromium from `CHROMIUM_PATH` or `/usr/bin/chromium`.

## Quick start

From the repository root (after the two `export` lines above):

```bash
# Run the server on http://localhost:5080
dotnet run --project server/Server --urls http://localhost:5080
```

Open **http://localhost:5080/test.html** in several browser tabs — one tab is one player. Create
a room in one tab, join its 4-character code from the others, and play a game. Reload a tab to
test reconnect; use "Leave / forget this tab" to drop its saved session.

Other useful commands:

```bash
dotnet test server/MrWhite.slnx          # all 94 unit + integration tests
node scripts/online-smoke.mjs            # Playwright smoke: 4 tabs through a real game
node scripts/export-words.mjs            # regenerate GameCore/Data/words.json from src/data/words.ts
```

`scripts/online-smoke.mjs` builds the solution, starts the server on a free local port, drives
four `/test.html` tabs through lobby → deal → privacy check → reconnect → voting loop → results
→ restart, and fails on any unexpected browser console/page error.

## Phase 2 status — React/Capacitor online client

The online client is implemented in `src/online/` (`onlineTypes.ts`, `onlineApi.ts`,
`onlineStorage.ts`, `onlineLogic.ts`, `useOnlineGame.ts`) and `src/screens/OnlineScreen.tsx`,
`OnlineEntryScreen.tsx`, `OnlineGameScreen.tsx`, `src/screens/online/*` (lobby, dealing,
discussion, voting, elimination, Mr. White guess, results), wired into `src/App.tsx` and the
title screen. Sessions are stored in `@capacitor/preferences` under `mrwhite.onlineSession`
and `mrwhite.onlineName`; "Resume online" on the title screen revalidates and rejoins the saved
room. Online results are not written to the offline leaderboard/history.

Run client and server together locally (from the repository root, in two shells):

```bash
# shell 1 — backend on http://localhost:5080
export DOTNET_ROOT="$HOME/.dotnet"; export PATH="$HOME/.dotnet:$PATH"
dotnet run --project server/Server --urls http://localhost:5080

# shell 2 — Vite dev server on http://localhost:5173
npm run dev
```

`vite.config.ts` proxies `/api` and `/hubs` (including WebSocket) to
`VITE_DEV_PROXY_TARGET` (default `http://localhost:5080`), so dev requests are same-origin and
need no CORS setup. Give each player a separate browser profile/device because web sessions
share `localStorage` between tabs. The generated production service worker skips `/api/` and
`/hubs/`, keeping online traffic out of the offline precache.

For non-proxied or production builds, set `VITE_ONLINE_API_URL` to the server base URL. A
Capacitor build must point at a reachable server (not `localhost`, which on a phone is the
phone itself) over HTTPS, and the WebView origin(s) (`https://localhost`,
`capacitor://localhost`, or your custom origin) must be listed in `AllowedOrigins`; Android
blocks cleartext HTTP by default. Real-device/Capacitor serving and production HTTPS/CORS
setup are not yet verified.

`node scripts/online-app-smoke.mjs` exercises the real client end to end: it builds and starts
the compiled server from `server/Server`, starts Vite with the proxy, and drives four isolated
Playwright browser contexts through create/join, host settings validation, dealing/privacy,
reload + resume, a tie revote, elimination, results, restart and leave. See
`docs/online-protocol.md` §9 for client implementation notes. `/test.html` remains a
protocol-learning/debugging tool, not the app UI.

## Project layout

```
server/
  MrWhite.slnx                    solution listing the four projects
  GameCore/                       pure rules library (port of src/logic/*.ts)
    Constants.cs                  Limits (3–12 players, name length, "All") and Defaults (6/1/1/All)
    Types.cs                      Role/Outcome/WinReason enums, Settings, Deal, WinState, ...
    Deal.cs                       ValidateSettings, ChooseWordPair, DealRound, RoleOf
    Voting.cs                     Survivors, ActiveStarter, CheckWin, GuessWin, TallyVotes, ...
    Scoring.cs                    Civilian 2 / Undercover 4 / Mr. White 6 points
    Words.cs                      loads embedded Data/words.json and lists categories
    Data/words.json               generated from src/data/words.ts
  GameCore.Tests/                 xUnit tests for dealing, voting, scoring and word-list integrity
  Server/                         ASP.NET Core app (Minimal APIs + SignalR + static files)
    Program.cs                    endpoints, hub mapping, CORS, rate limiter, middleware, options
    Contracts.cs                  request/response bodies, RequestTokens, SettingsMapper
    PlayerView.cs                 the personalized state DTO and ViewText enum→string mapping
    GameRoom.cs                   phase state machine (Phases constants, Start, Vote, Continue, ...)
    RoomPlayer.cs                 player record (id, token, name, flags, connection ids)
    RoomManager.cs                in-memory rooms/connections, locking, idle-room removal
    StatePublisher.cs             builds per-player views and pushes StateMessage via IHubContext
    GameHub.cs                    SignalR hub: JoinRoom + OnDisconnectedAsync
    GameException.cs              carries HTTP status + readable message
    ErrorHandlingMiddleware.cs    converts GameException into 4xx JSON { "error": "..." }
    RateLimitsOptions.cs / RateLimiterSetup.cs    four per-IP fixed-window policies
    RoomCleanupOptions.cs / RoomCleanupService.cs background idle-room sweeper
    appsettings.json              AllowedOrigins, RoomCleanup, RateLimits
    wwwroot/test.html             throwaway multi-tab browser test client (vanilla JS)
    wwwroot/signalr.min.js        vendored SignalR browser client 8.0.7
  Server.Tests/                   xUnit + WebApplicationFactory HTTP/hub integration tests
    TestInfrastructure.cs         MrWhiteFactory, TestApi, TestJson, TestAssert helpers
    RoomApiTests.cs / GameFlowTests.cs / HubTests.cs / HardeningTests.cs / CleanupTests.cs
    KickAndScoreboardTests.cs     session scoreboard accumulation + host kick & hub event tests
  Dockerfile                      multi-stage .NET 10 build/runtime image (binds to PORT)
  .dockerignore                   excludes build artifacts, tests, and docs from image context
```

## A guided C# tour (for someone who has never written C#)

Read these alongside the files named. C# looks verbose at first, but this code deliberately sticks
to plain classes, explicit loops, and small files.

1. **Solution, project, namespace, `using`.** `MrWhite.slnx` groups four `.csproj` files.
   `GameCore` is a class library; `Server` is a web app that references `GameCore`. Each file
   starts with `using ...;` lines (like imports) and declares a `namespace MrWhite.Server;`
   (like a package/folder name). File-scoped namespaces (with a semicolon) apply to the whole file.

2. **Classes, properties, constructors.** `RoomPlayer` (`RoomPlayer.cs`) is a class with public
   properties: `public string Id { get; set; } = Guid.NewGuid().ToString("N");` — `get; set;`
   allows reading and writing, and `= ...` is the initial value. A constructor has the class name
   and no return type, for example `GameRoom(string code, Settings settings, Random random,
   DateTimeOffset now)` in `GameRoom.cs`. `GameHub(RoomManager rooms, StatePublisher publisher)`
   receives shared services (see dependency injection below).

3. **Enums and constants.** `Role`, `Outcome`, and `WinReason` (`Types.cs`) are `enum`s: a fixed
   set of named values. `Phases` (`GameRoom.cs`) is a `static class` of `const string` values
   instead, because phase names are sent directly to JavaScript. `Limits` and `Defaults`
   (`Constants.cs`) hold game-wide numbers in one place.

4. **Nullable `?`.** `string? name` means "a string or `null`". `Role?` means "a `Role` value or
   no role". `request.Headers[...]` and JSON bodies use nullable types because fields may be
   missing. `result.Room!` (in `GameHub.cs`) is the null-forgiving operator: "I know this is not
   null here" (the code checked `result.Ok` just above). With `<Nullable>enable</Nullable>`, the
   compiler warns about possible nulls.

5. **Collections.** `List<T>` is a growable array (e.g. `GameRoom.Players`), `Dictionary<K,V>` maps
   keys to values (`GameRoom.Votes` maps voter id → target id), `HashSet<T>` stores unique items
   (`RoomPlayer.Connections`), and `ConcurrentDictionary` (`RoomManager._rooms`) is a
   thread-safe dictionary. `foreach (RoomPlayer player in Players)` visits each item in order;
   `if` / `else` and `for` work like JavaScript or Python.

6. **`static`.** A `static` method belongs to the class, not an object: `VotingRules.TallyVotes(...)`
   is called without creating a `VotingRules` object. `GameCore` is mostly static rule functions,
   which makes them easy to unit test. `static readonly` in `RoomManager` is a constant-like field
   initialised once.

7. **`lock` and thread safety.** Many HTTP requests and hub messages can run at the same time.
   `RoomManager` wraps room work in `lock (room.SyncRoot) { ... }`: only one thread may hold a
   room's lock at a time, so state cannot be half-updated. `StatePublisher.PublishRoom` builds all
   views inside the lock and releases it before awaiting network sends (`SendAsync`), so slow
   clients cannot block the room.

8. **Exceptions and middleware.** When a rule is broken, `GameRoom`/`RoomManager` throw
   `new GameException(409, "Room is full.")` (`GameException.cs`). Our `GameExceptionMiddleware`
   (`ErrorHandlingMiddleware.cs`) catches it, sets the status code and writes
   `{ "error": "..." }`. Anything else bubbles up to the global `UseExceptionHandler` in
   `Program.cs`, which returns a generic 500 JSON body.

9. **`async` / `await` / `Task`.** `async Task PublishRoom(GameRoom room)` runs asynchronously; the
   method can `await` network I/O without blocking a thread. `Task` is like a `Promise<void>`,
   `Task<T>` is a promise of `T`. Minimal API handlers that call publishers are `async` lambdas,
   and `GameHub.JoinRoom` returns `Task<HubJoinResponse>`.

10. **Lambdas and `=>`.** `=>` reads "goes to". In `Program.cs`, `app.MapGet("/api/health", () => ...)`
    passes a small anonymous function as the route handler. `x => x.Method()` is the same idea as
    an arrow function in JavaScript. Lambdas also configure services/options:
    `options.AddPolicy("AppCors", policy => { ... })`,
    `options.PayloadSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase` inside
    `.AddJsonProtocol(options => ...)`, and `builder.Services.AddSingleton<RoomManager>(_ => new RoomManager())`.

11. **Dependency injection (DI).** `builder.Services.AddSingleton<RoomManager>(...)` tells ASP.NET
    "create one `RoomManager` and share it everywhere". `AddSingleton<StatePublisher>()` lets it
    build `StatePublisher` and pass it into constructors; `AddHostedService<RoomCleanupService>()`
    starts a background service; `AddSignalR()`, `AddCors(...)`, and `AddRateLimiter(...)` register
    those frameworks. Endpoints then simply declare what they need as parameters:
    `(string code, VoteRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher)`
    — ASP.NET fills them in automatically (body from JSON, route values from `{code}`, services
    from DI).

12. **Minimal APIs and JSON.** `app.MapGet` / `app.MapPost` map HTTP routes to lambdas.
    `Results.Ok(view)` returns 200; `Results.Created("/api/rooms/" + code, body)` returns 201.
    Request bodies bind to classes in `Contracts.cs` by matching camelCase JSON to property
    names; responses serialise properties as camelCase by ASP.NET web defaults. Methods like
    `.RequireRateLimiting("command")` attach a rate-limit policy to one endpoint.

13. **Custom middleware and order.** `Program.cs` adds middleware in order: global 500 handler,
    `GameExceptionMiddleware` (our 4xx JSON), CORS, default/static files (serves `wwwroot`),
    rate limiter, then endpoints. Middleware wraps the rest of the pipeline, like nested try/catch.

14. **SignalR: `Hub` and `IHubContext`.** `GameHub : Hub` (`GameHub.cs`) is the live connection
    endpoint at `/hubs/game`. Clients call its public method `JoinRoom(roomCode, token)`, which
    attaches the connection via `RoomManager.AttachConnection`, then pushes state using
    `StatePublisher`. `StatePublisher` holds `IHubContext<GameHub>` (injected): it can send to a
    specific connection with `_hub.Clients.Client(connectionId).SendAsync("StateMessage", view)`.
    `OnDisconnectedAsync` removes the connection and pushes fresh state.

15. **Background service.** `RoomCleanupService : BackgroundService` (`RoomCleanupService.cs`)
    overrides `ExecuteAsync(CancellationToken stoppingToken)`: a loop that calls
    `RoomManager.RemoveIdleRooms(...)`, logs if anything was removed, then
    `await Task.Delay(...)`. `stoppingToken` cancels the loop when the server shuts down.

16. **xUnit tests.** `[Fact]` marks a test method in `GameCore.Tests` / `Server.Tests`. `Assert.Equal`,
    `Assert.True`, `Assert.NotNull` check results. `MrWhiteFactory` (`TestInfrastructure.cs`) is a
    `WebApplicationFactory<Program>` that starts the real app in memory with raised rate limits
    and no cleanup; `TestApi` wraps `HttpClient` calls and JSON parsing, so a test can play a
    whole game (`CreateRoomAsync`, `CommandOkAsync`, `VoteAllAliveAsync`, ...). `HubTests.cs`
    connects a real SignalR client over LongPolling and checks `StateMessage` pushes.

17. **`dotnet` CLI cheat sheet.**
    - `dotnet build server/MrWhite.slnx` — compile everything.
    - `dotnet run --project server/Server --urls http://localhost:5080` — start the server.
    - `dotnet run --project server/Server --no-build --no-launch-profile` — skip build/launch settings.
    - `dotnet test server/MrWhite.slnx` — run all tests; add `--filter FullyQualifiedName~Vote` to narrow.
    - `dotnet test server/Server.Tests --filter HubTests` — one test class/project.

## Trace: `POST /api/rooms/{code}/vote` end to end

1. **Client** sends `POST /api/rooms/W7WC/vote` with `X-Player-Token: <token>` and JSON
   `{ "targetId": "<id>" }` (the test page's `postCommand('vote', { targetId })`).
2. **Middleware** in `Program.cs` runs: exception handler → `GameExceptionMiddleware` → CORS →
   static files → rate limiter (`command` policy, 120/min per IP). Too many requests stop here
   with 429.
3. **Endpoint** `app.MapPost("/api/rooms/{code}/vote", ...)` reads the token via
   `RequestTokens.Read(request)` (401 if missing) and `body?.TargetId`, then calls
   `rooms.Vote(code, token, targetId)`.
4. **`RoomManager.Vote`** (`RoomManager.cs`) finds the room (`RequireRoom` → 404 if missing),
   takes `lock (room.SyncRoot)`, resolves the player by token (`ResolvePlayer` → 401 if wrong),
   and calls `room.Vote(actor, targetId)`.
5. **`GameRoom.Vote`** (`GameRoom.cs`) validates phase `voting`, voter alive, non-empty target,
   target exists/alive/not self, and revote restriction. It stores `Votes[actor.Id] = target.Id`.
   If every living player now has a vote, `TallyVotes` calls `VotingRules.TallyVotes`: a unique top
   marks that player not alive, records `EliminatedPlayerId`/`EliminatedRole`, clears votes and
   moves to `elimination`; a tie clears votes, stores tied `RevoteCandidateIds`, and stays in
   `voting`. Finally `MarkChanged()` bumps `Version` and `LastActivityAt`.
6. **Endpoint** awaits `publisher.PublishRoom(room)`.
7. **`StatePublisher.PublishRoom`** takes the room lock once, loops over every connected player,
   calls `room.BuildView(player)` (which fills public fields plus that player's private `you`
   block and `can*` flags), and pairs each connection id with its own view. It releases the lock
   before sending.
8. **`IHubContext<GameHub>`** sends `StateMessage` with that view to each connection
   (`_hub.Clients.Client(connectionId).SendAsync("StateMessage", message.View)`). A failed send
   is logged and skipped so one dead socket cannot block the others.
9. **Each player's browser tab** receives `StateMessage`, calls `applyState`, ignores it if
   `version` is lower than the last seen version, stores it, and re-renders the screen for the
   new phase. The REST endpoint then returns `200 { "ok": true }`; the command response itself
   carries no game state.

Errors at any validation step throw `GameException`; middleware turns them into the matching 4xx
`{ "error": "..." }` and **no state changes or pushes happen**.

## Mini exercises

### Add a new endpoint

For example, a host-only "kick player" command:

1. Add a method on `GameRoom` (e.g. `Kick(RoomPlayer actor, string playerId)`) that calls
   `RequireHost`, checks the phase, validates the target (throw `GameException(400, ...)`), mutates
   state, and calls `MarkChanged()`.
2. Add `RoomManager.Kick(code, token, targetId)` that looks up the room, locks `room.SyncRoot`,
   calls `ResolvePlayer`, then `room.Kick(...)`.
3. Map the route in `Program.cs`:
   `app.MapPost("/api/rooms/{code}/kick", async (string code, KickRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher) => { ... await publisher.PublishRoom(room); return Results.Ok(new OkResponse()); }).RequireRateLimiting("command");`
   and add a `KickRequest` class to `Contracts.cs`.
4. Apply the same change in `BuildView` if the client needs a new `you.canKick` flag.
5. Add xUnit tests in `Server.Tests` using `TestApi` (error cases + success) and document the
   endpoint in `docs/online-protocol.md`.

### Change a rule

Rules live in `GameCore` and are independent of HTTP:

1. Edit the pure function: scoring in `Scoring.cs`, win conditions in `VotingRules.CheckWin` /
   `GuessWin`, settings limits in `Constants.cs` / `DealRules.ValidateSettings`, word selection in
   `DealRules.ChooseWordPair`.
2. Update/add tests in `server/GameCore.Tests` (and `Server.Tests/GameFlowTests.cs` if the phase
   flow changes). The offline TypeScript rules in `src/logic/` are separate — keep them in sync
   only if the offline game should share the change (Phase 1 deliberately leaves `src/` alone).
3. If words change, edit `src/data/words.ts` then run `node scripts/export-words.mjs` to
   regenerate `server/GameCore/Data/words.json` (it is embedded into `GameCore`).
4. Run `dotnet test server/MrWhite.slnx`. If a client-visible field changes, update
   `docs/online-protocol.md` and `wwwroot/test.html` too.

## Deployment (Render)

The repo root [`render.yaml`](../render.yaml) defines a free Docker web service (`mr-white-server`)
built from [`Dockerfile`](Dockerfile), with health check `/api/health`, `ASPNETCORE_ENVIRONMENT=Production`,
and `AllowedOrigins__*` configured for Vercel and Capacitor.

- `Program.cs` calls `UseForwardedHeaders()` (`XForwardedFor | XForwardedProto`, `ForwardLimit = 1`,
  cleared `KnownIPNetworks`/`KnownProxies`) before rate limiting so limits partition by real client
  IP behind the reverse proxy.
- The container entrypoint honors Render's injected `PORT` env var (defaulting to `8080`).
- Because rooms are in memory, keep the service at **1 instance** and use an external HTTP monitor
  (e.g. UptimeRobot) on `/api/health` every 5 minutes to prevent free-tier sleep.

## Phase 1 notes / not included

- Rooms are in memory only; restarting the server wipes rooms and tokens.
- No host migration, leave endpoint, accounts, database, timers, or persistent global leaderboard
  (per-room session scores do persist across restarts via `gamesPlayed` and `players[].score`).
- `/test.html` is a learning/testing tool, not production UI; the React/Capacitor client implements
  the flow described in `docs/online-protocol.md`.
