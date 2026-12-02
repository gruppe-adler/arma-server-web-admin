var express = require('express')
var bodyParser = require('body-parser')
var morgan = require('morgan')
var path = require('path')
var serveStatic = require('serve-static')
var webpack = require('webpack')
var webpackMiddleware = require('webpack-dev-middleware')
const { auth } = require('express-openid-connect')

var config = require('./config')
var webpackConfig = require('./webpack.config')
var A3Sync = require('./lib/a3sync')
var GameInstaller = require('./lib/game_installer')
var Manager = require('./lib/manager')
var Missions = require('./lib/missions')
var Mods = require('./lib/mods')
var Logs = require('./lib/logs')
var Settings = require('./lib/settings')
var socketAuth = require('./lib/socket_auth')
const requiresRole = require('./lib/auth')

var app = express()
var server = require('http').Server(app)
var io = require('socket.io')(server)

var logs = new Logs(config)

var missions = new Missions(config)
var workshop = Settings.workshopEnabled(config)
var mods = new Mods(config)

var manager = new Manager(config, logs, mods)

var a3sync = new A3Sync(config)
a3sync.refresh()

// ArmA3Sync events follow the mods of the servers, written once both are loaded
var a3syncEventsTimeout = null
var a3syncPending = 2
function writeA3syncEvents () {
  if (a3syncPending > 0) {
    return
  }

  clearTimeout(a3syncEventsTimeout)
  a3syncEventsTimeout = setTimeout(function () {
    a3sync.writeEvents(manager.getServers(), mods)
  }, 1000)
}

function a3syncLoaded () {
  a3syncPending--
  writeA3syncEvents()
}

manager.once('loaded', a3syncLoaded)
manager.on('saved', writeA3syncEvents)
mods.on('mods', writeA3syncEvents)
manager.load()
mods.updateMods(a3syncLoaded)

var settings = new Settings(config)

var gameInstaller = new GameInstaller(config)

app.get('/favicon.ico', function (req, res) {
  res.sendFile(path.join(__dirname, 'public', 'favicon.ico'))
})

// Registered before login, everything below requires Keycloak
app.use('/presets', require('./routes/presets')(manager, mods, Settings.a3syncRepositories(config)))

// ArmA3Sync clients download the repositories without login
a3sync.repositories.filter(function (repository) {
  return repository.serve
}).forEach(function (repository) {
  // Missing files are 404 for the client instead of a redirect to the login
  app.use('/a3sync/' + encodeURIComponent(repository.name), serveStatic(repository.path, { dotfiles: 'allow', fallthrough: false, index: false }))
})

app.use(auth({ ...config.ssoConfig, idpLogout: true }))
app.use(requiresRole(config.requiredRole))

app.use(bodyParser.json())
app.use(bodyParser.urlencoded({ extended: false }))

morgan.token('user', function (req) { return req.oidc?.user?.preferred_username ?? 'anon' })
app.use(morgan(config.logFormat || 'dev', { stream: config.logStream || process.stdout }))

app.use(serveStatic(path.join(__dirname, 'public')))

app.get('/api/user', function (req, res) {
  const user = req.oidc?.user
  const username = user?.preferred_username || user?.username || user?.name || req.auth?.user || 'Unknown User'

  const roles = req.appSession?.roles || []

  res.json({
    username,
    avatar: user?.picture,
    permissions: {
      installGame: workshop && !!config.gameInstallRole && roles.includes(config.gameInstallRole)
    }
  })
})

app.use('/api/a3sync', require('./routes/a3sync')(a3sync, manager, mods))
app.use('/api/logs', require('./routes/logs')(logs))
app.use('/api/missions', require('./routes/missions')(missions))
app.use('/api/mods', require('./routes/mods')(mods))
// Arma 3 installs need SteamCMD, which is only used with Steam Workshop
if (workshop) {
  app.use('/api/game', requiresRole(config.gameInstallRole), require('./routes/game')(gameInstaller, manager))
}
app.use('/api/servers', require('./routes/servers')(manager, mods, gameInstaller))
app.use('/api/settings', require('./routes/settings')(settings))

// Live updates contain server passwords, without login redirects as socket.io cannot follow them
io.use(socketAuth(auth({ ...config.ssoConfig, idpLogout: true, authRequired: false }), config.requiredRole))

// Settings first, the browser starts routing when the servers arrive
io.on('connection', function (socket) {
  socket.emit('settings', settings.getPublicSettings())
  socket.emit('missions', missions.missions)
  socket.emit('mods', mods.mods)
  socket.emit('servers', manager.getServers())
  socket.emit('gameInstall', gameInstaller.status)
  socket.emit('a3sync', a3sync.status())
})

missions.on('missions', function (missions) {
  io.emit('missions', missions)
})

mods.on('mods', function (mods) {
  io.emit('mods', mods)
})

a3sync.on('status', function (status) {
  io.emit('a3sync', status)
})

manager.on('servers', function () {
  io.emit('servers', manager.getServers())
})

function sendNotification (notification) {
  io.emit('notification', notification)
}

mods.on('notification', sendNotification)
a3sync.on('notification', sendNotification)
manager.on('notification', sendNotification)
gameInstaller.on('notification', sendNotification)

gameInstaller.on('status', function (status) {
  io.emit('gameInstall', status)
})

if (require.main === module) {
  var webpackCompiler = webpack(webpackConfig)

  app.use(webpackMiddleware(webpackCompiler, {
    publicPath: webpackConfig.output.publicPath,
    stats: {
      colors: true,
      assets: false,
      chunks: false,
      modules: false,
      children: false
    }
  }))

  console.log(`\nListening on ${config.host}:${config.port}\n`)
  server.listen(config.port, config.host)
}

// Mod uploads can take longer than the default of 5 minutes
server.requestTimeout = 0

app.server = server

module.exports = app
