var childProcess = require('child_process')
var events = require('events')
var fs = require('fs')
var path = require('path')

var LocalMods = require('./local_mods')
var Settings = require('./settings')

// Events created by the web admin, other events of the repository are kept
var EVENT_MARKER = 'Arma Server Admin: '

// arma3sync-lib reads and writes the Java serialized .a3s files. Its entry point and zsyncmake
// read the config package, the services are created here instead.
function lib (name) {
  return require('arma3sync-lib/dist/' + name)
}

function trimSlash (url) {
  return url.replace(/\/+$/, '')
}

// ArmA3Sync repository in a folder of @mods, also listed as local mods
// options.name: repository name
// options.path: repository folder, absolute or relative to the game folder
// options.url: public http(s) URL of the repository folder
// options.serverHost: address of the game servers in the autoconfig, defaults to the host of url
function Repository (config, options) {
  this.name = options.name
  this.path = LocalMods.resolveFolder(config, options.path)
  this.url = Settings.repositoryUrl(options.url)
  this.serverHost = options.serverHost || null
  this.serve = !!options.serve
  this.zsyncmakeCommand = options.zsyncmake || 'zsyncmake'
  this.building = false
  this.buildDate = null
  this.error = null
  this.revision = null
  this.lastWritten = null
}

Repository.prototype = Object.create(events.EventEmitter.prototype)

Repository.prototype.a3sPath = function (file) {
  return path.join(this.path, '.a3s', file || '')
}

// The sync file lists the repository content, it is written by the first build
Repository.prototype.isBuilt = function () {
  return fs.existsSync(this.a3sPath('sync'))
}

Repository.prototype.status = function () {
  return {
    autoconfigUrl: this.url + '.a3s/autoconfig',
    buildDate: this.buildDate,
    building: this.building,
    built: this.isBuilt(),
    error: this.error,
    name: this.name,
    revision: this.revision,
    url: this.url
  }
}

// Hashing and zsyncmake run with limited concurrency inside arma3sync-lib
Repository.prototype.services = function () {
  if (!this._services) {
    var A3sDirectory = lib('service/A3sDirectory').A3sDirectory
    var RepoBuildService = lib('service/RepoBuildService').RepoBuildService
    var SyncComparisonService = lib('service/sync/SyncComparisonService').SyncComparisonService
    var SyncGenerationService = lib('service/sync/SyncGenerationService').SyncGenerationService
    var ZSyncGenerationService = lib('service/zsync/ZSyncGenerationService').ZSyncGenerationService

    var repoPath = trimSlash(this.path)
    var directory = new A3sDirectory(this.a3sPath())
    var zsync = new ZSyncGenerationService(this.url, repoPath, this.zsyncmake.bind(this))

    this._services = {
      build: new RepoBuildService(directory, new SyncGenerationService(repoPath), zsync, new SyncComparisonService(), this.url, this.name),
      directory: directory
    }
  }

  return this._services
}

// file is relative to the repository with leading slash, e.g. /@ace/addons/ace_main.pbo.
// Same arguments as zsyncmake of arma3sync-lib, -Z describes gzip files as they are like ArmA3Sync does.
Repository.prototype.zsyncmake = function (file) {
  var self = this
  var repoPath = trimSlash(this.path)
  var args = ['-Z', '-eu', trimSlash(this.url) + file, '-o', repoPath + file + '.zsync', repoPath + file]

  return new Promise(function (resolve, reject) {
    childProcess.execFile(self.zsyncmakeCommand, args, function (err, stdout, stderr) {
      if (err) {
        var message = err.code === 'ENOENT' ? self.zsyncmakeCommand + ' is not installed' : (stderr || err.message)
        return reject(new Error('zsyncmake failed for ' + file + ': ' + message))
      }

      resolve()
    })
  })
}

// One event per server with mods of this repository, named after the server
Repository.prototype.serverEvents = function (servers, mods) {
  var self = this

  return servers.map(function (server) {
    var addonNames = {}
    ;(server.mods || []).forEach(function (id) {
      var mod = mods.find(id)
      if (mod && mod.source === 'a3sync' && mod.repository === self.name) {
        addonNames[mod.addonName] = false // Required, true marks optional addons
      }
    })

    return {
      addonNames: addonNames,
      description: EVENT_MARKER + server.id,
      name: server.title,
      server: server,
      userconfigFolderNames: {}
    }
  }).filter(function (event) {
    return Object.keys(event.addonNames).length > 0
  })
}

