for (var environmentVariable of ['GAME_TYPE', 'GAME_PATH']) {
  if (!process.env[environmentVariable]) {
    console.log('Missing required environment variable "' + environmentVariable + '"')
    process.exit(1)
  }
}

// DOCKER_HOST as unix:///var/run/docker.sock or tcp://docker-socket-proxy:2375
function dockerConnection (dockerHost) {
  if (!dockerHost) {
    return { socket: process.env.DOCKER_SOCKET || '/var/run/docker.sock' }
  }

  var url = new URL(dockerHost)
  if (url.protocol === 'unix:') {
    return { socket: url.pathname }
  }

  return { host: url.hostname, port: parseInt(url.port, 10) || 2375 }
}

// DOCKER_MOUNTS as source:target[:ro] separated by commas
function dockerMounts (mounts) {
  return (mounts || '').split(',').filter(Boolean).map(function (mount) {
    var parts = mount.split(':')
    return { source: parts[0], target: parts[1] || parts[0], readOnly: parts[2] === 'ro' }
  })
}

module.exports = {
  game: process.env.GAME_TYPE,
  path: process.env.GAME_PATH,
  port: process.env.PORT || 3000,
  host: process.env.HOST || '0.0.0.0',
  type: 'linux',
  additionalConfigurationOptions: process.env.SERVER_ADDITIONAL_CONFIG,
  parameters: (process.env.SERVER_PARAMETERS || '').split(','),
  serverMods: (process.env.SERVER_MODS || '').split(','),
  admins: (process.env.SERVER_ADMINS || '').split(','),
  auth: {
    username: process.env.AUTH_USERNAME,
    password: process.env.AUTH_PROCESS
  },
  prefix: process.env.SERVER_PREFIX,
  suffix: process.env.SERVER_SUFFIX,
  logFormat: process.env.LOG_FORMAT || 'dev',
  launcher: process.env.LAUNCHER || 'process',
  docker: Object.assign(dockerConnection(process.env.DOCKER_HOST), {
    image: process.env.DOCKER_IMAGE || 'ghcr.io/gruppe-adler/arma-server-web-admin:latest',
    network: process.env.DOCKER_NETWORK || 'host',
    mounts: dockerMounts(process.env.DOCKER_MOUNTS),
    user: process.env.DOCKER_USER,
    cpus: process.env.DOCKER_CPUS,
    memory: process.env.DOCKER_MEMORY,
    name: process.env.DOCKER_NAME || 'arma-server'
  })
}
