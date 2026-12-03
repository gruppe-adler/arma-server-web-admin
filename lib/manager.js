var _ = require('lodash')
var events = require('events')
var fs = require('fs')

var DockerLauncher = require('./docker_launcher')
var Server = require('./server')

var filePath = 'servers.json'

var Manager = function (config, logs, mods) {
  this.config = config
  this.logs = logs
  this.mods = mods
  this.serversArr = []
  this.serversHash = {}
}

Manager.prototype = new events.EventEmitter()

Manager.prototype.addServer = function (options) {
  var server = this._addServer(options)
  this.save()
  return server
}

Manager.prototype.removeServer = function (id) {
  var server = this.serversHash[id]

  if (!server) {
    return {}
  }

  var index = this.serversArr.indexOf(server)
  if (index > -1) {
    this.serversArr.splice(index, 1)
  }
  this.save()

  if (server.pid) {
    server.stop()
  }

  return server
}

Manager.prototype._addServer = function (data) {
  var server = new Server(this.config, this.logs, this.mods, data)
  this.serversArr.push(server)
  this.serversArr.sort(function (a, b) {
    return a.title.localeCompare(b.title)
  })
  this.serversHash[server.id] = server

  var self = this
  var statusChanged = function () {
    self.emit('servers')
  }
  server.on('state', statusChanged)
  server.on('notification', function (notification) {
    self.emit('notification', notification)
  })

  return server
}

Manager.prototype.getServer = function (id) {
  return this.serversHash[id]
}

Manager.prototype.getServers = function () {
  return this.serversArr
}

Manager.prototype.load = function () {
  var self = this

  fs.readFile(filePath, function (err, data) {
    if (err) {
      console.log('Could not load any existing servers configuration, starting fresh')
      self.emit('loaded')
      return
    }

    try {
      JSON.parse(data).forEach(function (server) {
        self._addServer(server)
      })
    } catch (e) {
      console.error('Manager load error: ' + e)
    }

    self.attachRunningServers().then(function () {
      self.getServers().forEach(function (server) {
        if (server.auto_start && !server.instance) {
          server.start()
        }
      })

      self.emit('loaded')
    })
  })
}

// Servers of the Docker launcher keep running while the web admin restarts
Manager.prototype.attachRunningServers = function () {
  var launcher = DockerLauncher.forConfig(this.config)
  if (!launcher) {
    return Promise.resolve()
  }

  var self = this
  return launcher.runningServers().then(function (running) {
    Object.keys(running).forEach(function (id) {
      var server = self.getServer(id)
      if (server) {
        server.attach(launcher, running[id])
      } else {
        console.error('Running containers of unknown server ' + id + ': ' + _.map(running[id], 'name').join(', '))
      }
    })
  }, function (err) {
    console.error('Could not list running server containers:', err.message)
  })
}

Manager.prototype.save = function () {
  var data = []
  var self = this

  this.serversArr.sort(function (a, b) {
    return a.title.toLowerCase().localeCompare(b.title.toLowerCase())
  })

  this.serversHash = {}
  this.serversArr.forEach(function (server) {
    data.push({
      additionalConfigurationOptions: server.additionalConfigurationOptions,
      admin_password: server.admin_password,
      allowed_file_patching: server.allowed_file_patching,
      auto_start: server.auto_start,
      battle_eye: server.battle_eye,
      file_patching: server.file_patching,
      forcedDifficulty: server.forcedDifficulty,
      max_players: server.max_players,
      missions: server.missions,
      mods: server.mods,
      motd: server.motd,
      number_of_headless_clients: server.number_of_headless_clients,
      parameters: server.parameters,
      password: server.password,
      persistent: server.persistent,
      port: server.port,
      title: server.title,
      von: server.von,
      verify_signatures: server.verify_signatures
    })

    self.serversHash[server.id] = server
  })

  fs.writeFile(filePath, JSON.stringify(data), function (err) {
    if (err) {
      console.error('Manager save error: ' + err)
    } else {
      self.emit('servers')
      // Servers changed by users, state changes only emit servers
      self.emit('saved')
    }
  })
}

module.exports = Manager