// Favorite server of an event, players join it with the mods of the event.
// The autoconfig is public, server passwords are not included.
Repository.prototype.favoriteServer = function (event) {
  return {
    ipAddress: this.serverHost || new URL(this.url).hostname,
    modsetName: event.name,
    name: event.name,
    password: '',
    port: parseInt(event.server.port, 10) || 2302, // Default Arma 3 port
    repositoryName: this.name,
    selected: false
  }
}

// Connection of the autoconfig for url, like arma3sync-lib writes it: host and path without trailing slash
Repository.prototype.connection = function () {
  var dto = lib('dto/A3sAutoconfigDto')
  var url = new URL(this.url)
  var protocolType = url.protocol === 'https:' ? dto.A3sProtocolTypeHTTPS : dto.A3sProtocolTypeHTTP

  return {
    port: url.port || protocolType.defaultPort,
    protocolType: protocolType,
    url: url.hostname + trimSlash(decodeURIComponent(url.pathname))
  }
}

// true if the last build used another url, its .zsync files contain the old one
Repository.prototype.urlChanged = function () {
  if (!fs.existsSync(this.a3sPath('autoconfig'))) {
    return Promise.resolve(false)
  }

  var connection = this.connection()
  return this.services().directory.getAutoconfig().then(function (autoconfig) {
    var old = autoconfig.protocole || {}
    return old.url !== connection.url || old.port !== connection.port ||
      !old.protocolType || old.protocolType.name !== connection.protocolType.name
  })
}

// Removes the .zsync files of the repository, the next build creates them again
Repository.prototype.removeZsyncFiles = function (folder) {
  var self = this
  folder = folder || this.path

  return fs.promises.readdir(folder, { withFileTypes: true }).then(function (entries) {
    return Promise.all(entries.map(function (entry) {
      var file = path.join(folder, entry.name)
      if (entry.isDirectory() && entry.name !== '.a3s') {
        return self.removeZsyncFiles(file)
      }
      if (entry.isFile() && entry.name.endsWith('.zsync')) {
        return fs.promises.rm(file)
      }
      return null
    }))
  })
}

// Autoconfig of the last build with the favorite servers of the web admin, other favorites are kept.
// The connection follows url like a build writes it, url may have changed since the last build.
Repository.prototype.autoconfigWithFavorites = function (autoconfig, ownEventNames, serverEvents) {
  var self = this

  var otherFavorites = (autoconfig.favoriteServers || []).filter(function (favorite) {
    return favorite.repositoryName !== self.name || ownEventNames.indexOf(favorite.modsetName) === -1
  })

  return Object.assign({}, autoconfig, {
    favoriteServers: otherFavorites.concat(serverEvents.map(function (event) {
      return self.favoriteServer(event)
    })),
    // The protocol type from the URL instead of the deserialized enum, login, password and timeouts are kept
    protocole: Object.assign({}, autoconfig.protocole, { encryptionMode: null }, this.connection())
  })
}

Repository.prototype.readEvents = function () {
  if (!fs.existsSync(this.a3sPath('events'))) {
    return Promise.resolve([])
  }

  return this.services().directory.getEvents().then(function (events) {
    return (events && events.list) || []
  })
}

// Replaces events and favorite servers of the web admin when they changed, before the first build there is no repository
Repository.prototype.writeEvents = function (servers, mods) {
  var self = this

  if (!this.isBuilt()) {
    return Promise.resolve(false)
  }

  var serverEvents = this.serverEvents(servers, mods)
  var json = JSON.stringify(serverEvents.map(function (event) {
    return [event.name, event.description, event.addonNames, self.favoriteServer(event)]
  }))
  if (json === this.lastWritten) {
    return Promise.resolve(false)
  }

  var directory = this.services().directory

  return Promise.all([this.readEvents(), directory.getAutoconfig()]).then(function (results) {
    var events = results[0]
    var isOwn = function (event) {
      return (event.description || '').startsWith(EVENT_MARKER)
    }
    // Favorites of renamed or removed servers still use the old event names
    var ownEventNames = events.filter(isOwn).concat(serverEvents).map(function (event) {
      return event.name
    })
    var eventDtos = serverEvents.map(function (event) {
      return { addonNames: event.addonNames, description: event.description, name: event.name, userconfigFolderNames: event.userconfigFolderNames }
    })

    return Promise.all([
      directory.setEvents({ list: events.filter(function (event) { return !isOwn(event) }).concat(eventDtos) }),
      directory.setAutoconfig(self.autoconfigWithFavorites(results[1], ownEventNames, serverEvents))
    ])
  }).then(function () {
    self.lastWritten = json
    return true
  })
}

