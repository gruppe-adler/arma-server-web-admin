# Arma Server Admin

[![Build Status](https://travis-ci.org/Dahlgren/arma-server-web-admin.svg?branch=master)](https://travis-ci.org/Dahlgren/arma-server-web-admin)

A simple to use web admin panel for Arma servers.

[Screenshots](http://imgur.com/a/Xod6U)

## Features

- Create multiple instances of game servers in the same admin panel
- See server status queryed from the instances with current mission and players
- Download game logs
- Upload missions from your local computer and from Steam Workshop to the server
- Search, download and update mods from Steam Workshop
- Local and dev mods next to Workshop mods, uploaded as zip file or folder
- Build ArmA3Sync repositories with an event per server

## Requirements

- Node.js, https://nodejs.org/
- Pre-installed Arma Server

## Supported Platforms

- Windows
- Linux
- Linux with Windows binary using Wine

## Supported Games

- arma1
- arma2
- arma2oa
- arma3
- arma3_x64
- cwa (does not support linux)
- ofp
- ofpresistance

## Config

Key | Description
--- | ---
game | Which game server to launch, see above
path | Folder path to game server
modsPath | Folder with local `@mods`, absolute or relative to `path`. Defaults to `path`
localMods | Extra folders with local `@mods`, for example dev builds, absolute or relative to `path`
a3sync | ArmA3Sync repositories, see [ArmA3Sync](#arma3sync)
port | Web port to use
host | IP or Hostname to listen on
type | Which kind of server to use, can be 'linux', 'windows' or 'wine'
additionalConfigurationOptions | Additional configuration options appended to server.cfg file
logFormat | ExpressJS/Morgan log format, defaults to `"dev"`
logStream | ExpressJS/Morgan writable log stream, defaults to `process.stdout`
parameters | Extra startup parameters added to servers and headless clients
serverMods | Mods that always and only will be used by the game servers
steam | Steam Workshop settings: `enabled`, `apiKey` for search, `path` to the Steam folder containing `steamapps`, `username` and `password` for downloads. Without `steam` or with `enabled: false` local mods are used
gameInstallRole | Keycloak realm role allowed to install and update Arma 3 with SteamCMD from the user menu. Disabled if empty
gameInstallBranch | Branch preselected when installing Arma 3, defaults to `public`. Private branches are preselected as custom branch name
virtualServer | Start each server from a temporary folder linking the game files, Workshop mods and their keys. Required for Workshop mods on Linux
auth | If both username and password is set, HTTP Basic Auth will be used
prefix | Text prepended to all game servers name
suffix | Text appended to all game servers name

## Launcher Presets

Each server has a public mod list at `/presets/<server id>.html`, linked on the server's info page.
Players can open it in a browser and drag the file onto the Arma 3 Launcher, or import it in the launcher under Mods, Preset, Import.
It lists the server's Steam Workshop mods and Creator DLCs and is available without logging in.
Servers with mods of an [ArmA3Sync](#arma3sync) repository also link its autoconfig and name their event.

## How to Use

1. Copy `config.js.example` to `config.js`

2. Change values in `config.js` as described above or in the file

3. Install all dependencies with `npm install`

4. Launch the web UI with `npm start` or install as a Windows Service with `npm run install-windows-service`

## System Configuration

### Windows

Make sure to disable Windows Error Reporting or server control will be stuck on a server crash.

Install as a Windows Service with `npm run install-windows-service`.

Remove previously installed Windows Service with `npm run uninstall-windows-service`.

### Wine

Make sure to disable Wine GUI Crash Dialog or server control will be stuck on a server crash.
This is easiest solved using `winetricks` by running `winetricks nocrashdialog`.
It can also be disabled manually.
[Read more at Wine FAQ](http://wiki.winehq.org/FAQ#head-c857c433cf9fc1dcd90b8369ef75c325483c91d6).

### Local Mods

The mods list shows the installed Creator DLCs, Steam Workshop mods and the `@mod` folders of the game folder (or `modsPath`), of each `localMods` folder and of each ArmA3Sync repository, all of them can be added to servers.
Mod names are read from `mod.cpp`, mods installed by the Arma 3 Launcher link to their Workshop page from `meta.cpp`.
Local mods are launched relative to the game folder when they are inside it, otherwise with their full path.

**Upload mod** on the mods page adds a mod to one of these folders, either as zip file (for example a HEMTT release, with the `@mod` folder or only its `addons`) or by selecting the `@mod` folder in the browser.
Folders without `@` get one, a mod that already exists is replaced after confirming, the old folder is swapped for the new one at once.
Uploads into an ArmA3Sync repository are published with the next build of the repository.
Behind a reverse proxy, allow large request bodies for `/api/mods/upload`, e.g. `client_max_body_size 0;` in nginx.

Steam Workshop and SteamCMD are optional. Without a `steam` config, or with `steam.enabled` set to `false`, only Creator DLCs and local mods are listed.
Downloading mods and installing Arma 3 are not available then, local mods can still be deleted.

### ArmA3Sync

Each entry of `a3sync` is a folder of `@mods` that is published as an [ArmA3Sync](https://forums.bohemia.net/forums/topic/152942-arma3sync-launcher-and-addons-synchronization-software-for-arma-3/) repository over HTTP or HTTPS:

```js
a3sync: [
  { name: 'Adler', path: '/srv/a3sync/adler', url: 'https://mods.example.org/adler/' }
]
```

The mods page lists the repositories with a **Build repository** button. Building writes the repository files like ArmA3Sync (`.a3s/sync`, `serverinfo`, `changelogs`, `autoconfig` and a `.zsync` file next to each file), it is needed after mods in the folder changed. Repositories built by ArmA3Sync continue with their revision.
Every server with mods of a repository becomes an ArmA3Sync event named after the server and a favorite server in the autoconfig that joins with that event, both are updated when servers are saved. The game servers are added with the host of `url`, set `serverHost` if they run elsewhere. Server passwords are not part of the public autoconfig. Events and favorite servers created in ArmA3Sync itself are kept.
Players add the repository in ArmA3Sync with the autoconfig URL `<url>.a3s/autoconfig`, shown on the mods page, the server info and the launcher preset, and select the event of the server.
Workshop mods and Creator DLCs cannot be part of an ArmA3Sync repository, the launcher preset lists them.

The repository folder has to be served at `url`, by a web server or by the web admin itself with `serve: true` at `/a3sync/<name>/` without login.
Building needs `zsyncmake` from zsync (`sudo apt-get install zsync`, included in the Docker image).

### SteamCMD

Steam Workshop mods and Arma 3 installs from the user menu use SteamCMD, which is installed automatically on first use (to `~/.config/steamcmd` on Linux).
SteamCMD is a 32-bit program, on 64-bit Linux it needs the 32-bit C and C++ runtime libraries:

Distribution | Command
--- | ---
Debian / Ubuntu | `sudo apt-get install lib32gcc-s1 lib32stdc++6`
Fedora | `sudo dnf install glibc.i686 libstdc++.i686`
openSUSE | `sudo zypper install glibc-32bit libgcc_s1-32bit libstdc++6-32bit`
Arch Linux | `sudo pacman -S lib32-gcc-libs` (requires the `multilib` repository)

Without them downloads fail with `linux32/steamcmd: cannot execute: required file not found`.

Arma 3 Workshop mods can only be downloaded by a Steam account that owns Arma 3, set it as `steam.username` and `steam.password`.
The same account is used to install Arma 3 into `path`, Windows binaries are installed if `type` is `windows` or `wine`.
Branches published by Steam are listed, private branches (for example `legacy`) can be entered by name together with their password.
If the account uses Steam Guard, log in once manually so SteamCMD remembers the login: `~/.config/steamcmd/steamcmd.sh +login <username> +quit`.

On Linux, Workshop mods require `virtualServer.enabled`.

## Docker

Images are published to `ghcr.io/gruppe-adler/arma-server-web-admin`, tagged by branch, commit and version, `latest` is the default branch.

The image is based on Docker Hardened Images, building it requires logging in with a Docker Hub account first:

```sh
docker login dhi.io
docker build -t arma-server-web-admin .
```

The GitHub Action needs the secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_PAT_BLECHADLER` (a read-only Docker Hub access token of that user) to pull the base images.

### Example

To host an Arma 3 x64 server with an existing Arma 3 Server install in subfolder `arma3` with persisted profiles, SteamCMD and Steam login and shared network with host,

```sh
mkdir -p arma3 profiles steamcmd steam
echo '[]' > servers.json
sudo chown -R 1000:1000 arma3 profiles steamcmd steam servers.json
docker run \
  --network=host \
  --env GAME_TYPE=arma3_x64 \
  --env GAME_PATH=/arma3 \
  --volume $PWD/arma3:/arma3 \
  --volume $PWD/servers.json:/app/servers.json \
  --volume $PWD/profiles:"/home/node/.local/share/Arma 3 - Other Profiles" \
  --volume $PWD/steamcmd:/home/node/.config/steamcmd \
  --volume $PWD/steam:/home/node/Steam \
  ghcr.io/gruppe-adler/arma-server-web-admin
```

### Required setup

Mount a preinstalled Arma server folder to the container, currently only the linux server is supported.
Set GAME_TYPE to your desired arma server, for example `--env GAME_TYPE=arma3` or `--env GAME_TYPE=arma3_x64`.
Set GAME_PATH to your mounted volume, for example `--env GAME_PATH=/arma3` and `--volume $PWD/arma3:/arma3`.

The container runs as user `node` with uid 1000, mounted folders and files must be writable by uid 1000.

### Networking
Host preferably needs to share network with the container or all game ports used will need to be forwarded to the container.
Use `--network=host` to use same network as the host machine.

Web Admin UI is available at port 3000.
If you use `--network=host` you can reach the web ui at `http://localhost:3000` by default.

### Persistence

#### Servers

Mount a file at `/app/servers.json` to persist the servers config.
For example `--volume $PWD/servers.json:/app/servers.json` to use a file named `servers.json` in current folder as persistent servers config file.

#### Profiles

If you need to persist the server profiles such as vars file make sure to mount a volume.
For Arma 3 the default profiles directory will be located at `/home/node/.local/share/Arma 3 - Other Profiles`

#### SteamCMD and Steam Workshop

SteamCMD is installed on first use to `/home/node/.config/steamcmd` and keeps the Steam login, including Steam Guard, in `/home/node/Steam`.
Mount both to avoid downloading SteamCMD and logging in again for every new container.
Mount the folder configured as `steam.path` to keep downloaded Workshop mods.

### Servers in their own containers

With `launcher: 'docker'` (`LAUNCHER=docker`), the web admin starts each server and headless client in its own container instead of as a child process:

- Servers keep running when the web admin restarts or updates. On startup, the web admin takes over its running containers again.
- Mods with native extensions and mission scripts only see the folders in `docker.mounts`, not the Steam login, `config.js` or `servers.json`.
- Containers run without capabilities, with `no-new-privileges`, and with optional `docker.cpus` and `docker.memory` limits.

The server containers use the web admin image by default, because it has the 32-bit runtime the server needs. The game itself stays in the mounted game folder, so it is still installed and updated by the web admin.

All folders the server needs must be in `docker.mounts`, at the **same paths** as in the web admin container: the game, Workshop and local mods, profiles, and `virtualServer.path`. The web admin writes the server config and the virtual server links there, and the server reads them at the same paths. A server whose folders are not mounted fails to start with a message naming them.

With `network: 'host'`, the servers use the host network like before. With a user-defined network, the game ports (port to port + 4, UDP) are published on the host. The web admin must be on the same network to query the servers by container name. Headless clients share the network of their server.

The web admin needs the Docker API. Full access to it amounts to root access on the host, so put [wollomatic/socket-proxy](https://github.com/wollomatic/socket-proxy) in front of the Docker socket. It only allows what the web admin needs:

- list containers
- create containers with bind mounts from the game folder only
- start, stop, wait for, inspect, read the output and stats of, and remove containers named `arma-server-*`
- pull images

```yaml
services:
  socket-proxy:
    image: wollomatic/socket-proxy:1.14.0
    restart: unless-stopped
    user: "1000:${DOCKER_GID}" # Group of the Docker socket: getent group docker
    read_only: true
    mem_limit: 64M
    cap_drop: [ALL]
    security_opt: [no-new-privileges]
    network_mode: none
    command:
      - -proxysocketendpoint=/run/socket-proxy/docker.sock
      - -allowGET=(/v1\.[0-9]+)?/containers/json
      - -allowGET=(/v1\.[0-9]+)?/containers/arma-server-[a-zA-Z0-9_.-]+/(json|logs|stats)
      - -allowPOST=(/v1\.[0-9]+)?/containers/create
      - -allowPOST=(/v1\.[0-9]+)?/containers/arma-server-[a-zA-Z0-9_.-]+/(start|stop|wait)
      - -allowPOST=(/v1\.[0-9]+)?/images/create
      - -allowDELETE=(/v1\.[0-9]+)?/containers/arma-server-[a-zA-Z0-9_.-]+
      - -allowbindmountfrom=/srv/arma
      - -watchdoginterval=3600
      - -stoponwatchdog
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - socket-proxy:/run/socket-proxy

  web-admin:
    image: ghcr.io/gruppe-adler/arma-server-web-admin
    restart: unless-stopped
    network_mode: host
    depends_on: [socket-proxy]
    environment:
      GAME_TYPE: arma3_x64
      GAME_PATH: /srv/arma/game
      LAUNCHER: docker
      DOCKER_HOST: unix:///run/socket-proxy/docker.sock
      DOCKER_MOUNTS: "/srv/arma/game:/srv/arma/game,/srv/arma/profiles:/home/node/.local/share/Arma 3 - Other Profiles"
    volumes:
      - socket-proxy:/run/socket-proxy
      - /srv/arma/game:/srv/arma/game
      - /srv/arma/profiles:/home/node/.local/share/Arma 3 - Other Profiles
      - ./servers.json:/app/servers.json

volumes:
  socket-proxy: # Only the web admin (uid 1000) can open the socket of the proxy
    driver_opts:
      type: tmpfs
      device: tmpfs
      o: uid=1000,gid=1000,mode=0700
```

Start it with `DOCKER_GID=$(getent group docker | cut -d: -f3) docker compose up -d`.

The proxy and the web admin share the socket on a tmpfs volume, which only uid 1000 can open. So the proxy needs no network, and the web admin can use the host network.

Keep the proxy in step with the web admin settings:

- `-allowbindmountfrom` must contain every host folder of `DOCKER_MOUNTS`, separated by commas.
- The `arma-server-` in the patterns must match `DOCKER_NAME`. Containers are named `arma-server-<server id>` and `arma-server-<server id>-hc_<n>`. Change the prefix when several web admins share one Docker.
- Remove the `/images/create` line to only allow images that are already pulled.

The proxy only checks paths and bind mounts. It does not check `Privileged`, capabilities, devices or host namespaces in a new container. Someone who takes over the web admin can still create a privileged container, which is root on the host. Without the proxy, they could additionally reach every other container, read its secrets and exec into it.

### Environment Variables

Key | Description
--- | ---
GAME_PATH | Required. Absolute folder path to game server in docker container
GAME_TYPE | Required. Type of game server, see above
SERVER_ADMINS | Steam IDs that should be set as admins
SERVER_ADDITIONAL_CONFIG | Additional content to add into server.cfg
SERVER_MODS | Mods to be loaded as server side only mods
SERVER_PARAMETERS | Additional parameters to pass on server launch
SERVER_PREFIX | Prefix on all server names
SERVER_SUFFIX | Suffix on all server names
LAUNCHER | `process` (default) or `docker` to start servers in their own containers
DOCKER_HOST | Docker API, `unix:///var/run/docker.sock` (default), the socket of a socket proxy like `unix:///run/socket-proxy/docker.sock`, or `tcp://host:port`
DOCKER_IMAGE | Image of the server containers, defaults to `ghcr.io/gruppe-adler/arma-server-web-admin:latest`
DOCKER_NETWORK | Network of the server containers, defaults to `host`
DOCKER_MOUNTS | Folders of the server containers as `source:target[:ro]`, separated by commas
DOCKER_USER | User of the server containers, defaults to the user of the image
DOCKER_CPUS | CPU limit per server container, e.g. `2`
DOCKER_MEMORY | Memory limit per server container, e.g. `8g`
DOCKER_NAME | Prefix of the container names, defaults to `arma-server`

Keycloak login (`ssoConfig`, `requiredRole`) and the other settings from `config.js.example` are configured in `config.docker.js`.
