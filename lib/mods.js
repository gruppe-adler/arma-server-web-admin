var async = require('async')
var events = require('events')

var cdlc = require('./cdlc')
var LocalMods = require('./local_mods')
var Settings = require('./settings')
var SteamMods = require('./steam_mods')

// Folders with @mods, see LocalMods.sources
Mods.localSources = LocalMods.sources

// Creator DLCs, Steam Workshop mods when enabled and local mods, ArmA3Sync repositories included
function Mods (config) {
  var self = this

  this.config = config
  this.cdlcs = []
  this.mods = []
  this.updating = false
  this.workshop = Settings.workshopEnabled(config) ? new SteamMods(config) : null
  this.local = Mods.localSources(config).map(function (options) {
    return new LocalMods(config, options)
  })

  this.sources().forEach(function (source) {
    // Downloads and deletes list again, updateMods merges once all sources are listed
    source.on('mods', function () {
      if (!self.updating) {
        self.merge()
      }
    })
    source.on('notification', function (notification) {
      self.emit('notification', notification)
    })
  })

  if (this.workshop) {
    this.download = this.workshop.download.bind(this.workshop)
    this.search = this.workshop.search.bind(this.workshop)
  }
}

Mods.prototype = Object.create(events.EventEmitter.prototype)

Mods.prototype.sources = function () {
  return (this.workshop ? [this.workshop] : []).concat(this.local)
}

Mods.prototype.merge = function () {
  var local = [].concat.apply([], this.local.map(function (source) {
    return source.mods
  })).sort(function (a, b) {
    return a.name.localeCompare(b.name)
  })

  this.mods = this.cdlcs.concat(this.workshop ? this.workshop.mods : [], local)
  this.emit('mods', this.mods)
}

// Lists all sources again and emits the mods once, calls back when done
Mods.prototype.updateMods = function (cb) {
  var self = this
  this.updating = true

  async.parallel([
    function (done) {
      cdlc.installed(self.config.path, function (err, cdlcs) {
        self.cdlcs = err ? [] : cdlcs
        done()
      })
    }
  ].concat(this.sources().map(function (source) {
    return function (done) {
      source.updateMods(function () {
        done()
      })
    }
  })), function () {
    self.updating = false
    self.merge()
    if (cb) {
      cb(null, self.mods)
    }
  })
}

// Servers saved before mod ids were launch paths use ids relative to modsPath
Mods.prototype.find = function (id) {
  return this.mods.find(function (mod) {
    return mod.id === id
  }) || this.mods.find(function (mod) {
    return mod.legacyId === id
  })
}

// Deletes a Workshop or local mod, Creator DLCs are part of the game
Mods.prototype.delete = function (id, cb) {
  var mod = this.find(id)

  if (mod && mod.source === 'workshop' && this.workshop) {
    return this.workshop.delete(mod.id, cb)
  }

  var source = mod && !mod.cdlc && this.local.find(function (source) {
    return source.find(mod.id) === mod
  })

  if (!source) {
    var err = new Error('Invalid mod: ' + id)
    err.invalid = true
    return cb(err)
  }

  source.delete(mod.id, cb)
}

module.exports = Mods