// Reads revision and build date of a built repository
Repository.prototype.refresh = function () {
  var self = this

  if (!this.isBuilt()) {
    return Promise.resolve()
  }

  return this.services().directory.getServerInfo().then(function (serverInfo) {
    self.revision = serverInfo.revision
    self.buildDate = serverInfo.buildDate
    self.emit('status')
  })
}

// Builds the repository with the files in its folder like ArmA3Sync, the first build is revision 1.
// Writes sync, serverinfo, changelogs and autoconfig, then events and favorite servers of the servers.
Repository.prototype.build = function (servers, mods) {
  var self = this

  if (this.building) {
    var err = new Error('ArmA3Sync repository ' + this.name + ' is already building')
    err.building = true
    return Promise.reject(err)
  }

  this.building = true
  this.error = null
  this.emit('status')

  return fs.promises.access(this.path).then(function () {
    return self.urlChanged()
  }).then(function (changed) {
    return changed ? self.removeZsyncFiles() : null
  }).then(function () {
    return self.services().build.update()
  }).then(function (buildInfo) {
    self.revision = buildInfo.serverInfo.revision
    self.buildDate = buildInfo.serverInfo.buildDate
    // The build rewrote the autoconfig and removed deleted addons from events
    self.lastWritten = null
    return self.writeEvents(servers, mods)
  }).then(function () {
    self.building = false
    self.emit('status')
    return self.status()
  }, function (err) {
    self.building = false
    self.error = err.message || String(err)
    self.emit('status')
    throw err
  })
}

// ArmA3Sync repositories of the config
function A3Sync (config) {
  var self = this

  this.repositories = (config.a3sync || []).map(function (options) {
    var repository = new Repository(config, options)
    repository.on('status', function () {
      self.emit('status', self.status())
    })
    return repository
  })
}

A3Sync.prototype = Object.create(events.EventEmitter.prototype)

A3Sync.EVENT_MARKER = EVENT_MARKER
A3Sync.Repository = Repository

A3Sync.prototype.find = function (name) {
  return this.repositories.find(function (repository) {
    return repository.name === name
  })
}

A3Sync.prototype.status = function () {
  return this.repositories.map(function (repository) {
    return repository.status()
  })
}

A3Sync.prototype.notify = function (type, title, message) {
  this.emit('notification', { type: type, title: title, message: message })
}

// Reads the state of built repositories
A3Sync.prototype.refresh = function () {
  var self = this

  return Promise.all(this.repositories.map(function (repository) {
    return repository.refresh().catch(function (err) {
      console.log('Error reading ArmA3Sync repository ' + repository.name + ': ' + err)
    })
  })).then(function () {
    return self.status()
  })
}

A3Sync.prototype.build = function (name, servers, mods) {
  var self = this
  var repository = this.find(name)

  if (!repository) {
    var err = new Error('Unknown ArmA3Sync repository: ' + name)
    err.notFound = true
    return Promise.reject(err)
  }

  return repository.build(servers, mods).then(function (status) {
    self.notify('success', 'ArmA3Sync repository ' + name + ' built', 'Revision ' + status.revision)
    return status
  }, function (err) {
    if (!err.building) {
      console.log('Building ArmA3Sync repository ' + name + ' failed: ' + err)
      self.notify('error', 'Building ArmA3Sync repository ' + name + ' failed', err.message || String(err))
    }
    throw err
  })
}

// Writes the server events of all built repositories
A3Sync.prototype.writeEvents = function (servers, mods) {
  var self = this

  return Promise.all(this.repositories.map(function (repository) {
    return repository.writeEvents(servers, mods).catch(function (err) {
      console.log('Writing events of ArmA3Sync repository ' + repository.name + ' failed: ' + err)
      self.notify('error', 'Writing events of ArmA3Sync repository ' + repository.name + ' failed', err.message || String(err))
      return false
    })
  }))
}

module.exports = A3Sync
